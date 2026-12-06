// Evidence ledger: hash chain + Ed25519-signed Merkle tree heads + inclusion proofs.
import { html, icon, api, toast, ago, esc } from '../ui.js';
import { can, describe } from '../app.js';

export async function render(el) {
  let verify = null, data = null, proof = null;
  const focusSeq = Number(sessionStorage.getItem('niyam.seq')) || null;
  sessionStorage.removeItem('niyam.seq');
  const load = async () => {
    [data, verify] = await Promise.all([api('/api/ledger'), can('ledger:verify') ? api('/api/ledger/verify') : null]);
    draw();
  };
  const draw = () => {
    const bad = verify && !verify.ok;
    const s = verify?.signed || {};
    const brokenAt = verify?.brokenAt || s.firstBadCheckpoint;
    el.innerHTML = String(html`
    <div class="stack">
      ${verify ? html`<div class="card verify ${bad ? 'bad' : 'ok'}">
        <div class="big">${icon(bad ? 'shieldx' : 'shieldok')}</div>
        <div style="flex:1">
          <h3 style="font-size:17px">${bad ? `Tampering detected at entry #${brokenAt}` : 'Evidence intact and signed'}</h3>
          <div class="muted">${bad
            ? `${verify.reason || 'Content no longer matches the signed Merkle root'}. The Ed25519-signed tree head ${s.rootMatches ? 'still matches' : 'no longer matches'}; every entry from #${brokenAt} on is untrusted.`
            : `${verify.checked} entries · SHA-256 hash chain · Merkle root signed with Ed25519 (${s.keyId || 'key'}) · tree size ${s.size ?? '–'}`}</div>
        </div>
        <div class="row wrap">
          <button class="btn" id="re">${icon('shieldok')}Verify again</button>
          <a class="btn" href="/api/ledger/export" download>${icon('download')}Export signed bundle</a>
          ${can('ledger:tamper') ? (bad ? html`<button class="btn" id="restore">${icon('reset')}Undo tampering</button>` : html`<button class="btn danger" id="tamper" title="Demo: silently edit one stored entry">Simulate tampering</button>`) : ''}
        </div>
      </div>` : ''}
      ${proof ? html`<div class="card pad stack">
        <div class="row"><h3>Inclusion proof for entry #${proof.seq}</h3><div class="spacer"></div><span class="chip ${proof.verified ? 'st-ok' : 'sev-critical'}">${proof.verified ? 'proof verifies' : 'proof fails'}</span><button class="btn ghost sm" id="cp" aria-label="Close">${icon('x')}</button></div>
        <div class="muted" style="font-size:13px">This entry's hash plus ${proof.path.length} sibling hashes recompute the Merkle root that the Ed25519 key signed at tree size ${proof.sth.size}. Anyone can check this without the database (RFC 9162 §2.1.3).</div>
        <div class="hash">leaf ${proof.entryHash}</div>
        ${proof.path.map((p, i) => html`<div class="hash">#${i + 1} ${p}</div>`)}
        <div class="hash" style="color:var(--text)">signed root ${proof.sth.root}</div>
      </div>` : ''}
      <div class="card pad">
        <div class="row" style="margin-bottom:6px"><h3>Ledger</h3><div class="spacer"></div><span class="muted" style="font-size:12.5px">${data.count} entries · append-only · ${can('ledger:verify') ? 'click an entry for its Merkle proof' : 'each entry hashes the previous one'}</span></div>
        <div class="chain">${data.entries.map(e => html`
          <div class="link ${bad && e.seq >= brokenAt ? 'broken' : ''}" data-seq="${e.seq}" style="${can('ledger:verify') ? 'cursor:pointer' : ''}${e.seq === focusSeq ? ';background:color-mix(in srgb, var(--a1) 10%, transparent)' : ''}">
            <div class="seq">#${e.seq}</div>
            <div><div>${describe({ type: e.type, payload: e.payload })}</div>
              <div class="muted" style="font-size:12.5px">${e.type} · ${e.actor} · ${ago(e.ts)}</div>
              <div class="h">hash ${e.hash.slice(0, 24)}… ← prev ${e.prev_hash.slice(0, 12)}…</div></div>
            <div class="dim mono" style="font-size:11.5px">${new Date(e.ts).toLocaleString('en-IN', { hour12: false })}</div>
          </div>`)}</div>
      </div>
    </div>`);
    el.querySelector('#re')?.addEventListener('click', () => { proof = null; load(); });
    el.querySelector('#cp')?.addEventListener('click', () => { proof = null; draw(); });
    el.querySelector('#tamper')?.addEventListener('click', async () => {
      try { const r = await api('/api/ledger/tamper', { method: 'POST' }); toast(`Someone edited entry #${r.seq} directly in the database (${r.change})`, 'err'); proof = null; await load(); }
      catch (e) { toast(e.message, 'err'); }
    });
    el.querySelector('#restore')?.addEventListener('click', async () => { await api('/api/ledger/restore', { method: 'POST' }); toast('Original entry restored', 'ok'); proof = null; await load(); });
    if (can('ledger:verify')) el.querySelectorAll('.link[data-seq]').forEach(r => r.addEventListener('click', async () => {
      try { proof = await api(`/api/ledger/proof/${r.dataset.seq}`); draw(); el.scrollIntoView({ block: 'start' }); }
      catch (e) { toast(e.message, 'err'); }
    }));
    if (focusSeq) el.querySelector(`.link[data-seq="${focusSeq}"]`)?.scrollIntoView({ block: 'center' });
  };
  await load().catch(e => { el.innerHTML = `<div class="card pad empty">${esc(e.message)}</div>`; });
  if (focusSeq && can('ledger:verify')) { try { proof = await api(`/api/ledger/proof/${focusSeq}`); draw(); } catch {} }
}
