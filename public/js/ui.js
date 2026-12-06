// UI helpers. `html` escapes every interpolation unless wrapped in raw(),
// so data from scans (file names, code, notes) can never become markup.
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ESC[c]);
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = s => new Raw(String(s));
export function html(strings, ...vals) {
  let out = strings[0];
  vals.forEach((v, i) => {
    if (Array.isArray(v)) out += v.map(x => (x instanceof Raw ? x.s : esc(x))).join('');
    else out += v instanceof Raw ? v.s : (v === false || v == null ? '' : esc(v));
    out += strings[i + 1];
  });
  return raw(out);
}

// ---- icons (24px stroke) ----
const P = {
  overview: '<rect x="3" y="3" width="7" height="9" rx="2"/><rect x="14" y="3" width="7" height="5" rx="2"/><rect x="14" y="12" width="7" height="9" rx="2"/><rect x="3" y="16" width="7" height="5" rx="2"/>',
  findings: '<path d="M12 9v4"/><path d="M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
  map: '<circle cx="5" cy="6" r="2.5"/><circle cx="5" cy="18" r="2.5"/><circle cx="19" cy="12" r="2.5"/><path d="M7.5 6c5 0 6 6 9 6M7.5 18c5 0 6-6 9-6"/>',
  inventory: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M9 10v10"/>',
  breach: '<path d="M12 22c4.4 0 8-3.1 8-8 0-3.5-2-6.5-4-8-.4 2.3-1.6 3.7-3 4.5C13 7 11.5 4 9 2c0 3-1.8 5.4-3.3 7.2A8.6 8.6 0 0 0 4 14c0 4.9 3.6 8 8 8z"/>',
  ledger: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  ci: '<path d="m4 17 6-6-6-6"/><path d="M12 19h8"/>',
  scan: '<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 12h10"/>',
  wand: '<path d="m15 4-1 1M20 9l-1 1M14.5 9.5l-11 11M18 2v3M21 6h-3M17 13v3M15 15h3"/>',
  spark: '<path d="M12 3 13.9 8.1 19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15v4M17 17h4"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  download: '<path d="M12 3v12m0 0-4-4m4 4 4-4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/>',
  reset: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  shieldok: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
  shieldx: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m14.5 9.5-5 5M9.5 9.5l5 5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
  git: '<circle cx="6" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="9" r="2.5"/><path d="M6 8.5v7M18 11.5c0 3-3 4-9.5 5"/>',
  child: '<circle cx="12" cy="6" r="3"/><path d="M8 22v-6l-2-4h12l-2 4v6"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  graph: '<circle cx="12" cy="5" r="2.5"/><circle cx="5" cy="17" r="2.5"/><circle cx="19" cy="17" r="2.5"/><circle cx="12" cy="12" r="1.5"/><path d="M12 7.5v3M10.8 12.8 6.8 15.4M13.2 12.8l4 2.6M7.5 17h9"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m10.8 12.2 8.7-8.7M17 6l3 3M14.5 8.5l2 2"/>',
  finger: '<path d="M12 11v3a8 8 0 0 1-1.5 4.7"/><path d="M8.5 8.6A4 4 0 0 1 16 11v1.5"/><path d="M5.3 6.6A8 8 0 0 1 20 11v2"/><path d="M4 11v1a12 12 0 0 0 .7 4"/><path d="M8 12.5a12 12 0 0 1-1.4 6"/><path d="M15.7 16.5a16 16 0 0 1-1 3.5"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  code: '<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>',
  scale: '<path d="M12 3v18M7 21h10M5 7h14M5 7l-3 7a3 3 0 0 0 6 0zM19 7l-3 7a3 3 0 0 0 6 0z"/>',
  send: '<path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4z"/>',
  device: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  bot: '<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 8V4M9 13h.01M15 13h.01M9 17h6"/>',
  sign: '<path d="M3 17c3-3 5-9 7-9 1.5 0 0 6 1.5 6S15 9 16.5 9s.5 5 2 5 2-2 2.5-3"/><path d="M3 21h18"/>',
};
export const icon = name => raw(`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`);

