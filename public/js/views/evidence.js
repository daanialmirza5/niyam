import { html, icon, api, toast, ago } from '../ui.js';
import { can, describe } from '../app.js';

export async function render(el) {
  let verify = null, data = null;
  const load = async () => {
    [data, verify] = await Promise.all([api('/api/ledger'), can('ledger:verify') ? api('/api/ledger/verify') : null]);
    draw();
  };
  const draw = () => {
    const bad = verify && !verify.ok;
    el.innerHTML = String(html`
    <div class="stack">
      ${verify ? html`<div class="card verify ${bad ? 'bad' : 'ok'}">
        <div class="big">${icon(bad ? 'shieldx' : 'shieldok')}</div>
        <div style="flex:1">
          <h3 style="font-size:17px">${bad ? `Chain broken at entry #${verify.brokenAt}` : 'Evidence chain intact'}</h3>
          <div class="muted">${bad ? `${verify.reason}. Every entry after #${verify.brokenAt} can no longer be trusted.` : `${verify.checked} entries verified with SHA-256. Head ${verify.head?.slice(0, 16)}…`}</div>
        </div>
        <div class="row wrap">
          <button class="btn" id="re">${icon('shieldok')}Verify again</button>
          <a class="btn" href="/api/ledger/export">${icon('download')}Export proof</a>
          ${can('ledger:tamper') ? (bad ? html`<button class="btn" id="restore">${icon('reset')}Undo tampering</button>` : html`<button class="btn danger" id="tamper" title="Demo: silently edit one stored entry">Simulate tampering</button>`) : ''}
        </div>
      </div>` : ''}
      <div class="card pad">
        <div class="row" style="margin-bottom:6px"><h3>Ledger</h3><div class="spacer"></div><span class="muted" style="font-size:12.5px">${data.count} entries · append-only · each entry hashes the previous one</span></div>
        <div class="chain">${data.entries.map(e => html`
          <div class="link ${bad && e.seq >= verify.brokenAt ? 'broken' : ''}">
            <div class="seq">#${e.seq}</div>
            <div><div>${describe({ type: e.type, payload: e.payload })}</div>
              <div class="muted" style="font-size:12.5px">${e.type} · ${e.actor} · ${ago(e.ts)}</div>
              <div class="h">hash ${e.hash.slice(0, 24)}… ← prev ${e.prev_hash.slice(0, 12)}…</div></div>
            <div class="dim mono" style="font-size:11.5px">${new Date(e.ts).toLocaleString('en-IN', { hour12: false })}</div>
          </div>`)}</div>
      </div>
    </div>`);
    el.querySelector('#re')?.addEventListener('click', load);
    el.querySelector('#tamper')?.addEventListener('click', async () => {
      const r = await api('/api/ledger/tamper', { method: 'POST' });
      toast(`Someone edited entry #${r.seq} directly in the database (${r.change})`, 'err');
      await load();
    });
    el.querySelector('#restore')?.addEventListener('click', async () => { await api('/api/ledger/restore', { method: 'POST' }); toast('Original entry restored', 'ok'); await load(); });
  };
  await load().catch(e => { el.innerHTML = `<div class="card pad empty">${e.message}</div>`; });
}
