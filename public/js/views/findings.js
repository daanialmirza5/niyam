import { html, raw, icon, api, toast, sevChip, esc } from '../ui.js';
import { state, can, refreshNavCount } from '../app.js';

const filt = { sev: 'all', ob: 'all', status: 'open', file: null };

export async function render(el) {
  const hinted = sessionStorage.getItem('niyam.file');
  if (hinted) { filt.file = hinted; filt.sev = 'all'; filt.ob = 'all'; filt.status = 'open'; sessionStorage.removeItem('niyam.file'); } else filt.file = null;
  const draw = () => {
    const v = state.view;
    if (!v?.scanned) { el.innerHTML = '<div class="card pad empty">No scan yet.</div>'; return; }
    const obs = v.score.obligations;
    const list = v.findings.filter(f =>
      (filt.sev === 'all' || f.severity === filt.sev) &&
      (filt.ob === 'all' || f.obligation === filt.ob) &&
      (!filt.file || (f.file || '(repository-level)') === filt.file) &&
      (filt.status === 'all' || (filt.status === 'open' ? f.status === 'open' : f.status !== 'open')));
    const count = s => v.findings.filter(f => f.status === 'open' && (s === 'all' || f.severity === s)).length;
    el.innerHTML = String(html`
    <div class="stack">
      ${!can('fix:apply') ? html`<div class="readonly">${icon('eye')}Read-only: your role can review findings and their evidence, not change them.</div>` : ''}
      <div class="filters">
        ${filt.file ? html`<button class="chip on" id="clrfile" title="Clear file filter">${filt.file} ✕</button>` : ''}
        ${['all', 'critical', 'high', 'medium'].map(s => html`<button class="chip ${filt.sev === s ? 'on' : ''}" data-sev="${s}">${s === 'all' ? 'All' : s} · ${count(s)}</button>`)}
        <div class="spacer"></div>
        <select class="field" id="ob" style="width:auto;min-height:32px" aria-label="Obligation">
          <option value="all">All obligations</option>
          ${obs.filter(o => o.applicable).map(o => html`<option value="${o.id}" ${filt.ob === o.id ? raw('selected') : ''}>${o.label}</option>`)}
        </select>
        <select class="field" id="st" style="width:auto;min-height:32px" aria-label="Status">
          ${[['open', 'Open'], ['closed', 'Accepted / resolved'], ['all', 'All']].map(([k, l]) => html`<option value="${k}" ${filt.status === k ? raw('selected') : ''}>${l}</option>`)}
        </select>
      </div>
      <div class="flist">${list.length ? list.map(f => html`
        <div class="card fitem ${f.status !== 'open' ? 'done' : ''}" data-id="${f.id}" tabindex="0" role="button">
          <div class="edge" style="background:var(--${{ critical: 'crit', high: 'high', medium: 'med', low: 'low' }[f.severity]})"></div>
          <div>
            <div class="ttl">${f.title}</div>
            <div class="meta">${sevChip(f.severity)}<span>${obs.find(o => o.id === f.obligation)?.label}</span>
              ${f.file ? html`<span class="mono">${f.file}:${f.line}</span>` : html`<span>repository-wide</span>`}
              <span class="mono dim">${f.citations.map(c => c.id).join(' · ')}</span>
              ${f.status !== 'open' ? html`<span class="chip ${f.status === 'resolved' ? 'st-ok' : 'st-acc'}">${f.status}</span>` : ''}</div>
          </div>
          <div class="row">${f.fixable && f.status === 'open' ? html`<span class="chip st-ok">${icon('wand')}auto-fix</span>` : ''}<span class="dim">›</span></div>
        </div>`) : html`<div class="card empty">${icon('shieldok')}<br>Nothing here. ${filt.status === 'open' ? 'All clear for this filter.' : ''}</div>`}</div>
    </div>`);
    el.querySelectorAll('[data-sev]').forEach(b => b.addEventListener('click', () => { filt.sev = b.dataset.sev; draw(); }));
    el.querySelector('#clrfile')?.addEventListener('click', () => { filt.file = null; draw(); });
    el.querySelector('#ob').addEventListener('change', e => { filt.ob = e.target.value; draw(); });
    el.querySelector('#st').addEventListener('change', e => { filt.status = e.target.value; draw(); });
    el.querySelectorAll('.fitem').forEach(n => {
      const open = () => openDrawer(v.findings.find(f => f.id === n.dataset.id), draw);
      n.addEventListener('click', open);
      n.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    });
  };
  draw();
  const pending = sessionStorage.getItem('niyam.open');
  if (pending) {
    sessionStorage.removeItem('niyam.open');
    const f = state.view?.findings?.find(x => x.id === pending);
    if (f) openDrawer(f, draw, sessionStorage.getItem('niyam.fix') === '1');
    sessionStorage.removeItem('niyam.fix');
  }
  const onView = () => draw();
  document.addEventListener('niyam:view', onView);
  return { destroy() { document.removeEventListener('niyam:view', onView); document.querySelector('.drawer-back')?.remove(); document.querySelector('.drawer')?.remove(); } };
}

