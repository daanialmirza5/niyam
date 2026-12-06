// Code connector: finds where personal data flows inside application code:
// API routes (sources), log statements and third-party SDK calls (sinks),
// plain-HTTP transfers, table references and encryption helpers.
import { classifyName, tokens } from '../detect/lexicon.js';

export const CODE_EXT = /\.(js|mjs|cjs|jsx|ts|tsx|py|java|kt|go|rb|php|cs)$/;

// Vendors that receive data. kind decides which DPDP rule applies.
export const VENDORS = [
  { id: 'mixpanel', name: 'Mixpanel', kind: 'analytics', re: /\bmixpanel\b/i },
  { id: 'segment', name: 'Segment', kind: 'analytics', re: /\banalytics\.(track|identify|page)\(|segment\.io/i },
  { id: 'ga', name: 'Google Analytics', kind: 'analytics', re: /\bgtag\(|google-analytics\.com|\bga\(\s*['"]send/i },
  { id: 'fbpixel', name: 'Meta Pixel', kind: 'advertising', re: /\bfbq\(|connect\.facebook\.net/i },
  { id: 'clevertap', name: 'CleverTap', kind: 'analytics', re: /\bclevertap\b/i },
  { id: 'moengage', name: 'MoEngage', kind: 'analytics', re: /\bmoengage\b/i },
  { id: 'amplitude', name: 'Amplitude', kind: 'analytics', re: /\bamplitude\b/i },
  { id: 'hotjar', name: 'Hotjar', kind: 'analytics', re: /\bhotjar\b|\bhj\(/i },
  { id: 'appsflyer', name: 'AppsFlyer', kind: 'advertising', re: /\bappsflyer\b/i },
  { id: 'firebase', name: 'Firebase Analytics', kind: 'analytics', re: /\blogEvent\(|firebase\/analytics/i },
  { id: 'razorpay', name: 'Razorpay', kind: 'payments', re: /\brazorpay\b/i },
  { id: 'paytm', name: 'Paytm', kind: 'payments', re: /\bpaytm\b(?!@)/i },
  { id: 'stripe', name: 'Stripe', kind: 'payments', re: /\bstripe\.\w+\.(create|update)/i },
  { id: 'twilio', name: 'Twilio', kind: 'messaging', re: /\btwilio\b/i },
  { id: 'msg91', name: 'MSG91', kind: 'messaging', re: /\bmsg91\b/i },
  { id: 'sendgrid', name: 'SendGrid', kind: 'messaging', re: /\bsendgrid\b|\bsgMail\./i },
  { id: 'openai', name: 'OpenAI', kind: 'ai', re: /\bopenai\.(chat|responses|completions)/i },
  { id: 'gemini', name: 'Google Gemini', kind: 'ai', re: /generativelanguage\.googleapis|GoogleGenerativeAI/i },
];

const LOG_RE = /\b(console\.(log|info|warn|error|debug)|logger\.(info|warn|warning|error|debug|log)|log\.(info|warn|error|debug|Print\w*)|logging\.(info|warning|error|debug)|print|System\.out\.print\w*|fmt\.Print\w*)\s*\(/;
const ROUTE_RES = [
  /\b(?:app|router|server|api)\.(get|post|put|patch|delete)\(\s*['"`]([^'"`]+)['"`]/i,
  /@(?:app|router|bp|api)\.(get|post|put|patch|delete)\(\s*['"]([^'"]+)['"]/i,
  /@(?:app|bp)\.route\(\s*['"]([^'"]+)['"](?:.*methods=\[['"](\w+))?/i,
  /@(Get|Post|Put|Patch|Delete)Mapping\(\s*(?:value\s*=\s*)?["']([^"']+)["']/,
];
const SAFE_WRAP = /\b(mask|redact|hash|sha256|encrypt|tokeni[sz]e|anonymi[sz]e|pseudonymi[sz]e|scrub)\w*\s*\(/i;

// Identifiers referenced in a snippet, classified as personal data.
export function personalFieldsIn(snippet) {
  const found = new Map();
  // Keep expressions inside template literals and f-strings; keep single-word
  // string keys ('email'); drop prose so "New signup" is not read as a field.
  let text = snippet.replace(/`([^`]*)`/g, (s, inner) => ' ' + (inner.match(/\$\{[^}]*\}/g) || []).join(' ') + ' ');
  text = text.replace(/\bf(['"])((?:(?!\1).)*)\1/g, (s, q, inner) => ' ' + (inner.match(/\{[^}]*\}/g) || []).join(' ') + ' ');
  text = text.replace(/(['"])(?:(?!\1).)*\1/g, s => /^['"]\w+['"]$/.test(s) ? s : ' ');
  const wrapRe = new RegExp(SAFE_WRAP.source, 'gi');
  for (const m of text.matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)) {
    const id = m[0];
    if (id.length < 3 || found.has(id)) continue;
    const c = classifyName(id);
    if (!c || c.category === 'child_context' || c.category === 'credential' || c.confidence < 0.6) continue;
    if (/^(name|mail|contact|location|age)$/i.test(id) && !PERSON_OBJ.test(text.slice(Math.max(0, m.index - 20), m.index))) continue;
    // Wrapped if an unclosed mask(/hash(/encrypt( call encloses this identifier.
    const before = text.slice(0, m.index);
    let wrapped = false;
    for (const w of before.matchAll(wrapRe)) {
      const seg = before.slice(w.index + w[0].length);
      const open = (seg.match(/\(/g) || []).length - (seg.match(/\)/g) || []).length;
      if (open >= 0) wrapped = true;
    }
    if (found.has(id) && !wrapped) continue;
    found.set(id, { name: id, category: c.category, confidence: c.confidence, protected: wrapped });
  }
  return [...found.values()];
}

// Call arguments may span lines; take until parentheses balance (max 8 lines).
function callSnippet(lines, i, col = 0) {
  let s = '', depth = 0, started = false;
  for (let j = i; j < Math.min(lines.length, i + 8); j++) {
    const text = j === i ? lines[j].slice(col) : lines[j];
    let k = 0;
    for (; k < text.length; k++) {
      const ch = text[k];
      if (ch === '(' || ch === '{') { depth++; started = true; } else if (ch === ')' || ch === '}') depth--;
      if (started && depth <= 0) { k++; break; }
    }
    s += text.slice(0, k) + '\n';
    if (started && depth <= 0) break;
  }
  return s;
}

// The vendor token must be used as a call or member access (mixpanel.track(, fbq(),
// not merely mentioned in a string, import path or regex.
const VENDOR_ANY = new RegExp(VENDORS.map(v => `(?:${v.re.source})`).join('|'), 'i');
for (const v of VENDORS) v.reG = new RegExp(v.re.source, 'gi');
function vendorCallAt(v, line) {
  v.reG.lastIndex = 0;
  for (const m of line.matchAll(v.reG)) {
    const next = line[m.index + m[0].length];
    if (m[0].endsWith('(') || next === '.' || next === '(') return m.index;
  }
  return -1;
}

// A bare `name` is only personal when it hangs off a person-like object.
const PERSON_OBJ = /(user|student|customer|client|parent|guardian|tutor|teacher|employee|patient|member|person|profile|account|applicant|lead|candidate)s?\??\.$/i;

export function extractCode(f, tableNames) {
  const routes = [], flows = [], tables = new Set(), encryptedFields = new Set();
  const lines = f.text.split('\n');
  // One combined regex for all tables (cost no longer grows with schema size).
  const alt = tableNames.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).sort((a, b) => b.length - a.length).join('|');
  const tableRe = alt ? new RegExp(`\\b(?:into|from|update|table|join|db\\.|prisma\\.|models\\.)\\s*[\`"']?(${alt})\\b|\\b(${alt})\\.(?:create|insert|find|update|save|upsert)`, 'gi') : null;
  const canon = new Map(tableNames.map(t => [t.toLowerCase(), t]));
  const quick = alt ? new RegExp(`\\b(?:${alt})\\b`, 'i') : null;
  let current = null; // the route whose handler we are inside
  lines.forEach((line, idx) => {
    const ln = idx + 1;
    if (/^\s*(\/\/|#(?!\[)|\*|\/\*|--)/.test(line)) return; // commented out
    for (const re of ROUTE_RES) {
      const m = re.exec(line);
      if (m) {
        const method = (m[1] && !m[1].startsWith('/') ? m[1] : (m[2] && !m[2].startsWith('/') ? m[2] : 'GET')).toUpperCase().replace('MAPPING', '');
        const path = [m[1], m[2]].find(x => x && x.startsWith('/')) || m[2] || m[1];
        current = { method, path, file: f.rel, line: ln, tables: [], fields: personalFieldsIn(callSnippet(lines, idx).slice(0, 2000)) };
        routes.push(current);
        break;
      }
    }
    if (tableRe && quick.test(line)) {
      for (const m of line.matchAll(tableRe)) {
        const t = canon.get((m[1] || m[2]).toLowerCase());
        if (!t) continue;
        tables.add(t); if (current && !current.tables.includes(t)) current.tables.push(t);
      }
    }
    if (/\bencrypt\w*\s*\(/i.test(line)) for (const p of personalFieldsIn(line)) encryptedFields.add(p.name);

    const logAt = line.search(LOG_RE);
    if (logAt >= 0) {
      const fields = personalFieldsIn(callSnippet(lines, idx, logAt));
      const bodyDump = /(?<!(redact|mask)\()\b(req|request)\.(body|query|params)\b(?!\.)|JSON\.stringify\(\s*(req|user|student|customer|payload|body)\b/.test(line);
      if (fields.length || bodyDump) flows.push({ kind: 'log', file: f.rel, line: ln, code: line.trim().slice(0, 200), fields, bodyDump, route: current });
    }
    if (VENDOR_ANY.test(line)) for (const v of VENDORS) {
      const at = vendorCallAt(v, line);
      if (at >= 0) {
        const fields = personalFieldsIn(callSnippet(lines, idx, at));
        if (fields.length) flows.push({ kind: 'third_party', vendor: v.id, vendorName: v.name, vendorKind: v.kind, file: f.rel, line: ln, code: line.trim().slice(0, 200), fields, route: current });
      }
    }
    const http = /\b(fetch|axios\.\w+|requests\.\w+|http\.(get|post|request)|got\.\w+)\s*\(\s*[`'"](http:\/\/(?!localhost|127\.0\.0\.1|0\.0\.0\.0)[^`'"]+)/.exec(line);
    if (http) {
      const fields = personalFieldsIn(callSnippet(lines, idx, http.index));
      flows.push({ kind: 'insecure_transport', url: http[3], file: f.rel, line: ln, code: line.trim().slice(0, 200), fields, route: current });
    }
  });
  return { routes, flows, tables: [...tables], encryptedFields: [...encryptedFields] };
}

export { tokens };
