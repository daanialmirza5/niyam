// Account security: passkeys, active sessions, and Niyam's own security posture.
import { html, icon, api, toast, ago, passkeyRegister, passkeySupported } from '../ui.js';
import { state } from '../app.js';

const POSTURE = [
  ['Passkeys (WebAuthn / FIDO2)', 'Phishing-resistant sign-in bound to this site; the server stores only a public key.'],
  ['Server-side sessions', '256-bit random tokens, stored only as an HMAC; revocable; 2 h idle and 8 h absolute timeout.'],
  ['scrypt password hashing', 'Memory-hard hashing, constant-time comparison, per-IP rate limit and per-account lockout.'],
  ['Least-privilege roles', 'DPO, Engineer and Auditor permissions are enforced on every API call.'],
  ['Signed evidence', 'Ed25519-signed Merkle tree heads over a SHA-256 hash chain (RFC 9162 style).'],
  ['Strict browser policy', 'CSP with no inline or third-party scripts, CSRF header, SameSite=Strict, HSTS, no-store API.'],
  ['Data minimisation', 'Values are masked or salted-hashed; only field names ever reach an AI model.'],
  ['Grounded AI', 'GraphRAG answers cite only verified sections; repository text is passed as data, not instructions.'],
];

export async function render(el) {
  const load = () => api('/api/security');
  let s = await load();
  const draw = () => {
    el.innerHTML = String(html`
    <div class="stack" style="gap:20px">
      <section class="two">
        <div class="card pad stack">
          <div class="row"><h3>Passkeys</h3><div class="spacer"></div>${passkeySupported() ? html`<button class="btn primary sm" id="add">${icon('finger')}Add a passkey</button>` : html`<span class="chip">not supported in this browser</span>`}</div>
          <p class="muted" style="margin:0;font-size:13px">Sign in with Windows Hello, Touch ID, Android or a security key instead of a password. Passkeys cannot be phished or reused on another site.</p>
          <div class="sec-list">${s.passkeys.length ? s.passkeys.map(p => html`
            <div class="sec-item"><span class="ic">${icon('finger')}</span><div><b>${p.label}</b><small>${p.synced ? 'Synced passkey' : 'Device-bound passkey'} · added ${ago(p.created)}${p.lastUsed ? ` · last used ${ago(p.lastUsed)}` : ''}</small></div>
              <button class="btn ghost sm" data-pk="${p.id}" aria-label="Remove passkey">${icon('x')}</button></div>`)
            : html`<div class="empty" style="padding:18px">No passkeys yet.</div>`}</div>
        </div>
        <div class="card pad stack">
          <div class="row"><h3>Active sessions</h3><div class="spacer"></div>${s.sessions.length > 1 ? html`<button class="btn sm" id="others">Sign out other sessions</button>` : ''}</div>
          <div class="sec-list">${s.sessions.map(x => html`
            <div class="sec-item"><span class="ic">${icon(x.method === 'passkey' ? 'finger' : 'device')}</span>
              <div><b>${x.device}${x.id === s.current ? html` <span class="chip st-ok" style="height:20px">this device</span>` : ''}</b><small>${x.method === 'passkey' ? 'Passkey' : 'Password'} · signed in ${ago(x.created)} · active ${ago(x.lastSeen)}</small></div>
              ${x.id === s.current ? '' : html`<button class="btn ghost sm" data-sid="${x.id}">Revoke</button>`}</div>`)}</div>
        </div>
      </section>
      <div class="card pad stack">
        <div class="row"><h3>How Niyam protects itself</h3><div class="spacer"></div><span class="chip">${icon('sign')}ledger key ${s.signing.keyId}</span></div>
        <div class="posture">${POSTURE.map(([t, d]) => html`<div>${icon('check')}<span><b>${t}</b><small>${d}</small></span></div>`)}</div>
      </div>
    </div>`);
    el.querySelector('#add')?.addEventListener('click', async e => {
      const btn = e.currentTarget; btn.disabled = true;
      try {
        const r = await passkeyRegister(`${state.me.name.split(' ')[0]}'s ${navigator.userAgentData?.platform || (/Windows/.test(navigator.userAgent) ? 'Windows' : /Mac/.test(navigator.userAgent) ? 'Mac' : 'device')}`);
        toast(`Passkey "${r.label}" added. You can now sign in without a password.`, 'ok');
        s = await load(); draw();
      } catch (err) { toast(err.message, 'err'); btn.disabled = false; }
    });
    el.querySelectorAll('[data-pk]').forEach(b => b.addEventListener('click', async () => {
      try { await api(`/api/security/passkeys/${encodeURIComponent(b.dataset.pk)}`, { method: 'DELETE' }); toast('Passkey removed', 'ok'); s = await load(); draw(); } catch (e) { toast(e.message, 'err'); }
    }));
    el.querySelectorAll('[data-sid]').forEach(b => b.addEventListener('click', async () => {
      try { await api(`/api/security/sessions/${b.dataset.sid}`, { method: 'DELETE' }); toast('Session revoked', 'ok'); s = await load(); draw(); } catch (e) { toast(e.message, 'err'); }
    }));
    el.querySelector('#others')?.addEventListener('click', async () => {
      try { const r = await api('/api/security/sessions/revoke-others', { method: 'POST' }); toast(`${r.revoked} session(s) signed out`, 'ok'); s = await load(); draw(); } catch (e) { toast(e.message, 'err'); }
    });
  };
  draw();
}