function openDrawer(f, redraw, autoFix = false) {
  if (!f) return;
  const rule = state.meta.rules.find(r => r.id === f.ruleId) || {};
  const ob = state.view.score.obligations.find(o => o.id === f.obligation);
  const back = document.createElement('div'); back.className = 'drawer-back';
  const d = document.createElement('aside'); d.className = 'drawer'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', f.title);
  d.innerHTML = String(html`
    <header>
      <div class="row wrap">${sevChip(f.severity)}<span class="chip">${ob?.label}</span><span class="chip mono">${f.ruleId}</span>
        ${f.status !== 'open' ? html`<span class="chip ${f.status === 'resolved' ? 'st-ok' : 'st-acc'}">${f.status}</span>` : ''}
        <div class="spacer"></div><button class="btn ghost sm" id="close" aria-label="Close">${icon('x')}</button></div>
      <h2>${f.title}</h2>
      ${f.file ? html`<div class="mono muted">${f.file}:${f.line}</div>` : html`<div class="muted">Applies to the whole repository</div>`}
    </header>
    <div class="body">
      ${f.evidence ? html`<div class="sec"><h4>Evidence</h4><pre class="code">${f.evidence}</pre>
        <div class="dim" style="font-size:12px;margin-top:6px">${icon('lock')} Personal data values are masked. Niyam stores only masked previews and salted hashes.</div></div>` : ''}
      ${f.detail?.facts ? html`<div class="sec"><h4>What Niyam checked</h4><pre class="code">${Object.entries(f.detail.facts).map(([k, v]) => `${k}: ${v}`).join('\n')}</pre></div>` : ''}
      <div class="sec"><h4>Why it matters</h4><p style="margin:0">${rule.why}</p></div>
      <div class="sec"><h4>What the law says</h4><div class="law">${f.citations.map(c => html`<div><b>${c.label}</b> · ${c.title}<p>${c.text}</p></div>`)}</div></div>
      <div class="sec"><h4>How to fix</h4><ol class="steps">${(rule.steps || []).map(s => html`<li>${s}</li>`)}</ol></div>
      <div class="sec" id="aiSec"><button class="btn sm" id="explain">${icon('spark')}Explain for my team</button></div>
      <div class="sec" id="fixSec"></div>
    </div>
    <div class="actions">
      ${f.fixable && f.status === 'open' && can('fix:apply') ? html`<button class="btn primary" id="preview">${icon('wand')}Preview fix</button>` : ''}
      ${can('finding:status') && f.status === 'open' ? html`<button class="btn" id="resolve">${icon('check')}Resolve with evidence</button><button class="btn ghost" id="accept">Accept risk</button>` : ''}
      ${can('finding:status') && f.status !== 'open' ? html`<button class="btn" id="reopen">Reopen</button>` : ''}
    </div>`);
  document.body.append(back, d);
  const close = () => { back.remove(); d.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  back.addEventListener('click', close);
  d.querySelector('#close').addEventListener('click', close);
  d.querySelector('#close').focus();

  d.querySelector('#explain').addEventListener('click', async e => {
    e.currentTarget.disabled = true; e.currentTarget.textContent = 'Thinking…';
    try {
      const x = await api(`/api/projects/${state.projectId}/findings/${f.id}/explain`);
      d.querySelector('#aiSec').innerHTML = String(html`<h4>Explanation ${x.by === 'offline' ? html`<span class="dim">(offline rules · add a free AI key for richer answers)</span>` : html`<span class="dim">(${x.by}, grounded on cited sections only)</span>`}</h4>
        <div class="ai-box"><div>${x.summary}</div>${x.steps?.length ? html`<ol class="steps">${x.steps.map(s => html`<li>${s}</li>`)}</ol>` : ''}
        <div class="dim" style="font-size:12px">Citations verified against the legal corpus: ${x.citations.map(c => c.label).join(', ') || 'none'}</div></div>`);
    } catch (err) { toast(err.message, 'err'); }
  });

  const preview = async () => {
    const sec = d.querySelector('#fixSec');
    sec.innerHTML = '<div class="row muted"><span class="spinner"></span>Generating patch…</div>';
    try {
      const p = await api(`/api/projects/${state.projectId}/findings/${f.id}/fix`);
      sec.innerHTML = String(html`<h4>Proposed patch · ${p.title}</h4>
        <div class="diff">${p.changes.map(c => raw(`<div class="file">${esc(c.kind === 'create' ? '+ new file ' : c.kind === 'delete' ? '− delete ' : '')}${esc(c.path)}</div>` +
          c.diff.split('\n').slice(2).map(l => `<div class="${l.startsWith('@@') ? 'hunk' : l.startsWith('+') ? 'add' : l.startsWith('-') ? 'del' : ''}">${esc(l)}</div>`).join('')))}</div>
        ${p.notes?.length ? html`<ul class="muted" style="margin:10px 0 0;padding-left:18px">${p.notes.map(n => html`<li>${n}</li>`)}</ul>` : ''}
        <div class="row" style="margin-top:12px"><button class="btn primary" id="apply">${icon('check')}Apply fix and rescan</button><span class="muted" style="font-size:12.5px">Writes ${p.changes.length} file${p.changes.length > 1 ? 's' : ''} in the workspace and records it in the ledger.</span></div>`);
      sec.querySelector('#apply').addEventListener('click', async e => {
        e.currentTarget.disabled = true; e.currentTarget.innerHTML = '<span class="spinner" style="width:16px;height:16px"></span> Applying…';
        try {
          const before = state.view.score.overall;
          state.view = await api(`/api/projects/${state.projectId}/findings/${f.id}/fix`, { method: 'POST' });
          toast(`Fixed. Readiness ${before}% → ${state.view.score.overall}%`, 'ok');
          close(); refreshNavCount(); redraw();
        } catch (err) { toast(err.message, 'err'); }
      });
      sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) { sec.innerHTML = String(html`<div class="muted">${err.message}</div>`); }
  };
  d.querySelector('#preview')?.addEventListener('click', preview);
  if (autoFix && f.fixable) preview();

  const save = async (status, note) => {
    try { state.view = await api(`/api/projects/${state.projectId}/findings/${f.fingerprint}/status`, { method: 'POST', body: { status, note } }); toast(`Marked ${status} · recorded in the evidence ledger`, 'ok'); close(); refreshNavCount(); redraw(); }
    catch (err) { toast(err.message, 'err'); }
  };
  const setStatus = status => {
    if (status === 'open') return save('open', '');
    const sec = d.querySelector('#fixSec');
    sec.innerHTML = String(html`<h4>${status === 'resolved' ? 'Resolve with evidence' : 'Accept the risk'}</h4>
      <div class="stack" style="gap:10px">
        <textarea class="field" id="note" placeholder="${status === 'resolved' ? 'Evidence reference, e.g. DPA signed 07-12-2026, ref RZP-DPA-114' : 'Why is this risk acceptable, who approved it, and until when?'}"></textarea>
        <div class="row"><button class="btn primary" id="saveNote">${icon('check')}Save to evidence ledger</button><span class="muted" style="font-size:12.5px">Your name, the time and this note are hash-chained and cannot be edited later.</span></div>
      </div>`);
    const ta = sec.querySelector('#note');
    ta.focus();
    sec.querySelector('#saveNote').addEventListener('click', () => { if (!ta.value.trim()) { ta.focus(); return toast('Add a note first', 'err'); } save(status, ta.value.trim()); });
    sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  d.querySelector('#resolve')?.addEventListener('click', () => setStatus('resolved'));
  d.querySelector('#accept')?.addEventListener('click', () => setStatus('accepted'));
  d.querySelector('#reopen')?.addEventListener('click', () => setStatus('open'));
}
