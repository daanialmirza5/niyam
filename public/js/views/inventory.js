import { html, icon, CAT_LABEL } from '../ui.js';
import { state } from '../app.js';

let tier = 'all';
export async function render(el) {
  const draw = () => {
    const v = state.view;
    if (!v?.scanned) { el.innerHTML = '<div class="card pad empty">No scan yet.</div>'; return; }
    const inv = v.inventory.filter(a => tier === 'all' || a.tier === tier || (tier === 'child' && a.child));
    const tiers = { high: 'High risk', medium: 'Medium', low: 'Low', child: "Children's data" };
    el.innerHTML = String(html`
    <div class="stack">
      <div class="row wrap">
        <div class="filters">${['all', 'high', 'medium', 'low', 'child'].map(t => html`<button class="chip ${tier === t ? 'on' : ''}" data-t="${t}">${t === 'all' ? `All · ${v.inventory.length}` : `${tiers[t]} · ${v.inventory.filter(a => a.tier === t || (t === 'child' && a.child)).length}`}</button>`)}</div>
        <div class="spacer"></div>
        <a class="btn sm" href="/api/projects/${state.projectId}/inventory.csv">${icon('download')}Export CSV (record of processing)</a>
      </div>
      <div class="card tbl-wrap">
        <table class="tbl">
          <thead><tr><th>Table / model</th><th>Field</th><th>Category</th><th>Risk</th><th>Protection</th><th>Children</th><th>Source</th><th>Classified by</th></tr></thead>
          <tbody>${inv.map(a => html`<tr>
            <td class="mono">${a.container}</td><td class="mono">${a.name}</td>
            <td>${CAT_LABEL[a.category] || a.category}</td>
            <td><span class="chip ${a.tier === 'high' ? 'sev-critical' : a.tier === 'medium' ? 'sev-medium' : ''}">${a.tier}</span></td>
            <td>${a.protected ? html`<span class="chip st-ok">${icon('lock')}encrypted / hashed</span>` : a.tier === 'high' ? html`<span class="chip sev-critical">plain text</span>` : html`<span class="dim">plain</span>`}</td>
            <td>${a.child ? html`<span class="chip sev-medium">${icon('child')}yes</span>` : ''}</td>
            <td class="mono dim">${a.file}:${a.line}</td>
            <td class="dim">${a.by}${a.by !== 'lexicon' ? ` · ${Math.round(a.confidence * 100)}%` : ''}</td>
          </tr>`)}</tbody>
        </table>
      </div>
      <p class="muted" style="margin:0;font-size:13px">Every field is classified from its name and context. Ambiguous names go to the AI classifier as names only; values are never sent anywhere.</p>
    </div>`);
    el.querySelectorAll('[data-t]').forEach(b => b.addEventListener('click', () => { tier = b.dataset.t; draw(); }));
  };
  draw();
  const onView = () => draw();
  document.addEventListener('niyam:view', onView);
  return { destroy() { document.removeEventListener('niyam:view', onView); } };
}
