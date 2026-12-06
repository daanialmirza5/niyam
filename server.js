// Niyam server: REST API + live event stream + dashboard.
import dotenv from 'dotenv';
import express from 'express';
import { randomBytes } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, Repos } from './src/core/db.js';
import { Ledger } from './src/core/ledger.js';
import { Signer } from './src/core/attest.js';
import { EventBus } from './src/core/events.js';
import { NiyamService } from './src/core/service.js';
import { makeClassifier, PRESETS } from './src/ai/provider.js';
import { hashPassword, checkPassword, sessions, can, rateLimit, lockout, ROLES, ROLE_LABEL } from './src/core/auth.js';
import { Passkeys } from './src/core/passkeys.js';
import { CORPUS, cite, SOURCES } from './src/legal/corpus.js';
import { STEP_LABEL } from './src/breach/incident.js';

dotenv.config({ quiet: true });
const ROOT = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3200);
const DATA = process.env.DATA_DIR || join(ROOT, 'data');
const PROD = process.env.NODE_ENV === 'production';
const DEMO = process.env.DEMO_MODE !== 'false';
const VERSION = '1.1.0';

const db = openDb(process.env.DB_FILE || join(DATA, 'niyam.db'));
const repos = new Repos(db);
const signer = new Signer({ pem: process.env.LEDGER_SIGNING_KEY?.replace(/\\n/g, '\n'), file: join(DATA, 'keys', 'ledger-ed25519.pem') });
const ledger = new Ledger(db, signer);
const bus = new EventBus();
const classifier = makeClassifier();
const svc = new NiyamService({ repos, ledger, bus, classifier, dataDir: DATA, sampleDir: join(ROOT, 'samples', 'tinytutor') });
const secret = process.env.SESSION_SECRET || (PROD ? (() => { throw new Error('SESSION_SECRET is required in production'); })() : randomBytes(32).toString('hex'));
const sess = sessions(db, secret);
const passkeys = new Passkeys(db, { rpId: process.env.RP_ID, origin: process.env.ORIGIN });

// Demo users (one per role). Passwords are hashed; DEMO_PASSWORD overrides.
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || 'Niyam@2026';
for (const [email, name, role] of [['dpo@niyam.local', 'Priya Nair', 'dpo'], ['dev@niyam.local', 'Arjun Mehta', 'engineer'], ['auditor@niyam.local', 'Kavya Rao', 'auditor']]) {
  const u = repos.userByEmail(email);
  if (!u || !checkPassword(DEMO_PASSWORD, u.pass_hash)) repos.upsertUser({ email, name, role, pass_hash: hashPassword(DEMO_PASSWORD) });
}
svc.ensureSample();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', process.env.TRUST_PROXY ? (/^\d+$/.test(process.env.TRUST_PROXY) ? Number(process.env.TRUST_PROXY) : process.env.TRUST_PROXY) : 'loopback');

// Security headers (strict CSP: no inline scripts, no third-party scripts).
app.use((req, res, next) => {
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), publickey-credentials-get=(self), publickey-credentials-create=(self)');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  if (PROD) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
  next();
});
app.use(express.json({ limit: '200kb' }));

// Health check for Docker / Render / Kubernetes probes (no auth, no data).
app.get('/healthz', (req, res) => res.json({ ok: true, version: VERSION }));

// Auth context + CSRF defence (custom header required on state-changing calls).
app.use('/api', (req, res, next) => {
  req.session = sess.read(req);
  req.user = req.session ? repos.userById(req.session.userId) : null;
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('x-niyam') !== '1') return res.status(403).json({ error: 'missing CSRF header' });
  next();
});
const need = perm => (req, res, next) => {
  if (!req.user) return res.status(401).json({ error: 'Sign in first' });
  if (!can(req.user, perm)) return res.status(403).json({ error: `Your role (${ROLE_LABEL[req.user.role] || req.user.role}) cannot do this` });
  next();
};
const wrap = fn => async (req, res) => {
  try { res.json(await fn(req, res)); }
  catch (e) { res.status(e.status || 500).json({ error: e.status ? e.message : 'Internal error' }); if (!e.status) console.error(e); }
};
const fail = (status, message) => Object.assign(new Error(message), { status });
const publicUser = u => ({ id: u.id, email: u.email, name: u.name, role: u.role, roleLabel: ROLE_LABEL[u.role], perms: ROLES[u.role] });

