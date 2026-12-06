// Application service: orchestrates connectors, scans, policy, fixes,
// incidents and the ledger. Every state change is published on the bus.
import { cpSync, rmSync, existsSync, statSync, mkdirSync } from 'node:fs';
import { join, resolve, basename } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { scanRepo } from './scan.js';
import { loadPack, evaluate, score as scoreOf } from '../policy/engine.js';
import { planFix, applyPlan, hasFix } from '../fix/fixes.js';
import { Incident } from '../breach/incident.js';
import { cite } from '../legal/corpus.js';
import { EVIDENCE } from './events.js';
import { buildGraph } from '../graph/kg.js';
import { GraphRAG, answer } from '../graph/graphrag.js';

const run = promisify(execFile);
const GIT_URL = /^https:\/\/(github\.com|gitlab\.com|bitbucket\.org)\/[\w.-]+\/[\w.-]+?(\.git)?\/?$/;
const err = (status, message) => Object.assign(new Error(message), { status });
// A fix is automatic only while it still has something to change: once the processor
// register exists, closing PRC-01 needs a human (a signed DPA), not a patch.
export const autoFixable = (f, facts) => !!f.fix && hasFix(f.fix) && !(f.fix === 'scaffold_processors' && Object.keys(facts?.processors || {}).length);

export class NiyamService {
  constructor({ repos, ledger, bus, classifier, dataDir, sampleDir }) {
    Object.assign(this, { repos, ledger, bus, classifier, dataDir, sampleDir });
    this.pack = loadPack();
    this.plans = new Map();
    this.running = new Set();
    this.tampered = null;
    // Observer: evidence events go to the hash-chained ledger.
    bus.subscribe('*', e => { if (EVIDENCE.test(e.type)) ledger.append(e.type, e.payload, e.actor); });
  }

  // ---------- projects ----------
  workspaceDir(name) { const d = join(this.dataDir, 'workspaces', `${name}-${Date.now().toString(36)}`); mkdirSync(join(this.dataDir, 'workspaces'), { recursive: true }); return d; }

  ensureSample() {
    if (this.repos.projects().length) return;
    const ws = this.workspaceDir('tinytutor');
    cpSync(this.sampleDir, ws, { recursive: true });
    const p = this.repos.addProject({ name: 'TinyTutor (demo EdTech app)', source_type: 'sample', source: 'samples/tinytutor', workspace: ws, managed: true });
    this.bus.publish('project.created', { projectId: p.id, name: p.name, source: p.source_type }, 'system');
  }

  async addProject({ type, source, name }, actor) {
    if (type === 'git') {
      if (!GIT_URL.test(source || '')) throw err(400, 'Use a public https URL on github.com, gitlab.com or bitbucket.org');
      const ws = this.workspaceDir(basename(source).replace(/\.git$/, '').replace(/[^\w.-]/g, '').slice(0, 40) || 'repo');
      try { await run('git', ['clone', '--depth', '1', '--single-branch', '--', source, ws], { timeout: 120_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }); }
      catch (e) { rmSync(ws, { recursive: true, force: true }); throw err(400, `Could not clone: ${String(e.stderr || e.message).split('\n')[0].slice(0, 160)}`); }
      const p = this.repos.addProject({ name: name || basename(source).replace(/\.git$/, ''), source_type: 'git', source, workspace: ws, managed: true });
      this.bus.publish('project.created', { projectId: p.id, name: p.name, source }, actor.email);
      return p;
    }
    if (type === 'path') {
      if (actor.role !== 'dpo') throw err(403, 'Only the DPO can scan a local path');
      const dir = resolve(source || '');
      if (!existsSync(dir) || !statSync(dir).isDirectory()) throw err(400, 'Folder not found');
      const p = this.repos.addProject({ name: name || basename(dir), source_type: 'path', source: dir, workspace: dir, managed: false });
      this.bus.publish('project.created', { projectId: p.id, name: p.name, source: 'local path' }, actor.email);
      return p;
    }
    throw err(400, 'type must be git or path');
  }

  project(id) { const p = this.repos.project(Number(id)); if (!p) throw err(404, 'Project not found'); return p; }

  // ---------- scanning ----------
  async scan(projectId, actor = 'system') {
    const p = this.project(projectId);
    if (this.running.has(p.id)) throw err(409, 'A scan is already running for this project');
    this.running.add(p.id);
    const scanId = this.repos.startScan(p.id, actor);
    try {
      const result = await scanRepo(p.workspace, { classifier: this.classifier,
        onProgress: m => this.bus.publish('scan.progress', { projectId: p.id, scanId, ...m }, actor) });
      const findings = evaluate(result, this.pack);
      const { root, categories, ...stored } = result;
      const sc = scoreOf(this.merge(p.id, findings), this.pack, result.facts);
      this.repos.finishScan(scanId, sc.overall, { ...stored, findings, packVersion: this.pack.version });
      const counts = findings.reduce((m, f) => (m[f.severity] = (m[f.severity] || 0) + 1, m), {});
      this.bus.publish('scan.completed', { projectId: p.id, scanId, score: sc.overall, findings: findings.length, counts,
        personalFields: result.stats.personalFields, files: result.stats.files, rulePack: this.pack.version, classifier: result.stats.classifier }, actor);
      return this.view(p.id);
    } finally { this.running.delete(p.id); }
  }

