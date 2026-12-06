// Ask Niyam: GraphRAG copilot. Every answer shows the law it relies on, the
// findings it links to, and the graph path that connects them.
import { html, raw, icon, api, toast, sevChip } from '../ui.js';
import { state, go } from '../app.js';
import { renderGraph, TYPE_COLOR } from '../kgview.js';

const SUGGEST = {
  dpo: ['What happens if student Aadhaar data leaks?', 'Do we need parental consent for kids under 18?', 'What must we tell the Board within 72 hours?', 'Can we share data with Mixpanel and Razorpay?'],
  engineer: ['Is it okay to log the request body?', 'How should we store Aadhaar numbers?', 'Which code sends children\'s data to analytics?', 'What does the law say about plain HTTP?'],
  auditor: ['Which controls protect national ID numbers?', 'Is there a breach response runbook?', 'What is the maximum penalty for weak security?', 'How long can we retain student data?'],
};

export async function render(el) {
  let graph = null;
  const draw = () => {
    const last = state.asks[0];
    el.innerHTML = String(html`
    <div class="ask">
      <div class="stack" style="gap:18px">
        <div class="card pad stack">
          <div class="row"><h3>Ask about the DPDP Act and this codebase</h3><div class="spacer"></div><span class="chip">${icon('graph')}GraphRAG</span></div>
          <form class="askbox" id="askf">
            <input class="field" name="q" maxlength="500" placeholder="e.g. What happens if student Aadhaar data leaks?" autocomplete="off" value="">
            <button class="btn primary" type="submit">${icon('send')}Ask</button>
          </form>
          <div class="qchips">${(SUGGEST[state.me.role] || SUGGEST.dpo).map(q => html`<button type="button" data-q="${q}">${q}</button>`)}</div>
          <div class="muted" style="font-size:12.5px">Answers come from a knowledge graph of the DPDP Act and Rules linked to ${state.view?.project?.name || 'this project'}'s findings. Citations are checked against the legal corpus, and only field names (never values) are sent to an AI model.</div>
        </div>
        <div id="ans">${last ? answerCard(last) : html`<div class="card pad empty">${icon('spark')}<br>Pick a question above or type your own.</div>`}</div>
      </div>
      <div class="stack" style="gap:18px">
        <div class="card pad stack">
          <div class="row"><h3>Evidence subgraph</h3><div class="spacer"></div><a href="#/graph" class="muted" style="font-size:13px">Full graph →</a></div>
          <div class="kg-wrap small" id="sub">${last ? '' : html`<div class="empty">The nodes used to answer appear here.</div>`}</div>
          <div class="kg-legend">${['Law', 'Rule', 'Finding', 'Field', 'Table', 'Sink', 'Obligation'].map(t => html`<button type="button" disabled><i style="background:${TYPE_COLOR[t]}"></i>${t}</button>`)}</div>
        </div>
        ${state.asks.length > 1 ? html`<div class="card pad stack"><h3>Earlier questions</h3><div class="history">${state.asks.slice(1, 8).map((a, i) => html`<button type="button" data-h="${i + 1}">${a.question}</button>`)}</div></div>` : ''}
      </div>
    </div>`);
    const form = el.querySelector('#askf');
    form.addEventListener('submit', e => { e.preventDefault(); ask(form.q.value); });
    el.querySelectorAll('[data-q]').forEach(b => b.addEventListener('click', () => { form.q.value = b.dataset.q; ask(b.dataset.q); }));
    el.querySelectorAll('[data-h]').forEach(b => b.addEventListener('click', () => { const [a] = state.asks.splice(Number(b.dataset.h), 1); state.asks.unshift(a); draw(); }));
    wire();
    if (last?.subgraph?.nodes?.length) graph = renderGraph(el.querySelector('#sub'), last.subgraph, { labels: 'all' });
  };

  const wire = () => {
    el.querySelectorAll('[data-fid]').forEach(r => r.addEventListener('click', () => { sessionStorage.setItem('niyam.open', r.dataset.fid); go('findings'); }));
  };

  async function ask(q) {
    q = String(q || '').trim();
    if (q.length < 3) return toast('Type a question first', 'err');
    const box = el.querySelector('#ans');
    box.innerHTML = String(html`<div class="card pad"><div class="thinking"><span class="spinner"></span>Retrieving from the knowledge graph…</div></div>`);
    el.querySelector('#askf button').disabled = true;
    try {
      const a = await api(`/api/projects/${state.projectId}/ask`, { method: 'POST', body: { question: q } });
      state.asks.unshift(a); state.asks = state.asks.slice(0, 12);
      draw();
    } catch (e) { toast(e.message, 'err'); box.innerHTML = ''; el.querySelector('#askf button').disabled = false; }
  }

  draw();
  return { destroy() { graph?.destroy(); } };
}

function answerCard(a) {
  const lawText = new Map(a.laws.map(l => [l.id, `${l.id} ${l.title}: ${l.text}`]));
  return html`
  <div class="card pad answer">
    <div class="q">${a.question}</div>
    <div class="a">${a.summary}</div>
    ${a.actions?.length ? html`<div class="sec"><h4>What to do</h4><ol class="steps">${a.actions.map(s => html`<li>${s}</li>`)}</ol></div>` : ''}
    <div class="sec"><h4>Law relied on</h4><div class="cites">${a.citations.map(c => html`<span class="chip cite" title="${lawText.get(c) || c}">${c}</span>`)}</div></div>
    ${a.findings?.length ? html`<div class="sec"><h4>Linked findings</h4><div class="top-risks">${a.findings.slice(0, 4).map(f => html`
      <div class="risk" data-fid="${f.id}">${sevChip(f.severity)}<span class="t">${f.title}</span><span class="dim mono" style="font-size:11.5px">${f.status !== 'open' ? f.status : f.file ? `${f.file.split('/').pop()}:${f.line}` : ''}</span></div>`)}</div></div>` : ''}
    ${a.paths?.length ? html`<div class="sec"><h4>Reasoning path in the graph</h4><div class="stack" style="gap:8px">${a.paths.slice(0, 2).map(p => html`<div class="rpath">${raw(p.map(n => String(html`<span style="border-color:${TYPE_COLOR[n.type]}55" title="${n.label}"><em>${n.type}</em> ${n.label}</span>`)).join('<em>→</em>'))}</div>`)}</div></div>` : ''}
    <div class="dim" style="font-size:12px">${a.by} · ${a.retrieved} graph nodes · ${a.ms} ms</div>
  </div>`;
}