// ---------- auth: password ----------
const loginLimit = rateLimit({ windowMs: 60_000, max: Number(process.env.LOGIN_RATE_LIMIT) || 10 });
const locks = lockout();
app.post('/api/login', wrap(async (req, res) => {
  if (!loginLimit(req.ip)) throw fail(429, 'Too many attempts, wait a minute');
  const email = String(req.body?.email || '').toLowerCase().trim().slice(0, 200);
  if (locks.locked(email)) throw fail(429, 'Account temporarily locked after repeated failures. Try again in 5 minutes or use a passkey.');
  const u = repos.userByEmail(email);
  if (!u || !checkPassword(String(req.body?.password || '').slice(0, 200), u.pass_hash)) { locks.fail(email); throw fail(401, 'Wrong email or password'); }
  locks.ok(email);
  sess.issue(req, res, u.id, 'password');
  bus.publish('auth.login', { userId: u.id, role: u.role, method: 'password' }, u.email);
  return { user: publicUser(u) };
}));
app.post('/api/logout', wrap(async (req, res) => { sess.clear(req, res); return { ok: true }; }));
app.get('/api/me', wrap(async req => ({ user: req.user ? { ...publicUser(req.user), session: { id: req.session.sid, method: req.session.method } } : null, demo: DEMO })));

// ---------- auth: passkeys (WebAuthn / FIDO2) ----------
const pkLimit = rateLimit({ windowMs: 60_000, max: 20 });
app.post('/api/passkeys/login/options', wrap(async (req, res) => { if (!pkLimit(req.ip)) throw fail(429, 'Slow down'); return passkeys.authenticationOptions(req, res); }));
app.post('/api/passkeys/login/verify', wrap(async (req, res) => {
  if (!pkLimit(req.ip)) throw fail(429, 'Slow down');
  const userId = await passkeys.verifyAuthentication(req, req.body || {});
  const u = repos.userById(userId);
  if (!u) throw fail(401, 'Account not found');
  sess.issue(req, res, u.id, 'passkey');
  bus.publish('auth.login', { userId: u.id, role: u.role, method: 'passkey' }, u.email);
  return { user: publicUser(u) };
}));
app.post('/api/passkeys/register/options', need('view'), wrap(async (req, res) => passkeys.registrationOptions(req, res, req.user)));
app.post('/api/passkeys/register/verify', need('view'), wrap(async req => {
  const r = await passkeys.verifyRegistration(req, req.user, req.body || {});
  bus.publish('auth.passkey_added', { userId: req.user.id, label: r.label }, req.user.email);
  return r;
}));

// ---------- account security ----------
app.get('/api/security', need('view'), wrap(async req => ({
  current: req.session.sid, method: req.session.method, sessions: sess.list(req.user.id), passkeys: passkeys.list(req.user.id),
  signing: { keyId: signer.keyId, algorithm: 'Ed25519' },
})));
app.delete('/api/security/sessions/:sid', need('view'), wrap(async req => {
  if (!sess.revoke(req.user.id, req.params.sid)) throw fail(404, 'Session not found');
  bus.publish('auth.session_revoked', { userId: req.user.id }, req.user.email);
  return { ok: true };
}));
app.post('/api/security/sessions/revoke-others', need('view'), wrap(async req => {
  const n = sess.revokeOthers(req.user.id, req.session.sid);
  if (n) bus.publish('auth.session_revoked', { userId: req.user.id, count: n }, req.user.email);
  return { revoked: n };
}));
app.delete('/api/security/passkeys/:id', need('view'), wrap(async req => {
  if (!passkeys.remove(req.user.id, req.params.id)) throw fail(404, 'Passkey not found');
  bus.publish('auth.passkey_removed', { userId: req.user.id }, req.user.email);
  return { ok: true };
}));

