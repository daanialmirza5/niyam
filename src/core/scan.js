// Scan pipeline (Chain of Responsibility):
//   connectors -> lexicon (cheap, certain) -> AI strategy (only ambiguous) ->
//   value detectors (checksummed) -> repo facts -> data map.
// Output is a plain "facts" object that the policy engine evaluates.
import { walk } from '../connectors/repo.js';
import { SCHEMA_CONNECTORS } from '../connectors/schema.js';
import { extractCode, CODE_EXT } from '../connectors/code.js';
import { classifyName, tierOf, CATEGORIES } from '../detect/lexicon.js';
import { findValues, mask, fingerprintValue } from '../detect/patterns.js';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import YAML from 'yaml';

const ACCEPT = 0.75, AMBIGUOUS = 0.35;
const PROTECTED_TYPES = /^(BYTEA|BLOB|VARBINARY|BINARY|BYTES|LONGBLOB|MEDIUMBLOB)/i;
const PROTECTED_COMMENT = /encrypt|tokeni[sz]ed|hashed|bcrypt|argon2|kms/i;

function fileContext(rel) {
  if (/\.log$|(^|\/)logs?\//i.test(rel)) return 'log';
  if (/\.(csv|tsv|json|jsonl|ndjson|xml|ya?ml)$/i.test(rel) || /(^|\/)(seed|seeds|fixtures?|data|dumps?|backup)s?\//i.test(rel) || /insert\s+into/i.test(rel)) return 'data';
  if (/\.(sql)$/i.test(rel)) return 'data';
  if (/\.(md|txt|html?)$/i.test(rel)) return 'doc';
  return 'code';
}

export async function scanRepo(root, { classifier, onProgress = () => {} } = {}) {
  const t0 = performance.now();
  onProgress({ stage: 'discover', message: 'Reading repository' });
  const files = walk(root);
  const totalLines = files.reduce((n, f) => n + f.text.split('\n').length, 0);
  onProgress({ stage: 'discover', message: `${files.length} files, ${totalLines.toLocaleString('en-IN')} lines` });

  // 1. Schema connectors (Adapter): every storage format -> one field shape.
  const raw = [];
  for (const f of files) for (const c of SCHEMA_CONNECTORS) if (c.supports(f)) raw.push(...c.extract(f).map(x => ({ ...x, connector: c.id })));
  const tableNames = [...new Set(raw.filter(r => r.kind === 'column').map(r => r.container))];
  onProgress({ stage: 'schema', message: `${raw.length} fields in ${tableNames.length} tables / models` });

  // 2. Code connector: routes, log/third-party/HTTP flows, table references.
  const routes = [], flows = [], fileTables = {}, encrypted = new Set();
  for (const f of files) {
    if (!CODE_EXT.test(f.name)) continue;
    const r = extractCode(f, tableNames);
    routes.push(...r.routes); flows.push(...r.flows);
    fileTables[f.rel] = r.tables;
    r.encryptedFields.forEach(x => encrypted.add(x));
  }
  onProgress({ stage: 'code', message: `${routes.length} API routes, ${flows.length} data flows to logs / third parties` });

  // 3. Classify fields: lexicon first, AI only for the ambiguous band.
  const siblingsOf = c => raw.filter(r => r.container === c).map(r => r.name);
  const assets = [], ambiguous = [];
  raw.forEach((r, i) => {
    const g = classifyName(r.name);
    if (!g) return;
    const a = { id: `a${i}`, ...r, category: g.category, confidence: g.confidence, by: 'lexicon', childLinked: !!g.childLinked,
      protected: g.protectedByName || PROTECTED_TYPES.test(r.type || '') || PROTECTED_COMMENT.test(r.comment || '') || encrypted.has(r.name) };
    if (g.category === 'child_context') { if (g.confidence >= 0.5) assets.push(a); return; }
    if (g.confidence >= ACCEPT && g.category !== 'name') assets.push(a);
    else if (g.confidence >= AMBIGUOUS || g.category === 'name') { ambiguous.push({ id: a.id, name: r.name, container: r.container, siblings: siblingsOf(r.container), guess: g, asset: a }); }
  });
  if (ambiguous.length) {
    onProgress({ stage: 'ai', message: `${ambiguous.length} ambiguous fields sent to ${classifier?.label || 'offline rules'} (names only, no values)` });
    const res = classifier ? await classifier.classifyFields(ambiguous.slice(0, 80)) : [];
    const byId = new Map(res.map(x => [x.id, x]));
    for (const amb of ambiguous) {
      const r = byId.get(amb.id);
      if (r && r.category && r.confidence >= 0.6) assets.push({ ...amb.asset, category: r.category, confidence: r.confidence, by: r.by });
    }
  }

  // Container-level child context: a table with dob + school/grade/guardian is about children.
  const childContainers = new Set();
  for (const c of tableNames) {
    const cats = assets.filter(a => a.container === c).map(a => a.category);
    const ctx = assets.filter(a => a.container === c && a.category === 'child_context').length;
    if (ctx >= 2 || (ctx >= 1 && cats.includes('dob')) || assets.some(a => a.container === c && a.childLinked)) childContainers.add(c);
  }
  for (const a of assets) a.childContainer = childContainers.has(a.container);
  const personal = assets.filter(a => a.category !== 'child_context');
  for (const a of personal) a.tier = tierOf(a.category);

  // 4. Value detectors over every file (checksummed: Verhoeff, Luhn, PAN shape).
  onProgress({ stage: 'values', message: 'Checking file contents for Aadhaar, PAN, card, UPI, phone and email values' });
  const literals = new Map();
  for (const f of files) {
    const ctx = fileContext(f.rel);
    if (ctx === 'doc') continue;
    const lines = f.text.split('\n');
    lines.forEach((line, i) => {
      if (/niyam:\s*ignore/i.test(line)) return;
      for (const h of findValues(line)) {
        if (['phone', 'email'].includes(h.category) && ctx === 'code') continue; // support numbers in code are noise
        if (h.detector === 'ifsc_acct') continue; // IFSC alone identifies a branch, not a person
        const fp = fingerprintValue(h.value);
        const key = `${f.rel}|${fp}`;
        if (!literals.has(key)) literals.set(key, { file: f.rel, line: i + 1, context: ctx, detector: h.detector, label: h.label,
          category: h.category, tier: tierOf(h.category), masked: mask(h.value, h.category), fingerprint: fp, count: 0 });
        literals.get(key).count++;
      }
    });
  }
  // Group literals per file + detector so one log file is one finding with a count.
  const litGroups = {};
  for (const l of literals.values()) {
    const k = `${l.file}|${l.detector}`;
    (litGroups[k] ||= { ...l, samples: [], count: 0 });
    litGroups[k].count += l.count;
    if (litGroups[k].samples.length < 3) litGroups[k].samples.push(l.masked);
  }

  // 5. Repo facts: does the codebase have consent records, notices, rights endpoints...?
  const corpus = files.map(f => `${f.rel}\n${f.text}`).join('\n').toLowerCase();
  const names = files.map(f => f.rel.toLowerCase());
  const has = re => re.test(corpus);
  const facts = {
    personalData: personal.length > 0 || literals.size > 0,
    children: childContainers.size > 0,
    consentRecord: has(/create table\s+(if not exists\s+)?\w*consent|consent_(records?|log|ledger)\b|model\s+consent/),
    consentWithdrawal: has(/withdraw\w*[_ ]?consent|consent\w*[_ ]withdraw|revoke[_ ]?consent/),
    parentalConsent: has(/(parent|guardian)\w*[_ ]?consent|verifiable[_ ]?(parental[_ ]?)?consent/),
    privacyNotice: names.some(n => /privacy|notice/.test(n.split('/').pop())) || has(/privacy notice|privacy policy/),
    grievance: has(/grievance|data protection officer/),
    retention: has(/retention[_ ]?(policy|days|period)|retain_days|erase_after|purge_after|delete_after_days/),
    erasureEndpoint: routes.some(r => (r.method === 'DELETE' && /(user|account|me|profile|student|customer|data)/i.test(r.path)) || /eras|forget|deletion/i.test(r.path)),
    accessEndpoint: routes.some(r => /(export|my-?data|data-?access|download-?data|\/me\/data)/i.test(r.path)),
    breachRunbook: names.some(n => /(incident|breach|runbook)/.test(n)) || has(/incident response plan|breach response/),
    accessLogging: has(/audit[_ ]?log|access[_ ]?log(ger|ging)?\b/),
    processors: {},
  };
  const procFile = ['privacy/processors.yaml', 'privacy/processors.yml'].map(p => join(root, p)).find(existsSync);
  if (procFile) {
    try { for (const p of (YAML.parse(readFileSync(procFile, 'utf8'))?.processors || [])) facts.processors[p.id] = p; } catch {}
  }

  // 6. Data map: sources (routes) -> stores (tables) -> sinks (logs, vendors, plain HTTP).
  const nodes = new Map(), edges = new Map();
  const node = (id, type, label, extra = {}) => { if (!nodes.has(id)) nodes.set(id, { id, type, label, ...extra }); return id; };
  const edge = (from, to, cats) => { const k = `${from}>${to}`; const e = edges.get(k) || { from, to, categories: new Set() }; cats.forEach(c => e.categories.add(c)); edges.set(k, e); };
  const tableCats = c => [...new Set(personal.filter(a => a.container === c).map(a => a.category))];
  for (const t of tableNames) {
    const cats = tableCats(t);
    if (cats.length) node(`t:${t}`, 'store', t, { categories: cats, child: childContainers.has(t), unprotected: personal.filter(a => a.container === t && !a.protected && a.tier === 'high').length });
  }
  for (const r of routes) {
    const ts = r.tables.filter(t => nodes.has(`t:${t}`));
    const rid = node(`r:${r.method} ${r.path}`, 'source', `${r.method} ${r.path}`, { file: r.file });
    for (const t of ts) edge(rid, `t:${t}`, tableCats(t));
  }
  for (const fl of flows) {
    const sinkId = fl.kind === 'log' ? node('s:logs', 'sink', 'Application logs', { sinkKind: 'log' })
      : fl.kind === 'third_party' ? node(`s:${fl.vendor}`, 'sink', fl.vendorName, { sinkKind: fl.vendorKind })
      : node(`s:http:${new URL(fl.url).host}`, 'sink', `${new URL(fl.url).host} (HTTP)`, { sinkKind: 'insecure' });
    const ts = (fl.route ? fl.route.tables : fileTables[fl.file] || []).filter(t => nodes.has(`t:${t}`));
    const cats = fl.fields.length ? [...new Set(fl.fields.map(f => f.category))] : ['request body'];
    if (ts.length) ts.forEach(t => edge(`t:${t}`, sinkId, cats));
    else if (fl.route) edge(`r:${fl.route.method} ${fl.route.path}`, sinkId, cats);
    else {
      // Library module (e.g. analytics.js): attach to stores whose fields it sends.
      const fieldNames = new Set(fl.fields.map(f => f.name));
      const hits = t => personal.filter(a => a.container === t && fieldNames.has(a.name)).length;
      const best = Math.max(0, ...tableNames.map(hits));
      const stores = best ? tableNames.filter(t => nodes.has(`t:${t}`) && hits(t) === best) : [];
      if (stores.length) stores.forEach(t => edge(`t:${t}`, sinkId, cats));
      else edge(node(`f:${fl.file}`, 'source', fl.file.split('/').pop()), sinkId, cats);
    }
  }
  for (const fl of flows) delete fl.route?.fields;
  for (const fl of flows) if (fl.route) fl.route = `${fl.route.method} ${fl.route.path}`;
  const dataMap = { nodes: [...nodes.values()], edges: [...edges.values()].map(e => ({ ...e, categories: [...e.categories] })) };
  // Drop source nodes with no edges (routes that touch no personal data).
  const used = new Set(dataMap.edges.flatMap(e => [e.from, e.to]));
  dataMap.nodes = dataMap.nodes.filter(n => n.type !== 'source' || used.has(n.id));

  const ms = Math.round(performance.now() - t0);
  const stats = {
    files: files.length, lines: totalLines, tables: tableNames.length, fields: raw.length,
    personalFields: personal.length, highRisk: personal.filter(a => a.tier === 'high').length,
    routes: routes.length, flows: flows.length, literals: literals.size, ambiguous: ambiguous.length,
    ms, linesPerSec: Math.round(totalLines / Math.max(ms, 1) * 1000), classifier: classifier?.label || 'offline',
  };
  onProgress({ stage: 'done', message: `Scanned in ${ms} ms` });
  return { root, stats, assets: personal, childContexts: assets.filter(a => a.category === 'child_context'), flows, routes,
    literals: Object.values(litGroups), facts, dataMap, categories: CATEGORIES };
}
