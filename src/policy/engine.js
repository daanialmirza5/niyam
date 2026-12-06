// Policy engine (Specification pattern). YAML rules compile into composable
// predicate objects; evaluation is pure, so it is deterministic, testable and
// parallel-safe. The AI never decides a verdict: only these rules do.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import YAML from 'yaml';
import { CATEGORIES } from '../detect/lexicon.js';
import { cite } from '../legal/corpus.js';

// ---- Specifications ----
class Spec { and(o) { return new All([this, o]); } }
class Eq extends Spec { constructor(k, v) { super(); Object.assign(this, { k, v }); } test(x) { const a = x[this.k]; return Array.isArray(a) ? a.includes(this.v) : a === this.v; } }
class In extends Spec { constructor(k, vs) { super(); Object.assign(this, { k, vs }); } test(x) { const a = x[this.k]; return Array.isArray(a) ? a.some(v => this.vs.includes(v)) : this.vs.includes(a); } }
class NotIn extends Spec { constructor(k, vs) { super(); Object.assign(this, { k, vs }); } test(x) { return !new In(this.k, this.vs).test(x); } }
class Min extends Spec { constructor(k, n) { super(); Object.assign(this, { k, n }); } test(x) { return Number(x[this.k] || 0) >= this.n; } }
class Matches extends Spec { constructor(k, re) { super(); Object.assign(this, { k, re: new RegExp(re, 'i') }); } test(x) { return this.re.test(String(x[this.k] ?? '')); } }
class All extends Spec { constructor(s) { super(); this.s = s; } test(x) { return this.s.every(p => p.test(x)); } }
class Any extends Spec { constructor(s) { super(); this.s = s; } test(x) { return this.s.some(p => p.test(x)); } }
class Not extends Spec { constructor(s) { super(); this.s = s; } test(x) { return !this.s.test(x); } }
const TRUE = { test: () => true };

export function compile(where) {
  if (!where) return TRUE;
  const parts = [];
  for (const [k, v] of Object.entries(where)) {
    if (k === 'all') parts.push(new All(v.map(compile)));
    else if (k === 'any') parts.push(new Any(v.map(compile)));
    else if (k === 'not') parts.push(new Not(compile(v)));
    else if (Array.isArray(v)) parts.push(new In(k, v));
    else if (v && typeof v === 'object') {
      if ('not_in' in v) parts.push(new NotIn(k, v.not_in));
      if ('in' in v) parts.push(new In(k, v.in));
      if ('min' in v) parts.push(new Min(k, v.min));
      if ('gt' in v) parts.push(new Min(k, v.gt + 1e-9));
      if ('matches' in v) parts.push(new Matches(k, v.matches));
      if ('eq' in v) parts.push(new Eq(k, v.eq));
    } else parts.push(new Eq(k, v));
  }
  return parts.length === 1 ? parts[0] : new All(parts);
}

// ---- Rule pack ----
const RULE_FILE = new URL('./dpdp.rules.yaml', import.meta.url);
export function loadPack(path = RULE_FILE) {
  const pack = YAML.parse(readFileSync(path, 'utf8'));
  pack.rules = pack.rules.map(r => ({ ...r, _where: compile(r.where), _facts: compile(r.facts), _esc: r.escalate ? compile(r.escalate.when) : null }));
  for (const r of pack.rules) for (const c of r.cite || []) if (!cite(c)) throw new Error(`Rule ${r.id} cites unknown ${c}`);
  return pack;
}

const SEV = { critical: 4, high: 3, medium: 2, low: 1 };
export const sevRank = s => SEV[s] || 0;

function fill(tpl, x) { return tpl.replace(/\{(\w+)\}/g, (_, k) => x[k] ?? ''); }
const fp = (...p) => createHash('sha256').update(p.join('|')).digest('hex').slice(0, 12);

// Collections the rules can target, with derived properties.
function collections(scan) {
  const label = c => CATEGORIES[c]?.label || c;
  return {
    assets: scan.assets.map(a => ({ ...a, label: label(a.category) })),
    flows: scan.flows.map(f => {
      const un = f.fields.filter(x => !x.protected);
      return { ...f, unprotectedCount: un.length, highTierCount: un.filter(x => CATEGORIES[x.category]?.tier === 'high').length,
        fieldList: un.map(x => x.name).join(', ') || 'request body',
        host: f.url ? new URL(f.url).host : '', contractSigned: scan.facts.processors?.[f.vendor]?.dpa_status === 'signed' };
    }),
    literals: scan.literals,
    repo: [{ id: 'repo' }],
  };
}