  merge(projectId, findings) {
    const st = this.repos.findingStates(projectId);
    return findings.map(f => { const s = st.get(f.fingerprint); return s ? { ...f, status: s.status, statusNote: s.note, statusBy: s.actor, statusAt: s.at } : { ...f, status: 'open' }; });
  }

  view(projectId) {
    const p = this.project(projectId);
    const last = this.repos.latestScan(p.id);
    if (!last) return { project: p, scanned: false, running: this.running.has(p.id) };
    const r = last.result;
    const findings = this.merge(p.id, r.findings).map(f => ({ ...f, fixable: autoFixable(f, r.facts) && !!p.managed, citations: f.citations.map(cite).filter(Boolean) }));
    const sc = scoreOf(findings, this.pack, r.facts);
    return {
      project: { ...p, workspace: undefined }, scanned: true, running: this.running.has(p.id),
      scan: { id: last.id, at: last.finished_at, by: last.actor },
      stats: r.stats, facts: r.facts, score: sc, findings,
      inventory: r.assets.map(a => ({ container: a.container, name: a.name, category: a.category, tier: a.tier, protected: a.protected, child: a.childContainer, file: a.file, line: a.line, by: a.by, confidence: a.confidence })),
      dataMap: r.dataMap, flows: r.flows.length, history: this.repos.scanHistory(p.id), packVersion: r.packVersion,
    };
  }

  findingOf(projectId, findingId) {
    const v = this.view(projectId);
    const f = v.findings?.find(x => x.id === findingId);
    if (!f) throw err(404, 'Finding not found (rescan?)');
    return { v, f };
  }

  async explain(projectId, findingId) {
    const { f } = this.findingOf(projectId, findingId);
    const rule = this.pack.rules.find(r => r.id === f.ruleId);
    const ex = await this.classifier.explain({ ...f, citations: undefined }, rule);
    return { ...ex, citations: ex.citations.map(cite).filter(Boolean) };
  }

  // ---------- fixes ----------
  planFix(projectId, findingId) {
    const p = this.project(projectId);
    if (!p.managed) throw err(400, 'Fixes can be applied only to workspaces Niyam manages (demo or cloned repos)');
    const { f } = this.findingOf(projectId, findingId);
    const last = this.repos.latestScan(p.id).result;
    const plan = planFix({ ...f, citations: f.citations.map(c => c.id) }, { root: p.workspace, scan: last });
    if (!plan || !plan.changes.length) throw err(422, plan?.notes?.join(' ') || 'No automatic fix for this finding');
    this.plans.set(`${p.id}:${findingId}`, plan);
    return { ...plan, changes: plan.changes.map(({ path, diff, before, after }) => ({ path, diff, kind: before == null ? 'create' : after == null ? 'delete' : 'modify' })) };
  }

  async applyFix(projectId, findingId, actor) {
    const p = this.project(projectId);
    const plan = this.plans.get(`${p.id}:${findingId}`) || this.planFix(projectId, findingId) && this.plans.get(`${p.id}:${findingId}`);
    const files = applyPlan(p.workspace, plan);
    this.plans.delete(`${p.id}:${findingId}`);
    const { f } = this.findingOf(projectId, findingId);
    this.bus.publish('fix.applied', { projectId: p.id, findingId, ruleId: f.ruleId, title: plan.title, files }, actor);
    return this.scan(p.id, actor);
  }

  setStatus(projectId, fingerprint, status, note, actor) {
    const p = this.project(projectId);
    if (!['accepted', 'resolved', 'open'].includes(status)) throw err(400, 'bad status');
    if (status !== 'open' && !(note || '').trim()) throw err(400, 'A justification or evidence reference is required');
    this.repos.setFindingState(p.id, fingerprint, status, note || null, actor);
    this.bus.publish(`finding.${status}`, { projectId: p.id, fingerprint, note: note || null }, actor);
    return this.view(p.id);
  }

  async resetDemo(projectId, actor) {
    const p = this.project(projectId);
    if (p.source_type !== 'sample') throw err(400, 'Only the demo project can be reset');
    rmSync(p.workspace, { recursive: true, force: true });
    cpSync(this.sampleDir, p.workspace, { recursive: true });
    this.repos.clearFindingStates(p.id);
    this.bus.publish('project.reset', { projectId: p.id }, actor);
    return this.scan(p.id, actor);
  }