// ---- API ----
export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, { method, headers: { 'content-type': 'application/json', 'x-niyam': '1' }, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('json') ? await res.json() : await res.text();
  if (!res.ok) throw Object.assign(new Error(data?.error || `HTTP ${res.status}`), { status: res.status });
  return data;
}

// ---- toasts ----
export function toast(msg, kind = '') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  document.getElementById('toasts').append(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; setTimeout(() => el.remove(), 300); }, 3800);
}

// ---- formatting ----
export const SEV_ORDER = ['critical', 'high', 'medium', 'low'];
export const sevChip = s => html`<span class="chip sev-${s}"><span class="dot"></span>${s}</span>`;
export const scoreColor = s => s == null ? 'var(--dim)' : s < 40 ? 'var(--crit)' : s < 70 ? 'var(--high)' : s < 90 ? 'var(--med)' : 'var(--ok)';
export const ago = iso => {
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now'; if (s < 3600) return `${Math.round(s / 60)} min ago`; if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};
export const timeOf = iso => new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
export const fmtDur = ms => {
  const neg = ms < 0; ms = Math.abs(ms);
  const h = Math.floor(ms / 3600000), m = Math.floor(ms % 3600000 / 60000), s = Math.floor(ms % 60000 / 1000);
  return `${neg ? '-' : ''}${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};
export const CAT_LABEL = {
  national_id: 'Aadhaar / national ID', govt_id: 'Government ID', tax_id: 'PAN / tax ID', financial: 'Financial', health: 'Health',
  biometric: 'Biometric', credential: 'Credential', phone: 'Phone', email: 'Email', dob: 'Date of birth', address: 'Address',
  location: 'Location', caste_religion: 'Caste / religion', name: 'Name', gender: 'Gender', online_id: 'Online ID', 'request body': 'Request body',
};

export async function copyText(text, label = 'Copied') {
  try { await navigator.clipboard.writeText(text); toast(label, 'ok'); }
  catch { toast('Copy failed: select the text and copy it manually', 'err'); }
}

// ---- passkeys (WebAuthn). The SimpleWebAuthn browser bundle is loaded on demand. ----
let wa = null;
function loadWebAuthn() {
  if (window.SimpleWebAuthnBrowser) return Promise.resolve(window.SimpleWebAuthnBrowser);
  return wa ||= new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = '/vendor/webauthn/index.umd.min.js';
    s.onload = () => ok(window.SimpleWebAuthnBrowser);
    s.onerror = () => { wa = null; no(new Error('Could not load passkey support')); };
    document.head.append(s);
  });
}
export const passkeySupported = () => !!window.PublicKeyCredential;
const pkError = e => (e?.name === 'NotAllowedError' ? new Error('Passkey request was cancelled or timed out') : e);
export async function passkeySignIn() {
  const lib = await loadWebAuthn();
  const optionsJSON = await api('/api/passkeys/login/options', { method: 'POST' });
  let response;
  try { response = await lib.startAuthentication({ optionsJSON }); } catch (e) { throw pkError(e); }
  return api('/api/passkeys/login/verify', { method: 'POST', body: { response } });
}
export async function passkeyRegister(label) {
  const lib = await loadWebAuthn();
  const optionsJSON = await api('/api/passkeys/register/options', { method: 'POST' });
  let response;
  try { response = await lib.startRegistration({ optionsJSON }); } catch (e) { throw pkError(e); }
  return api('/api/passkeys/register/verify', { method: 'POST', body: { response, label } });
}

// Subtle 3D tilt for cards that opt in with data-tilt.
export function enableTilt(root) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || matchMedia('(pointer: coarse)').matches) return;
  root.querySelectorAll('[data-tilt]').forEach(el => {
    el.addEventListener('pointermove', e => {
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
      el.style.transform = `perspective(700px) rotateX(${(-y * 5).toFixed(2)}deg) rotateY(${(x * 6).toFixed(2)}deg) translateZ(0)`;
    });
    el.addEventListener('pointerleave', () => { el.style.transform = ''; });
  });
}