export function evaluate(scan, pack) {
  const cols = collections(scan);
  const findings = [];
  for (const rule of pack.rules) {
    if (!rule._facts.test(scan.facts)) continue;
    const items = (cols[rule.target] || []).filter(x => rule._where.test(x));
    const groups = new Map();
    for (const it of items) {
      const key = rule.group_by ? it[rule.group_by] : `${it.file || ''}:${it.line || ''}:${it.container || ''}:${it.name || ''}:${it.detector || ''}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(it);
    }
    for (const [key, its] of groups) {
      const it = its[0];
      const severity = rule._esc && its.some(x => rule._esc.test(x)) ? rule.escalate.to : rule.severity;
      const where = rule.target === 'repo' ? { file: null, line: null } : { file: it.file, line: it.line };
      const agg = {
        n: its.length,
        nameList: [...new Set(its.map(x => x.name))].join(', '),
        literalSummary: rule.target === 'literals' ? its.map(x => `${x.count} ${x.label}${x.count > 1 ? (x.label.endsWith('s') ? 'es' : 's') : ''}`).join(', ') : '',
        total: its.reduce((s, x) => s + (x.count || 1), 0),
      };
      findings.push({
        id: `${rule.id}-${fp(rule.id, key)}`,
        fingerprint: fp(rule.id, key),
        ruleId: rule.id, obligation: rule.obligation, severity,
        title: fill(rule.title, { ...it, ...agg, file: it.file?.split('/').pop() }),
        ...where,
        evidence: evidenceOf(rule, its),
        citations: rule.cite,
        fix: rule.fix || null,
        detail: rule.target === 'repo' ? { facts: pickFacts(rule, scan.facts) } : { items: its.map(slim) },
      });
    }
  }
  findings.sort((a, b) => sevRank(b.severity) - sevRank(a.severity) || a.ruleId.localeCompare(b.ruleId));
  return findings;
}

function slim(x) {
  const { text, ...rest } = x; // never carry file bodies
  return rest;
}
function pickFacts(rule, facts) { return Object.fromEntries(Object.keys(rule.facts || {}).map(k => [k, facts[k]])); }
function evidenceOf(rule, its) {
  const it = its[0];
  if (rule.target === 'assets') return its.map(x => `${x.file}:${x.line}  ${x.raw}`).join('\n');
  if (rule.target === 'flows') return its.map(x => `${x.file}:${x.line}  ${x.code}`).join('\n');
  if (rule.target === 'literals') return its.map(x => `${x.label}: ${x.samples.join(', ')}  (masked, line ${x.line})`).join('\n');
  return null;
}

// ---- Readiness score ----
// Non-saturating: every resolved finding moves the score, and only zero open
// findings reaches 100. score = 100 * K / (K + penalty).
const PENALTY = { critical: 50, high: 25, medium: 10, low: 4 };
const K = 40;
const K_OVERALL = 400;
export function score(findings, pack, facts) {
  const byOb = {};
  for (const [id, ob] of Object.entries(pack.obligations)) {
    if (id === 'children' && !facts.children) { byOb[id] = { ...ob, id, score: null, applicable: false, open: 0 }; continue; }
    const open = findings.filter(f => f.obligation === id && f.status !== 'resolved');
    const pen = open.reduce((s, f) => s + (f.status === 'accepted' ? 0 : PENALTY[f.severity] || 0), 0);
    byOb[id] = { ...ob, id, applicable: true, score: Math.round(100 * K / (K + pen)), open: open.filter(f => f.status !== 'accepted').length };
  }
  // Overall: same curve over the obligation-weighted penalty, so every fix moves it
  // and heavier obligations (security, children) move it most.
  const app = Object.values(byOb).filter(o => o.applicable);
  const avgW = app.reduce((s, o) => s + o.weight, 0) / app.length;
  const weighted = findings.filter(f => f.status === 'open').reduce((s, f) => s + (PENALTY[f.severity] || 0) * ((pack.obligations[f.obligation]?.weight || avgW) / avgW), 0);
  const overall = Math.round(100 * K_OVERALL / (K_OVERALL + weighted));
  return { overall, obligations: Object.values(byOb).map(({ cite: c, ...o }) => ({ ...o, citations: c })) };
}