// ---------- meta ----------
app.get('/api/status', (req, res) => res.json({ ok: true, service: 'niyam', version: VERSION, ledger: ledger.count() }));
app.get('/api/meta', need('view'), wrap(async () => ({
  version: VERSION, ai: classifier.status(), providers: Object.keys(PRESETS), rulePack: svc.pack.version,
  rules: svc.pack.rules.map(r => ({ id: r.id, title: r.title, obligation: r.obligation, severity: r.severity, cite: r.cite, fix: r.fix, why: r.why, steps: r.steps })),
  obligations: svc.pack.obligations, sources: SOURCES, steps: STEP_LABEL, demo: DEMO, signing: { keyId: signer.keyId },
  enforcement: { label: 'DPDP Rules: remaining obligations in force (18 months after notification)', date: '2027-05-13' },
})));
app.get('/api/legal', need('view'), wrap(async () => Object.keys(CORPUS).map(cite)));

// ---------- projects & scans ----------
app.get('/api/projects', need('view'), wrap(async () => repos.projects().map(p => {
  const last = repos.latestScan(p.id);
  return { id: p.id, name: p.name, source_type: p.source_type, source: p.source_type === 'path' ? 'local folder' : p.source, managed: !!p.managed, score: last?.score ?? null, lastScan: last?.finished_at || null };
})));
app.post('/api/projects', need('project:create'), wrap(async req => {
  const p = await svc.addProject(req.body || {}, req.user);
  svc.scan(p.id, req.user.email).catch(e => console.error('scan failed', e.message));
  return { id: p.id };
}));
app.get('/api/projects/:id', need('view'), wrap(async req => svc.view(req.params.id)));
app.post('/api/projects/:id/scan', need('scan:run'), wrap(async req => svc.scan(req.params.id, req.user.email)));
app.post('/api/projects/:id/reset', need('demo:reset'), wrap(async req => svc.resetDemo(req.params.id, req.user.email)));
app.get('/api/projects/:id/findings/:fid/explain', need('view'), wrap(async req => svc.explain(req.params.id, req.params.fid)));
app.get('/api/projects/:id/findings/:fid/fix', need('fix:apply'), wrap(async req => svc.planFix(req.params.id, req.params.fid)));
app.post('/api/projects/:id/findings/:fid/fix', need('fix:apply'), wrap(async req => svc.applyFix(req.params.id, req.params.fid, req.user.email)));
app.post('/api/projects/:id/findings/:fp/status', need('finding:status'), wrap(async req => svc.setStatus(req.params.id, req.params.fp, req.body?.status, req.body?.note, req.user.email)));
app.get('/api/projects/:id/controls', need('view'), wrap(async req => svc.controls(req.params.id)));
app.get('/api/projects/:id/inventory.csv', need('view'), (req, res) => {
  try {
    const v = svc.view(req.params.id);
    const esc = s => `"${String(s ?? '').replace(/"/g, '""').replace(/^[=+\-@]/, "'$&")}"`;
    const rows = [['table', 'field', 'category', 'risk_tier', 'protected', 'child_data', 'file', 'line', 'classified_by'], ...(v.inventory || []).map(a => [a.container, a.name, a.category, a.tier, a.protected, a.child, a.file, a.line, a.by])];
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="niyam-inventory-${v.project.id}.csv"`);
    res.send(rows.map(r => r.map(esc).join(',')).join('\n'));
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

// ---------- knowledge graph & GraphRAG ----------
const askLimit = rateLimit({ windowMs: 60_000, max: 30 });
app.get('/api/projects/:id/graph', need('view'), wrap(async req => { const g = svc.graph(req.params.id); return { stats: g.stats(), ...g.toJSON() }; }));
app.get('/api/projects/:id/graph.cypher', need('view'), (req, res) => {
  try {
    const g = svc.graph(req.params.id);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="niyam-graph-${Number(req.params.id)}.cypher"`);
    res.send(g.toCypher());
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});
app.post('/api/projects/:id/ask', need('ask'), wrap(async req => {
  if (!askLimit(`ask:${req.user.id}`)) throw fail(429, 'Too many questions, wait a minute');
  return svc.ask(req.params.id, String(req.body?.question || ''));
}));