  // ---------- knowledge graph & GraphRAG ----------
  graph(projectId) { return buildGraph(this.pack, this.view(projectId)); }
  async ask(projectId, question) {
    const v = this.view(projectId);
    return answer(new GraphRAG(buildGraph(this.pack, v)), question, { llm: this.classifier.primary, projectName: v.project?.name });
  }

  // ---------- control testing (auditor) ----------
  // One row per rule: pass / fail / accepted / resolved, with ledger evidence refs.
  controls(projectId) {
    const v = this.view(projectId);
    if (!v.scanned) return { scanned: false, controls: [] };
    const pid = Number(projectId);
    const entries = this.ledger.list({ limit: 5000 }).filter(e => e.payload?.projectId === pid);
    const fpRule = new Map(v.findings.map(f => [f.fingerprint, f.ruleId]));
    const evidenceFor = ruleId => entries.filter(e => e.payload.ruleId === ruleId || fpRule.get(e.payload.fingerprint) === ruleId)
      .map(e => ({ seq: e.seq, type: e.type, ts: e.ts, actor: e.actor, note: e.payload.note || e.payload.title || null })).slice(0, 6);
    const lastScan = entries.find(e => e.type === 'scan.completed');
    const controls = this.pack.rules.map(r => {
      const fs = v.findings.filter(f => f.ruleId === r.id);
      const applicable = r.obligation !== 'children' || v.facts.children;
      const status = !applicable ? 'n/a' : !fs.length ? 'pass' : fs.some(f => f.status === 'open') ? 'fail' : fs.every(f => f.status === 'resolved') ? 'resolved' : 'accepted';
      return { id: r.id, title: r.title.replace(/\{.*?\}/g, '…').replace(/[:\s…]+$/, ''), obligation: r.obligation, severity: r.severity, cite: r.cite, status,
        open: fs.filter(f => f.status === 'open').length, evidence: evidenceFor(r.id), testedAt: lastScan?.ts || v.scan.at, testedBy: lastScan ? `ledger #${lastScan.seq}` : null };
    });
    const tally = controls.reduce((m, c) => (m[c.status] = (m[c.status] || 0) + 1, m), {});
    return { scanned: true, project: v.project.name, packVersion: v.packVersion, score: v.score.overall, tally, controls };
  }

  // ---------- incidents ----------
  incidents(projectId) { return this.repos.incidents(Number(projectId)).map(r => new Incident(r).view()); }
  createIncident(projectId, body, actor) {
    const p = this.project(projectId);
    const scan = this.repos.latestScan(p.id)?.result;
    const tables = (body.tables || []).filter(Boolean);
    if (!body.title || !tables.length) throw err(400, 'Title and at least one affected table are required');
    const inc = Incident.create({ projectId: p.id, ...body, tables, actor, scan });
    const saved = new Incident(this.repos.saveIncident(inc));
    this.bus.publish('incident.detected', { projectId: p.id, incidentId: saved.id, title: body.title, tables, affectedCount: Number(body.affectedCount) || 0 }, actor);
    return saved.view();
  }
  transitionIncident(id, to, note, actor) {
    const row = this.repos.incident(Number(id));
    if (!row) throw err(404, 'Incident not found');
    const inc = new Incident(row).transition(to, actor, note);
    this.repos.saveIncident(inc);
    this.bus.publish(`incident.${to.toLowerCase()}`, { incidentId: inc.id, projectId: inc.project_id, note: note || null }, actor);
    return inc.view();
  }

  // ---------- ledger (incl. tamper demo for judges) ----------
  tamper(actor) {
    // Simulates an insider quietly improving an old compliance score.
    const row = this.repos.db.prepare("SELECT * FROM ledger WHERE type = 'scan.completed' ORDER BY seq LIMIT 1").get()
      || this.repos.db.prepare('SELECT * FROM ledger ORDER BY seq LIMIT 1').get();
    if (!row) throw err(400, 'Ledger is empty');
    if (this.tampered) this.restore();
    this.tampered = { seq: row.seq, payload: row.payload };
    const p = JSON.parse(row.payload);
    const was = p.score;
    if (typeof p.score === 'number') p.score = 99; else p.tampered = true;
    this.repos.db.prepare('UPDATE ledger SET payload = ? WHERE seq = ?').run(JSON.stringify(p), row.seq);
    return { seq: row.seq, change: typeof was === 'number' ? `score ${was}% → 99%` : 'payload edited' };
  }
  restore() {
    if (!this.tampered) return { restored: false };
    this.repos.db.prepare('UPDATE ledger SET payload = ? WHERE seq = ?').run(this.tampered.payload, this.tampered.seq);
    const seq = this.tampered.seq; this.tampered = null;
    return { restored: true, seq };
  }
}
