// Knowledge graph explorer: law <-> obligations <-> rules <-> findings <-> data.
import { html, icon, api, toast } from '../ui.js';
import { state, go } from '../app.js';
import { renderGraph, TYPE_COLOR } from '../kgview.js';

const TYPES = ['Law', 'Obligation', 'Rule', 'Finding', 'Table', 'Field', 'Sink', 'Category', 'Route', 'File'];

export async function render(el) {
  el.innerHTML = String(html`<div class="card pad empty"><div class="spinner" style="margin:0 auto 12px"></div>Building the knowledge graph…</div>`);
  let g;
  try { g = await api(`/api/projects/${state.projectId}/graph`); } catch (e) { el.innerHTML = String(html`<div class="card pad empty">${e.message}</div>`); return; }
  const hidden = new Set(['File', 'Route', 'Category']);
  let viz = null;

  el.innerHTML = String(html`
  <div class="stack" style="gap:18px">
    <div class="card pad stack">
      <div class="row wrap">
        <div><h3>Compliance knowledge graph</h3><div class="muted" style="font-size:13px;margin-top:4px">${g.stats.nodes} nodes · ${g.stats.edges} relationships. The DPDP Act, Niyam's rules and ${state.view?.project?.name || 'this project'}'s data in one graph. It powers Ask Niyam (GraphRAG).</div></div>
        <div class="spacer"></div>
        <a class="btn sm" href="/api/projects/${state.projectId}/graph.cypher" download>${icon('download')}Export to Neo4j (Cypher)</a>
        <button class="btn sm" id="json">${icon('download')}JSON</button>
      </div>
      <div class="kg-legend" id="legend">${TYPES.filter(t => g.stats.byType[t]).map(t => html`<button type="button" data-t="${t}" class="${hidden.has(t) ? 'off' : ''}"><i style="background:${TYPE_COLOR[t]}"></i>${t} <span class="dim">${g.stats.byType[t]}</span></button>`)}</div>
      <div class="kg-wrap" id="kg"></div>
      <div class="row wrap" style="gap:16px">
        <span class="muted" style="font-size:12.5px">Drag to pan · scroll to zoom · click a node to see its neighbourhood. Try a red finding: it connects to the rule it breaks and the section of the Act behind it.</span>
      </div>
    </div>
  </div>`);

  const host = el.querySelector('#kg');
  const side = document.createElement('div');
  side.className = 'card kg-side';
  side.hidden = true;

  const draw = () => {
    viz?.destroy();
    viz = renderGraph(host, g, { hidden, onSelect: showNode });
    host.append(side);
    const hint = document.createElement('div');
    hint.className = 'kg-hint';
    hint.textContent = `${g.nodes.filter(n => !hidden.has(n.type)).length} nodes shown`;
    host.append(hint);
  };

  function showNode(n, nbIds) {
    if (!n) { side.hidden = true; return; }
    const byId = new Map(g.nodes.map(x => [x.id, x]));
    const rels = g.edges.filter(e => e.from === n.id || e.to === n.id);
    const p = n.props || {};
    side.hidden = false;
    side.innerHTML = String(html`
      <div class="row"><span class="chip" style="color:${TYPE_COLOR[n.type]}">${n.type}</span><div class="spacer"></div><button class="btn ghost sm" id="x" aria-label="Close">${icon('x')}</button></div>
      <b>${n.label}</b>
      ${p.text ? html`<div class="muted" style="font-size:12.5px">${p.text}</div>` : ''}
      ${p.why ? html`<div class="muted" style="font-size:12.5px">${p.why}</div>` : ''}
      ${n.type === 'Finding' ? html`<div class="muted" style="font-size:12.5px">${p.severity} · ${p.status}${p.file ? ` · ${p.file}:${p.line}` : ''}</div><button class="btn sm" id="open">Open finding</button>` : ''}
      ${n.type === 'Field' ? html`<div class="muted" style="font-size:12.5px">${p.category} · ${p.tier} risk · ${p.protected ? 'protected' : 'not protected'}</div>` : ''}
      <div class="nb"><div class="eyebrow">Relationships (${rels.length})</div>${rels.slice(0, 24).map(e => {
        const other = byId.get(e.from === n.id ? e.to : e.from);
        return html`<button type="button" data-go="${other.id}"><span class="dim mono" style="font-size:10.5px">${e.from === n.id ? `${e.rel} →` : `← ${e.rel}`}</span> ${other.label}</button>`;
      })}</div>`);
    side.querySelector('#x').addEventListener('click', () => viz.select(null));
    side.querySelector('#open')?.addEventListener('click', () => { sessionStorage.setItem('niyam.open', n.id.slice(3)); go('findings'); });
    side.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => {
      const t = byId.get(b.dataset.go)?.type;
      if (hidden.has(t)) { hidden.delete(t); el.querySelector(`[data-t="${t}"]`)?.classList.remove('off'); draw(); }
      viz.select(b.dataset.go);
    }));
  }

  el.querySelectorAll('[data-t]').forEach(b => b.addEventListener('click', () => {
    const t = b.dataset.t;
    hidden.has(t) ? hidden.delete(t) : hidden.add(t);
    b.classList.toggle('off', hidden.has(t));
    side.hidden = true;
    draw();
  }));
  el.querySelector('#json').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ nodes: g.nodes, edges: g.edges }, null, 2)], { type: 'application/json' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `niyam-graph-${state.projectId}.json` });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('Graph exported', 'ok');
  });
  draw();
  return { destroy() { viz?.destroy(); } };
}
