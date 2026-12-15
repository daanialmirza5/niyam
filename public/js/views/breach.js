import { html, icon, api, toast, fmtDur, CAT_LABEL } from '../ui.js';
import { state, can } from '../app.js';

const NEXT_LABEL = { ASSESSED: 'Scope assessed', BOARD_INTIMATED: 'Board intimation sent', PRINCIPALS_NOTIFIED: 'Affected people notified', REPORT_FILED: 'Detailed report filed', CLOSED: 'Close incident' };
let selected = null, tab = 'board_initial';

export async function render(el) {
  let list = [], timer = 0;
  const load = async () => { list = await api(`/api/projects/${state.projectId}/incidents`); if (!list.find(i => i.id === selected)) selected = list[0]?.id ?? null; draw(); };

  const draw = () => {
    const inc = list.find(i => i.id === selected);
    el.innerHTML = String(html`
    <div class="stack">
      <div class="row wrap">
        ${list.map(i => html`<button class="chip ${i.id === selected ? 'on' : ''}" data-inc="${i.id}" style="height:30px;cursor:pointer">${i.state === 'CLOSED' ? '✓' : '●'} ${i.title}</button>`)}
        <div class="spacer"></div>
        ${can('incident:manage') ? html`<button class="btn ${list.length ? '' : 'primary'}" id="new">${icon('breach')}Simulate a breach</button>` : ''}
      </div>
      ${inc ? detail(inc) : html`<div class="card pad empty" style="padding:56px 20px">
        <div style="font-size:15px;color:var(--text);margin-bottom:6px">No incidents. Good.</div>
        When one happens, the Rules give you no time to improvise: inform the Board and every affected person without delay, then file a detailed report within 72 hours.
        Niyam pre-fills every notice from the data inventory and keeps the timeline as evidence.</div>`}
      <div id="form"></div>
    </div>`);
    el.querySelectorAll('[data-inc]').forEach(b => b.addEventListener('click', () => { selected = Number(b.dataset.inc); draw(); }));
    el.querySelector('#new')?.addEventListener('click', form);
    el.querySelectorAll('[data-to]').forEach(b => b.addEventListener('click', async () => {
      try { const r = await api(`/api/incidents/${inc.id}/transition`, { method: 'POST', body: { to: b.dataset.to } }); list = list.map(i => i.id === r.id ? r : i); toast(`${NEXT_LABEL[b.dataset.to]} · recorded in the ledger`, 'ok'); draw(); }
      catch (e) { toast(e.message, 'err'); }
    }));
    el.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { tab = b.dataset.tab; draw(); }));
    el.querySelector('#copyDraft')?.addEventListener('click', async () => { try { await navigator.clipboard.writeText(inc.drafts[tab]); toast('Draft copied', 'ok'); } catch { toast('Copy failed', 'err'); } });
    tick();
  };

  const detail = inc => {
    const idx = inc.steps.findIndex(s => !s.at);
    return html`
    <div class="card pad stack">
      <div class="row wrap"><h3 style="font-size:18px">${inc.title}</h3>${inc.children ? html`<span class="chip sev-medium">${icon('child')}children's data</span>` : ''}${inc.cyber ? html`<span class="chip">cyber incident</span>` : ''}<div class="spacer"></div>
        <span class="muted">${inc.affectedCount.toLocaleString('en-IN')} people · ${inc.tables.join(', ')}</span></div>
      <div class="row wrap">${inc.categories.map(c => html`<span class="chip">${CAT_LABEL[c] || c}</span>`)}</div>
      <div class="clock">${inc.deadlines.map(d => html`
        <div class="dl ${d.status}" data-due="${d.due}" data-done="${d.doneAt || (inc.state === 'CLOSED' ? 'closed' : '')}">
          <div class="eyebrow">${d.label}</div>
          <div class="t">${d.doneAt ? 'Done' : inc.state === 'CLOSED' ? 'Closed' : '--:--:--'}</div>
          <div class="muted" style="font-size:12px">${d.basis}${d.soft ? ' · internal target 24 h' : ''}</div>
        </div>`)}</div>
      <div class="stepper">${inc.steps.map((s, i) => html`<div class="step ${s.at ? 'done' : i === idx ? 'now' : ''}"><b>STEP ${i + 1}</b>${s.label}${s.at ? html`<span class="dim" style="font-size:11px">${new Date(s.at).toLocaleString('en-IN', { hour12: false, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>` : ''}</div>`)}</div>
      ${can('incident:manage') && inc.next.length ? html`<div class="row">${inc.next.map(n => html`<button class="btn primary" data-to="${n}">${icon('check')}Mark: ${NEXT_LABEL[n]}</button>`)}<span class="muted" style="font-size:12.5px">Steps cannot be skipped. Each one is time-stamped in the evidence ledger.</span></div>` : ''}
    </div>
    <div class="card pad stack">
      <div class="row wrap"><div class="tabs">${[['board_initial', 'Board · initial intimation'], ['principal_notice', 'Notice to affected people'], ['board_report', 'Board · 72-hour report']].map(([k, l]) => html`<button data-tab="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`)}</div>
        <div class="spacer"></div><button class="btn sm" id="copyDraft">${icon('copy')}Copy draft</button></div>
      <div class="notice">${inc.drafts[tab]}</div>
    </div>`;
  };

  const form = () => {
    const tables = [...new Set((state.view?.inventory || []).map(a => a.container))];
    const box = el.querySelector('#form');
    box.innerHTML = String(html`
    <div class="card pad stack" style="max-width:760px">
      <h3>Simulate a personal data breach</h3>
      <label class="lbl">What happened<input class="field" id="t" value="Student database backup exposed in a public storage bucket"></label>
      <label class="lbl">Description (plain language)<textarea class="field" id="d">a nightly database backup was stored in a cloud bucket that was publicly readable for about 9 hours</textarea></label>
      <div class="lbl">Affected tables<div class="row wrap">${tables.map(t => html`<label class="chip" style="cursor:pointer;height:30px"><input type="checkbox" value="${t}" ${t === 'students' ? 'checked' : ''}> ${t}</label>`)}</div></div>
      <div class="row wrap">
        <label class="lbl" style="flex:1">People affected<input class="field" id="n" type="number" min="1" value="12480"></label>
        <label class="lbl" style="flex:1">Became aware<select class="field" id="when"><option value="0">Just now</option><option value="5">5 hours ago</option><option value="30">30 hours ago</option><option value="70">70 hours ago</option></select></label>
        <label class="row" style="gap:8px;padding-top:22px"><input type="checkbox" id="cy" checked> Cyber incident (CERT-In 6 h)</label>
      </div>
      <div class="row"><div class="spacer"></div><button class="btn" id="cancel">Cancel</button><button class="btn primary" id="create">${icon('breach')}Start breach workflow</button></div>
    </div>`);
    box.scrollIntoView({ behavior: 'smooth' });
    box.querySelector('#cancel').addEventListener('click', () => { box.innerHTML = ''; });
    box.querySelector('#create').addEventListener('click', async () => {
      const body = {
        title: box.querySelector('#t').value.trim(), description: box.querySelector('#d').value.trim(),
        tables: [...box.querySelectorAll('input[type=checkbox][value]:checked')].map(c => c.value),
        affectedCount: Number(box.querySelector('#n').value), cyber: box.querySelector('#cy').checked,
        detectedAt: new Date(Date.now() - Number(box.querySelector('#when').value) * 3600_000).toISOString(),
      };
      try { const inc = await api(`/api/projects/${state.projectId}/incidents`, { method: 'POST', body }); list.unshift(inc); selected = inc.id; toast('Breach workflow started. Clocks are running.', 'err'); draw(); }
      catch (e) { toast(e.message, 'err'); }
    });
  };

  const tick = () => el.querySelectorAll('.dl').forEach(d => {
    if (d.dataset.done) return;
    const left = new Date(d.dataset.due).getTime() - Date.now();
    d.querySelector('.t').textContent = left < 0 ? `Overdue ${fmtDur(-left)}` : fmtDur(left);
  });
  timer = setInterval(tick, 1000);
  await load(); tick();
  return { destroy() { clearInterval(timer); } };
}
