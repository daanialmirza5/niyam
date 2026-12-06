// End-to-end API test: boots the real server on a temp data dir.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3290 + Math.floor(Math.random() * 50);
const BASE = `http://127.0.0.1:${PORT}`;
let proc, dir;

async function call(path, { method = 'GET', body, cookie, csrf = true } = {}) {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(csrf ? { 'x-niyam': '1' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json, cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
}
const login = async email => (await call('/api/login', { method: 'POST', body: { email, password: 'Niyam@2026' } })).cookie;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'niyam-test-'));
  proc = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DATA_DIR: dir, AI_PROVIDER: 'none', DEMO_PASSWORD: '' }, stdio: 'pipe' });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(BASE + '/api/status')).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
});
after(() => { proc?.kill(); try { rmSync(dir, { recursive: true, force: true }); } catch {} });

test('auth, RBAC and CSRF', async () => {
  assert.equal((await call('/api/projects')).status, 401);
  assert.equal((await call('/api/login', { method: 'POST', body: { email: 'dpo@niyam.local', password: 'wrong' } })).status, 401);
  const dpo = await login('dpo@niyam.local');
  assert.equal((await call('/api/projects/1/scan', { method: 'POST', cookie: dpo, csrf: false })).status, 403, 'CSRF header required');
  const aud = await login('auditor@niyam.local');
  assert.equal((await call('/api/projects/1/scan', { method: 'POST', cookie: aud })).status, 403, 'auditor cannot scan');
  assert.equal((await call('/api/ledger/verify', { cookie: aud })).status, 200, 'auditor can verify');
});

test('scan finds the planted DPDP violations, fixes raise the score', async () => {
  const dpo = await login('dpo@niyam.local');
  let v = (await call('/api/projects/1/scan', { method: 'POST', cookie: dpo })).json;
  const before = v.score.overall;
  const rules = new Set(v.findings.map(f => f.ruleId));
  for (const r of ['NIYAM-SEC-01', 'NIYAM-SEC-03', 'NIYAM-SEC-05', 'NIYAM-SEC-06', 'NIYAM-CHD-01', 'NIYAM-CHD-02', 'NIYAM-RET-01', 'NIYAM-BRC-01']) assert.ok(rules.has(r), `expected ${r}`);
  assert.ok(before < 60, `starting score ${before} should be low`);
  // Masked evidence only: no raw Aadhaar in the API response.
  assert.ok(!JSON.stringify(v).includes('222233334444'), 'raw Aadhaar must never be returned');

  for (let round = 0; round < 25; round++) {
    const f = v.findings.find(x => x.fixable && x.status === 'open' && x.ruleId !== 'NIYAM-PRC-01');
    if (!f) break;
    const plan = await call(`/api/projects/1/findings/${f.id}/fix`, { cookie: dpo });
    assert.equal(plan.status, 200, `plan for ${f.ruleId}: ${JSON.stringify(plan.json)}`);
    assert.ok(plan.json.changes.length > 0);
    const r = await call(`/api/projects/1/findings/${f.id}/fix`, { method: 'POST', cookie: dpo });
    assert.equal(r.status, 200);
    assert.ok(!r.json.findings.some(x => x.id === f.id), `${f.ruleId} should be resolved after its fix`);
    v = r.json;
  }
  assert.ok(v.score.overall > before + 30, `score should rise a lot: ${before} -> ${v.score.overall}`);
  const left = v.findings.filter(x => x.status === 'open').map(x => x.ruleId);
  assert.deepEqual(left.filter(x => x !== 'NIYAM-PRC-01'), [], `only the processor contract should remain: ${left}`);

  // Human-in-the-loop: the processor contract needs evidence.
  const prc = v.findings.find(x => x.ruleId === 'NIYAM-PRC-01');
  assert.equal((await call(`/api/projects/1/findings/${prc.fingerprint}/status`, { method: 'POST', cookie: dpo, body: { status: 'resolved' } })).status, 400);
  v = (await call(`/api/projects/1/findings/${prc.fingerprint}/status`, { method: 'POST', cookie: dpo, body: { status: 'resolved', note: 'DPA signed 2026-12-07, ref RZP-DPA-114' } })).json;
  assert.equal(v.score.overall, 100);

  // Reset restores the demo.
  v = (await call('/api/projects/1/reset', { method: 'POST', cookie: dpo })).json;
  assert.equal(v.score.overall, before);
});

test('evidence ledger detects tampering', async () => {
  const dpo = await login('dpo@niyam.local');
  assert.equal((await call('/api/ledger/verify', { cookie: dpo })).json.ok, true);
  const t = await call('/api/ledger/tamper', { method: 'POST', cookie: dpo });
  const bad = (await call('/api/ledger/verify', { cookie: dpo })).json;
  assert.equal(bad.ok, false);
  assert.equal(bad.brokenAt, t.json.seq);
  await call('/api/ledger/restore', { method: 'POST', cookie: dpo });
  assert.equal((await call('/api/ledger/verify', { cookie: dpo })).json.ok, true);
});

test('breach workflow enforces order and drafts notices', async () => {
  const dpo = await login('dpo@niyam.local');
  const inc = (await call('/api/projects/1/incidents', { method: 'POST', cookie: dpo, body: { title: 'Backup bucket exposed', description: 'a database backup was publicly readable', tables: ['students'], affectedCount: 12480, cyber: true } })).json;
  assert.equal(inc.state, 'DETECTED');
  assert.ok(inc.categories.includes('national_id'));
  assert.ok(inc.drafts.board_initial.includes('Data Protection Board'));
  assert.equal(inc.deadlines.find(d => d.id === 'board_report').basis, 'Rule 7(2): within 72 hours');
  assert.equal((await call(`/api/incidents/${inc.id}/transition`, { method: 'POST', cookie: dpo, body: { to: 'REPORT_FILED' } })).status, 409, 'cannot skip steps');
  const r = await call(`/api/incidents/${inc.id}/transition`, { method: 'POST', cookie: dpo, body: { to: 'ASSESSED' } });
  assert.equal(r.json.state, 'ASSESSED');
});
