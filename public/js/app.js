import { html, raw, icon, api, toast, esc } from './ui.js';
import { mountShield } from './shield.js';

const app = document.getElementById('app');
export const state = { me: null, meta: null, projects: [], projectId: null, view: null, feed: [], shield: null };

const NAV = [
  ['overview', 'Overview', 'overview'],
  ['findings', 'Findings', 'findings'],
  ['map', 'Data map', 'map'],
  ['inventory', 'Inventory', 'inventory'],
  ['breach', 'Breach mode', 'breach'],
  ['evidence', 'Evidence ledger', 'ledger'],
  ['ci', 'CI gate', 'ci'],
];
const VIEWS = {
  overview: () => import('./views/overview.js'), findings: () => import('./views/findings.js'), map: () => import('./views/map.js'),
  inventory: () => import('./views/inventory.js'), breach: () => import('./views/breach.js'), evidence: () => import('./views/evidence.js'), ci: () => import('./views/ci.js'),
};

export const can = p => state.me?.perms?.includes(p);
export const route = () => (location.hash.replace(/^#\/?/, '').split('/')[0] || 'overview');
export const go = r => { location.hash = `#/${r}`; };

// ---------------- boot ----------------
async function boot() {
  const { user } = await api('/api/me').catch(() => ({ user: null }));
  state.me = user;
  if (!user) return renderLogin();
  [state.meta, state.projects] = await Promise.all([api('/api/meta'), api('/api/projects')]);
  const saved = Number(localStorage.getItem('niyam.project'));
  state.projectId = state.projects.find(p => p.id === saved)?.id || state.projects[0]?.id;
  await loadView();
  renderShell();
  connectStream();
  addEventListener('hashchange', renderRoute);
}

export async function loadView() {
  if (!state.projectId) { state.view = null; return; }
  state.view = await api(`/api/projects/${state.projectId}`);
}

// ---------------- login ----------------
function daysToEnforcement() { return Math.max(0, Math.ceil((new Date('2027-05-13T00:00:00+05:30') - Date.now()) / 86400000)); }

function renderLogin() {
  app.innerHTML = String(html`
  <div class="login">
    <section class="login-left">
      <div class="brand"><img src="/favicon.svg" alt="">Niyam</div>
      <div class="countdown"><span class="pill">${daysToEnforcement()} days</span>until DPDP obligations are enforceable <b>(May 2027)</b></div>
      <h1>Compliance that lives <span class="grad-text">in your code</span>.</h1>
      <p class="lede">Niyam finds every piece of personal data in your repositories and databases, checks it against India's DPDP Act, fixes what it can, and keeps tamper-proof evidence for the day the Board asks.</p>
      <div class="stack">
        <div class="eyebrow">Try the demo as</div>
        <div class="roles">
          <button class="role" data-email="dpo@niyam.local"><b>Data Protection Officer</b><span>Full access, breach mode</span></button>
          <button class="role" data-email="dev@niyam.local"><b>Engineer</b><span>Scan and apply fixes</span></button>
          <button class="role" data-email="auditor@niyam.local"><b>Auditor</b><span>Read-only, verify evidence</span></button>
        </div>
        <form id="login" autocomplete="on">
          <div class="row">
            <input class="field" name="email" type="email" placeholder="Email" required autocomplete="username">
            <input class="field" name="password" type="password" placeholder="Password" required autocomplete="current-password">
            <button class="btn primary" type="submit">Sign in</button>
          </div>
          <div class="muted" style="font-size:12.5px">Demo password: <span class="mono">Niyam@2026</span></div>
        </form>
      </div>
    </section>
    <section class="login-right" id="hero3d">
      <div class="float-stat fs1"><b>₹250 crore</b>max penalty per breach</div>
      <div class="float-stat fs2"><b>72 hours</b>to file the breach report</div>
    </section>
  </div>`);
  const form = app.querySelector('#login');
  const signIn = async (email, password) => {
    try { await api('/api/login', { method: 'POST', body: { email, password } }); state.shield?.destroy(); location.hash = '#/overview'; boot(); }
    catch (e) { toast(e.message, 'err'); }
  };
  form.addEventListener('submit', e => { e.preventDefault(); const f = new FormData(form); signIn(f.get('email'), f.get('password')); });
  app.querySelectorAll('.role').forEach(b => b.addEventListener('click', () => signIn(b.dataset.email, form.password.value || 'Niyam@2026')));
  mountShield(app.querySelector('#hero3d'), { score: 20 }).then(s => {
    state.shield = s;
    let hi = false;
    const cycle = () => { if (!document.body.contains(app.querySelector('#hero3d'))) return; hi = !hi; s.setScore(hi ? 100 : 20); setTimeout(cycle, hi ? 5200 : 4200); };
    setTimeout(cycle, 1600);
  });
}

// ---------------- shell ----------------
function renderShell() {
  const u = state.me;
  const open = state.view?.findings?.filter(f => f.status === 'open').length || 0;
  app.innerHTML = String(html`
  <div class="shell">
    <aside class="side">
      <div class="brand"><img src="/favicon.svg" alt="">Niyam</div>
      <nav class="nav">${NAV.map(([r, label, ic]) => html`<a href="#/${r}" data-r="${r}">${icon(ic)}${label}${r === 'findings' && open ? html`<span class="count">${open}</span>` : ''}</a>`)}</nav>
      <div class="side-foot">
        <div class="chip ${state.meta.ai.provider === 'offline' ? '' : 'st-ok'}" title="${state.meta.ai.label}">${icon('spark')}AI: ${state.meta.ai.provider === 'offline' ? 'offline rules' : state.meta.ai.provider}</div>
        <div class="user"><div class="avatar">${u.name.split(' ').map(x => x[0]).join('')}</div><div class="who">${u.name}<br><span>${u.role === 'dpo' ? 'Data Protection Officer' : u.role}</span></div>
          <button class="btn ghost sm" id="logout" title="Sign out" aria-label="Sign out" style="margin-left:auto">${icon('logout')}</button></div>
      </div>
    </aside>
    <main class="main">
      <div class="topbar">
        <h2 id="title"></h2>
        <div class="spacer"></div>
        <div class="proj">
          <select id="proj" aria-label="Project">${state.projects.map(p => html`<option value="${p.id}" ${p.id === state.projectId ? raw('selected') : ''}>${p.name}</option>`)}</select>
          ${can('project:create') ? html`<button class="btn sm" id="addProj">${icon('plus')}Add repo</button>` : ''}
        </div>
      </div>
      <nav class="mobile-nav">${NAV.map(([r, label]) => html`<a href="#/${r}" data-r="${r}">${label}</a>`)}</nav>
      <div id="view"></div>
    </main>
  </div>`);
  app.querySelector('#logout').addEventListener('click', async () => { await api('/api/logout', { method: 'POST' }); location.hash = ''; location.reload(); });
  app.querySelector('#proj').addEventListener('change', async e => { state.projectId = Number(e.target.value); localStorage.setItem('niyam.project', state.projectId); await loadView(); renderRoute(); });
  app.querySelector('#addProj')?.addEventListener('click', addRepoDialog);
  renderRoute();
}

export function refreshNavCount() {
  const open = state.view?.findings?.filter(f => f.status === 'open').length || 0;
  const a = app.querySelector('.nav a[data-r="findings"]');
  if (!a) return;
  a.querySelector('.count')?.remove();
  if (open) a.insertAdjacentHTML('beforeend', `<span class="count">${open}</span>`);
}

let current = null;
export async function renderRoute() {
  const r = VIEWS[route()] ? route() : 'overview';
  app.querySelectorAll('[data-r]').forEach(a => a.classList.toggle('active', a.dataset.r === r));
  const title = NAV.find(n => n[0] === r)[1];
  app.querySelector('#title').textContent = title;
  document.title = `${title} · Niyam`;
  const el = app.querySelector('#view');
  current?.destroy?.();
  const mod = await VIEWS[r]();
  current = (await mod.render(el)) || null;
  refreshNavCount();
}

// ---------------- add repo ----------------
function addRepoDialog() {
  const back = document.createElement('div');
  back.className = 'drawer-back';
  back.innerHTML = String(html`
    <div class="card pad" style="max-width:520px;margin:12vh auto 0;display:grid;gap:14px" role="dialog" aria-label="Add repository">
      <h3>Scan a repository</h3>
      <p class="muted" style="margin:0">Paste a public GitHub, GitLab or Bitbucket URL. Niyam clones it into an isolated workspace and scans it. Nothing leaves this server.</p>
      <label class="lbl">Repository URL<input class="field" id="url" placeholder="https://github.com/org/repo" autocomplete="off"></label>
      ${can('finding:status') ? html`<label class="lbl">Or a local folder on this server (DPO only, read-only)<input class="field" id="path" placeholder="C:\\code\\my-app"></label>` : ''}
      <div class="row"><div class="spacer"></div><button class="btn" id="cancel">Cancel</button><button class="btn primary" id="go">${icon('scan')}Clone and scan</button></div>
    </div>`);
  document.body.append(back);
  const close = () => back.remove();
  back.addEventListener('click', e => { if (e.target === back) close(); });
  back.querySelector('#cancel').addEventListener('click', close);
  back.querySelector('#go').addEventListener('click', async e => {
    const url = back.querySelector('#url').value.trim(), path = back.querySelector('#path')?.value.trim();
    e.target.disabled = true; e.target.textContent = 'Cloning…';
    try {
      const { id } = await api('/api/projects', { method: 'POST', body: url ? { type: 'git', source: url } : { type: 'path', source: path } });
      state.projects = await api('/api/projects');
      state.projectId = id; localStorage.setItem('niyam.project', id);
      close(); toast('Repository added. Scanning…', 'ok');
      await loadView(); renderShell();
    } catch (err) { toast(err.message, 'err'); e.target.disabled = false; e.target.textContent = 'Clone and scan'; }
  });
}

// ---------------- live stream ----------------
const DESCRIBE = {
  'scan.progress': p => p.message,
  'scan.completed': p => `Scan finished: readiness ${p.score}%, ${p.findings} findings`,
  'fix.applied': p => `Fix applied: ${p.title}`,
  'finding.accepted': () => 'Risk accepted with justification',
  'finding.resolved': () => 'Finding resolved with evidence',
  'finding.open': () => 'Finding reopened',
  'incident.detected': p => `Breach opened: ${p.title}`,
  'project.created': p => `Project added: ${p.name}`,
  'project.reset': () => 'Demo project reset',
  'auth.login': () => 'Signed in',
};
export const describe = e => (DESCRIBE[e.type] || (() => e.type.replace('.', ' · ').replace(/_/g, ' ')))(e.payload || {});

function connectStream() {
  const es = new EventSource('/api/stream');
  es.onmessage = async m => {
    const e = JSON.parse(m.data);
    if (e.payload?.projectId && e.payload.projectId !== state.projectId) return;
    state.feed.unshift(e); state.feed = state.feed.slice(0, 60);
    document.dispatchEvent(new CustomEvent('niyam:event', { detail: e }));
    if (e.type === 'scan.completed' && route() !== 'findings') {
      const before = state.view?.score?.overall;
      await loadView();
      state.projects = await api('/api/projects');
      document.dispatchEvent(new CustomEvent('niyam:view', { detail: { before } }));
      refreshNavCount();
    }
  };
}

boot().catch(e => { app.innerHTML = `<div class="empty">Could not start: ${esc(e.message)}</div>`; });
