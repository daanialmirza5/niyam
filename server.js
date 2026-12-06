// Niyam server: REST API + live event stream + dashboard.
import 'dotenv/config';
import express from 'express';
import { randomBytes } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, Repos } from './src/core/db.js';
import { Ledger } from './src/core/ledger.js';
import { EventBus } from './src/core/events.js';
import { NiyamService } from './src/core/service.js';
import { makeClassifier, PRESETS } from './src/ai/provider.js';
import { hashPassword, checkPassword, sessions, can, rateLimit, ROLES } from './src/core/auth.js';
import { CORPUS, cite, SOURCES } from './src/legal/corpus.js';
import { STEP_LABEL } from './src/breach/incident.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3200);
const DATA = process.env.DATA_DIR || join(ROOT, 'data');
const PROD = process.env.NODE_ENV === 'production';
const DEMO = process.env.DEMO_MODE !== 'false';

const db = openDb(process.env.DB_FILE || join(DATA, 'niyam.db'));
const repos = new Repos(db);
const ledger = new Ledger(db);
const bus = new EventBus();
const classifier = makeClassifier();
const svc = new NiyamService({ repos, ledger, bus, classifier, dataDir: DATA, sampleDir: join(ROOT, 'samples', 'tinytutor') });
const sess = sessions(process.env.SESSION_SECRET || (PROD ? (() => { throw new Error('SESSION_SECRET is required in production'); })() : randomBytes(32).toString('hex')));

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

// Security headers (strict CSP: no inline scripts).
app.use((req, res, next) => {
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  if (PROD) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});
app.use(express.json({ limit: '200kb' }));

// Auth context + CSRF defence (custom header required on state-changing calls).
app.use('/api', (req, res, next) => {
  const uid = sess.read(req);
  req.user = uid ? repos.userById(uid) : null;
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('x-niyam') !== '1') return res.status(403).json({ error: 'missing CSRF header' });
  next();
});
const need = perm => (req, res, next) => {
  if (!req.user) return res.status(401).json({ error: 'Sign in first' });
  if (!can(req.user, perm)) return res.status(403).json({ error: `Your role (${req.user.role}) cannot do this` });
  next();
};
const wrap = fn => async (req, res) => {
  try { res.json(await fn(req, res)); }
  catch (e) { res.status(e.status || 500).json({ error: e.status ? e.message : 'Internal error' }); if (!e.status) console.error(e); }
};

// ---------- auth ----------
const loginLimit = rateLimit({ windowMs: 60_000, max: 10 });
app.post('/api/login', wrap(async (req, res) => {
  if (!loginLimit(req.ip)) throw Object.assign(new Error('Too many attempts, wait a minute'), { status: 429 });
  const u = repos.userByEmail(String(req.body?.email || '').toLowerCase().trim());
  if (!u || !checkPassword(String(req.body?.password || ''), u.pass_hash)) throw Object.assign(new Error('Wrong email or password'), { status: 401 });
  sess.issue(res, u.id);
  bus.publish('auth.login', { userId: u.id, role: u.role }, u.email);
  return { user: { id: u.id, email: u.email, name: u.name, role: u.role, perms: ROLES[u.role] } };
}));
app.post('/api/logout', wrap(async (req, res) => { sess.clear(res); return { ok: true }; }));
app.get('/api/me', wrap(async req => ({ user: req.user ? { ...req.user, perms: ROLES[req.user.role] } : null, demo: DEMO })));

// ---------- meta ----------
app.get('/api/status', (req, res) => res.json({ ok: true, service: 'niyam', ledger: ledger.count() }));
app.get('/api/meta', need('view'), wrap(async () => ({
  ai: classifier.status(), providers: Object.keys(PRESETS), rulePack: svc.pack.version,
  rules: svc.pack.rules.map(r => ({ id: r.id, title: r.title, obligation: r.obligation, severity: r.severity, cite: r.cite, fix: r.fix, why: r.why, steps: r.steps })),
  obligations: svc.pack.obligations, sources: SOURCES, steps: STEP_LABEL, demo: DEMO,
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

// ---------- incidents ----------
app.get('/api/projects/:id/incidents', need('view'), wrap(async req => svc.incidents(req.params.id)));
app.post('/api/projects/:id/incidents', need('incident:manage'), wrap(async req => svc.createIncident(req.params.id, req.body || {}, req.user.email)));
app.post('/api/incidents/:id/transition', need('incident:manage'), wrap(async req => svc.transitionIncident(req.params.id, req.body?.to, req.body?.note, req.user.email)));

// ---------- ledger ----------
app.get('/api/ledger', need('view'), wrap(async req => ({ entries: ledger.list({ limit: 300, type: req.query.type }), count: ledger.count() })));
app.get('/api/ledger/verify', need('ledger:verify'), wrap(async req => {
  const r = ledger.verify();
  return r;
}));
app.get('/api/ledger/export', need('ledger:verify'), (req, res) => {
  res.setHeader('Content-Disposition', 'attachment; filename="niyam-evidence-ledger.json"');
  res.json(ledger.export());
});
app.post('/api/ledger/tamper', need('ledger:tamper'), wrap(async req => { if (!DEMO) throw Object.assign(new Error('Demo mode only'), { status: 403 }); return svc.tamper(req.user.email); }));
app.post('/api/ledger/restore', need('ledger:tamper'), wrap(async () => svc.restore()));

// ---------- live stream (Server-Sent Events) ----------
app.get('/api/stream', need('view'), (req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.write(': connected\n\n');
  const off = bus.subscribe('*', e => res.write(`data: ${JSON.stringify({ type: e.type, actor: e.actor, at: e.at, payload: e.payload })}\n\n`));
  const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
  req.on('close', () => { off(); clearInterval(ping); });
});

// ---------- static ----------
app.use('/vendor/three', express.static(join(ROOT, 'node_modules', 'three', 'build'), { maxAge: '7d' }));
app.use(express.static(join(ROOT, 'public'), { extensions: ['html'] }));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

app.listen(PORT, () => {
  console.log(`Niyam running on http://localhost:${PORT}`);
  console.log(`AI: ${classifier.label}. Demo users: dpo@niyam.local / dev@niyam.local / auditor@niyam.local, password ${process.env.DEMO_PASSWORD ? '(from DEMO_PASSWORD)' : DEMO_PASSWORD}`);
  const p = repos.projects()[0];
  if (p && !repos.latestScan(p.id)) svc.scan(p.id, 'system').catch(e => console.error('initial scan failed', e.message));
});
