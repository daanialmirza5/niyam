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
  proc = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DATA_DIR: dir, AI_PROVIDER: 'none', DEMO_PASSWORD: '', LOGIN_RATE_LIMIT: '500' }, stdio: 'pipe' });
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

test('sessions are server-side and revocable', async () => {
  const a = await login('dev@niyam.local');
  const b = await login('dev@niyam.local');
  assert.match(a, /^niyam_sess=[\w-]{40,}$/, 'opaque random token, not a user id');
  const sec = (await call('/api/security', { cookie: a })).json;
  assert.ok(sec.sessions.length >= 2);
  const other = (await call('/api/security', { cookie: b })).json.current;
  assert.equal((await call(`/api/security/sessions/${other}`, { method: 'DELETE', cookie: a })).status, 200);
  assert.equal((await call('/api/projects', { cookie: b })).status, 401, 'revoked session is rejected');
  await call('/api/logout', { method: 'POST', cookie: a });
  assert.equal((await call('/api/projects', { cookie: a })).status, 401, 'logout invalidates the token server-side');
});

test('account lockout after repeated failures', async () => {
  for (let i = 0; i < 5; i++) await call('/api/login', { method: 'POST', body: { email: 'auditor@niyam.local', password: 'nope' } });
  const r = await call('/api/login', { method: 'POST', body: { email: 'auditor@niyam.local', password: 'Niyam@2026' } });
  assert.equal(r.status, 429, 'locked even with the right password');
});

test('passkey ceremonies issue single-use challenges', async () => {
  const opts = await call('/api/passkeys/login/options', { method: 'POST' });
  assert.equal(opts.status, 200);
  assert.ok(opts.json.challenge.length >= 32);
  assert.match(opts.cookie, /^niyam_wa=/);
  const bad = await call('/api/passkeys/login/verify', { method: 'POST', body: { response: { id: 'x' } } });
  assert.equal(bad.status, 400, 'no challenge cookie -> rejected');
  const dpo = await login('dpo@niyam.local');
  const reg = await call('/api/passkeys/register/options', { method: 'POST', cookie: dpo });
  assert.equal(reg.json.rp.name, 'Niyam');
  assert.equal(reg.json.authenticatorSelection.residentKey, 'required');
});

test('GraphRAG answers with verified citations and linked findings', async () => {
  const eng = await login('dev@niyam.local');
  const a = (await call('/api/projects/1/ask', { method: 'POST', cookie: eng, body: { question: 'What happens if student Aadhaar data leaks?' } })).json;
  assert.ok(a.citations.includes('R7'), `cites Rule 7: ${a.citations}`);
  assert.ok(a.findings.some(f => f.title.includes('aadhaar')), 'links the Aadhaar finding');
  assert.ok(a.subgraph.nodes.length > 5 && a.subgraph.edges.length > 0);
  const g = (await call('/api/projects/1/graph', { cookie: eng })).json;
  assert.ok(g.stats.nodes > 50 && g.stats.byType.Law > 10);
  const cy = await fetch(`${BASE}/api/projects/1/graph.cypher`, { headers: { cookie: eng } });
  assert.match(await cy.text(), /MERGE \(n:Niyam:Law/);
});

test('signed ledger: proofs, bundle and offline CLI verification', async () => {
  const aud = await login('dpo@niyam.local'); // auditor is locked out by the previous test
  const v = (await call('/api/ledger/verify', { cookie: aud })).json;
  assert.equal(v.signed.signatureValid, true);
  assert.equal(v.signed.rootMatches, true);
  const p = (await call('/api/ledger/proof/1', { cookie: aud })).json;
  assert.equal(p.verified, true);
  const res = await fetch(`${BASE}/api/ledger/export`, { headers: { cookie: aud } });
  const bundle = await res.json();
  assert.equal(bundle.format, 'niyam-evidence-bundle/v1');
  const { writeFileSync } = await import('node:fs');
  const { execFileSync } = await import('node:child_process');
  const file = join(dir, 'bundle.json');
  writeFileSync(file, JSON.stringify(bundle));
  execFileSync(process.execPath, ['bin/niyam.js', 'verify', file], { cwd: ROOT }); // exit 0 = intact
  bundle.entries[0].actor = 'mallory';
  writeFileSync(file, JSON.stringify(bundle));
  assert.throws(() => execFileSync(process.execPath, ['bin/niyam.js', 'verify', file], { cwd: ROOT, stdio: 'pipe' }), 'edited bundle must fail');
});

test('control matrix and role-scoped access', async () => {
  const aud = await login('dpo@niyam.local');
  const c = (await call('/api/projects/1/controls', { cookie: aud })).json;
  assert.equal(c.controls.length, 19);
  assert.ok(c.tally.fail > 0);
  const dev = await login('dev@niyam.local');
  assert.equal((await call('/api/ledger/tamper', { method: 'POST', cookie: dev })).status, 403, 'engineer cannot tamper');
  assert.equal((await fetch(`${BASE}/healthz`)).status, 200);
});