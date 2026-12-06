// Control test matrix: every rule in the pack is a control, tested on each scan.
import { html, icon, api, sevChip, ago } from '../ui.js';
import { state, go } from '../app.js';

const LABEL = { pass: 'Pass', fail: 'Failing', resolved: 'Resolved', accepted: 'Accepted', 'n/a': 'N/A' };
const CLS = { pass: 'st-pass', fail: 'st-fail', resolved: 'st-res', accepted: 'st-acc', 'n/a': 'st-na' };

export async function render(el) {
  el.innerHTML = String(html`<div class="card pad empty"><div class="spinner" style="margin:0 auto 12px"></div>Loading controls…</div>`);
  const c = await api(`/api/projects/${state.projectId}/controls`);
  if (!c.scanned) { el.innerHTML = String(html`<div class="card pad empty">No scan yet.</div>`); return; }
  let filter = 'all';
  const obl = state.meta.obligations;
  const draw = () => {
    const rows = c.controls.filter(x => filter === 'all' || x.status === filter);
    el.innerHTML = String(html`
    <div class="stack" style="gap:16px">
      <div class="filters">${['all', 'fail', 'pass', 'resolved', 'accepted', 'n/a'].map(k => html`<button class="chip ${filter === k ? 'on' : ''}" data-f="${k}">${k === 'all' ? 'All controls' : LABEL[k]} <span class="dim">${k === 'all' ? c.controls.length : c.tally[k] || 0}</span></button>`)}
        <div class="spacer"></div><span class="muted" style="font-size:12.5px">Rule pack ${c.packVersion} · ${c.project}</span></div>
      <div class="card tbl-wrap">
        <table class="tbl">
          <thead><tr><th>Control</th><th>Obligation</th><th>DPDP</th><th>Severity</th><th>Result</th><th>Evidence in ledger</th><th>Tested</th></tr></thead>
          <tbody>${rows.map(x => html`
            <tr>
              <td><div class="mono" style="font-size:11.5px;color:var(--dim)">${x.id}</div>${x.title}</td>
              <td>${obl[x.obligation]?.label || x.obligation}</td>
              <td class="mono" style="font-size:12px">${x.cite.join(', ')}</td>
              <td>${sevChip(x.severity)}</td>
              <td><span class="chip ${CLS[x.status]}">${LABEL[x.status]}${x.open ? ` · ${x.open}` : ''}</span></td>
              <td>${x.evidence.length ? html`<div class="row wrap" style="gap:4px">${x.evidence.map(e => html`<button class="chip" data-seq="${e.seq}" title="${e.type} by ${e.actor}${e.note ? `: ${e.note}` : ''}">#${e.seq} ${e.type.split('.')[1]}</button>`)}</div>` : html`<span class="dim">${x.status === 'pass' ? 'automated test' : '—'}</span>`}</td>
              <td class="muted" style="font-size:12px;white-space:nowrap" title="${x.testedBy || ''}">${ago(x.testedAt)}</td>
            </tr>`)}</tbody>
        </table>
      </div>
      <div class="muted" style="font-size:12.5px">Each result is re-tested on every scan; evidence links point to signed ledger entries, which you can verify with an inclusion proof.</div>
    </div>`);
    el.querySelectorAll('[data-f]').forEach(b => b.addEventListener('click', () => { filter = b.dataset.f; draw(); }));
    el.querySelectorAll('[data-seq]').forEach(b => b.addEventListener('click', () => { sessionStorage.setItem('niyam.seq', b.dataset.seq); go('evidence'); }));
  };
  draw();
}