// ---------- incidents ----------
app.get('/api/projects/:id/incidents', need('view'), wrap(async req => svc.incidents(req.params.id)));
app.post('/api/projects/:id/incidents', need('incident:manage'), wrap(async req => svc.createIncident(req.params.id, req.body || {}, req.user.email)));
app.post('/api/incidents/:id/transition', need('incident:manage'), wrap(async req => svc.transitionIncident(req.params.id, req.body?.to, req.body?.note, req.user.email)));

// ---------- evidence ledger (hash chain + signed Merkle checkpoints) ----------
app.get('/api/ledger', need('view'), wrap(async req => ({ entries: ledger.list({ limit: 300, type: req.query.type }), count: ledger.count(), sth: ledger.latestSth(), keyId: signer.keyId })));
app.get('/api/ledger/verify', need('ledger:verify'), wrap(async () => ledger.verify()));
app.get('/api/ledger/proof/:seq', need('ledger:verify'), wrap(async req => { const p = ledger.proof(req.params.seq); if (!p) throw fail(404, 'No signed checkpoint covers this entry yet'); return p; }));
app.get('/api/ledger/key', (req, res) => { res.type('application/x-pem-file').send(signer.publicPem); });
app.get('/api/ledger/export', need('ledger:verify'), (req, res) => {
  res.setHeader('Content-Disposition', 'attachment; filename="niyam-evidence-bundle.json"');
  bus.publish('ledger.exported', { by: req.user.email }, req.user.email);
  res.json(ledger.export());
});
app.post('/api/ledger/tamper', need('ledger:tamper'), wrap(async req => { if (!DEMO) throw fail(403, 'Demo mode only'); return svc.tamper(req.user.email); }));
app.post('/api/ledger/restore', need('ledger:tamper'), wrap(async () => svc.restore()));

// ---------- live stream (Server-Sent Events) ----------
app.get('/api/stream', need('view'), (req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.write(': connected\n\n');
  const off = bus.subscribe('*', e => res.write(`data: ${JSON.stringify({ type: e.type, actor: e.actor, at: e.at, payload: e.payload })}\n\n`));
  const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
  req.on('close', () => { off(); clearInterval(ping); });
});

// ---------- static ----------
app.use('/vendor/three', express.static(join(ROOT, 'node_modules', 'three', 'build'), { maxAge: '7d' }));
app.use('/vendor/webauthn', express.static(join(ROOT, 'node_modules', '@simplewebauthn', 'browser', 'dist', 'bundle'), { maxAge: '7d' }));
app.use(express.static(join(ROOT, 'public'), { extensions: ['html'] }));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

const server = app.listen(PORT, () => {
  console.log(`Niyam ${VERSION} running on http://localhost:${PORT}`);
  console.log(`AI: ${classifier.label}. Evidence signing key ${signer.keyId}.`);
  console.log(`Demo users: dpo@niyam.local / dev@niyam.local / auditor@niyam.local, password ${process.env.DEMO_PASSWORD ? '(from DEMO_PASSWORD)' : DEMO_PASSWORD}`);
  const p = repos.projects()[0];
  if (p && !repos.latestScan(p.id)) svc.scan(p.id, 'system').catch(e => console.error('initial scan failed', e.message));
});
// Graceful shutdown for container orchestrators.
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { server.close(() => { try { db.close(); } catch {} process.exit(0); }); setTimeout(() => process.exit(0), 3000).unref(); });
