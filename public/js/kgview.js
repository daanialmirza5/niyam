// Knowledge-graph renderer: deterministic force layout + SVG with pan/zoom.
import { esc } from './ui.js';

export const TYPE_COLOR = {
  Law: '#a5b4fc', Obligation: '#c084fc', Rule: '#60a5fa', Finding: '#fb7185', Field: '#2dd4bf', Table: '#34d399',
  Sink: '#fb923c', Category: '#facc15', Route: '#94a3b8', File: '#64748b', Project: '#e2e8f0',
};
const RADIUS = { Project: 11, Law: 8, Obligation: 9, Rule: 6.5, Finding: 7, Table: 8, Field: 5, Sink: 8, Category: 6, Route: 5, File: 4.5 };

// Seeded PRNG so the same graph always lays out the same way.
function rng(seed) { return () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; }; }

export function layout(nodes, edges, { w = 1000, h = 700, iters = 260, rep = 0.2, grav = 0.15 } = {}) {
  const r = rng(nodes.length * 7919 + edges.length);
  const P = new Map(nodes.map((n, i) => {
    const a = (i / nodes.length) * Math.PI * 2, rad = 120 + r() * 220;
    return [n.id, { x: w / 2 + Math.cos(a) * rad, y: h / 2 + Math.sin(a) * rad, vx: 0, vy: 0 }];
  }));
  const deg = new Map(nodes.map(n => [n.id, 0]));
  for (const e of edges) { deg.set(e.from, (deg.get(e.from) || 0) + 1); deg.set(e.to, (deg.get(e.to) || 0) + 1); }
  // Fruchterman-Reingold: repulsion k^2/d, attraction d^2/k, step limited by a
  // cooling temperature, positions kept inside the frame, mild gravity to centre.
  const list = [...P.values()];
  const k = Math.sqrt((w * h) / Math.max(1, nodes.length)) * 0.5;
  let temp = w / 8;
  const cool = temp / iters;
  for (let it = 0; it < iters; it++) {
    for (const p of list) { p.vx = 0; p.vy = 0; }
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      const dx = a.x - b.x, dy = a.y - b.y, d = Math.sqrt(dx * dx + dy * dy) || 0.01;
      const f = rep * (k * k) / d / d;
      a.vx += dx * f; a.vy += dy * f; b.vx -= dx * f; b.vy -= dy * f;
    }
    for (const e of edges) {
      const a = P.get(e.from), b = P.get(e.to);
      if (!a || !b) continue;
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.sqrt(dx * dx + dy * dy) || 0.01;
      const f = d / k;
      a.vx += dx * f; a.vy += dy * f; b.vx -= dx * f; b.vy -= dy * f;
    }
    for (const p of list) {
      p.vx += (w / 2 - p.x) * grav; p.vy += (h / 2 - p.y) * grav;
      const d = Math.sqrt(p.vx * p.vx + p.vy * p.vy) || 0.01, s = Math.min(d, temp) / d;
      p.x = Math.min(w, Math.max(0, p.x + p.vx * s)); p.y = Math.min(h, Math.max(0, p.y + p.vy * s));
    }
    temp = Math.max(1, temp - cool);
  }
  return { pos: P, deg };
}

const short = (s, n = 26) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

// Render into host. Returns { focus(ids), select(id), destroy() }.
export function renderGraph(host, graph, { onSelect, labels = 'auto', hidden = new Set() } = {}) {
  let nodes = graph.nodes.filter(n => !hidden.has(n.type));
  let ids = new Set(nodes.map(n => n.id));
  let edges = graph.edges.filter(e => ids.has(e.from) && ids.has(e.to));
  // In large graphs, unconnected nodes (e.g. sections no rule cites yet) are noise.
  if (nodes.length > 40) { const linked = new Set(edges.flatMap(e => [e.from, e.to])); nodes = nodes.filter(n => linked.has(n.id)); ids = linked; }
  // Layout area grows with the graph, so small subgraphs are not lost in empty space.
  const W = Math.max(360, Math.min(1100, 150 * Math.sqrt(nodes.length))), H = W * 0.7;
  const { pos, deg } = layout(nodes, edges, { w: W, h: H, iters: nodes.length > 160 ? 180 : 260 });
  const xs = [...pos.values()].map(p => p.x), ys = [...pos.values()].map(p => p.y);
  const pad = 50;
  let vb = { x: Math.min(...xs) - pad, y: Math.min(...ys) - pad, w: 0, h: 0 };
  vb.w = Math.max(...xs) + pad * 2.4 - vb.x; vb.h = Math.max(...ys) + pad - vb.y;
  const showLabel = n => labels === 'all' || (labels === 'auto' && (['Law', 'Obligation', 'Table', 'Sink', 'Project'].includes(n.type) || (deg.get(n.id) || 0) >= 4 || nodes.length < 40));
  const line = e => { const a = pos.get(e.from), b = pos.get(e.to); return `<line data-a="${esc(e.from)}" data-b="${esc(e.to)}" x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}"><title>${esc(e.rel)}</title></line>`; };
  const node = n => {
    const p = pos.get(n.id), r = (RADIUS[n.type] || 6) + Math.min(4, (deg.get(n.id) || 0) * 0.25);
    const label = n.type === 'Law' ? n.label.split(' ')[0] : n.type === 'Finding' ? (n.props?.rule || '').replace('NIYAM-', '') : short(n.label);
    return `<g class="n" data-id="${esc(n.id)}" transform="translate(${p.x.toFixed(1)},${p.y.toFixed(1)})"><circle r="${r.toFixed(1)}" fill="${TYPE_COLOR[n.type] || '#999'}"/>` +
      (showLabel(n) ? `<text x="${(r + 4).toFixed(1)}" y="3.5">${esc(label)}</text>` : '') + `<title>${esc(n.type)}: ${esc(n.label)}</title></g>`;
  };
  host.innerHTML = `<svg class="kg" viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}" role="img" aria-label="Knowledge graph with ${nodes.length} nodes">${edges.map(line).join('')}${nodes.map(node).join('')}</svg>`;
  const svg = host.querySelector('svg');
  const adj = new Map();
  for (const e of edges) { (adj.get(e.from) || adj.set(e.from, []).get(e.from)).push(e.to); (adj.get(e.to) || adj.set(e.to, []).get(e.to)).push(e.from); }

  const focus = set => {
    svg.classList.toggle('dimmed', !!set?.size);
    svg.querySelectorAll('g.n').forEach(g => g.classList.toggle('hi', !!set?.has(g.dataset.id)));
    svg.querySelectorAll('line').forEach(l => l.classList.toggle('hi', !!set?.has(l.dataset.a) && !!set?.has(l.dataset.b)));
  };
  const select = id => { if (!id) return focus(null); focus(new Set([id, ...(adj.get(id) || [])])); onSelect?.(graph.nodes.find(n => n.id === id), adj.get(id) || []); };

  // Pan & zoom (pointer + wheel), click to select.
  let drag = null, moved = false;
  const setVB = () => svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
  svg.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, vx: vb.x, vy: vb.y }; moved = false; svg.setPointerCapture(e.pointerId); });
  svg.addEventListener('pointermove', e => {
    if (!drag) return;
    const s = vb.w / svg.clientWidth;
    if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 3) moved = true;
    vb.x = drag.vx - (e.clientX - drag.x) * s; vb.y = drag.vy - (e.clientY - drag.y) * s; setVB();
  });
  svg.addEventListener('pointerup', e => {
    const wasDrag = moved; drag = null;
    if (wasDrag) return;
    const g = document.elementFromPoint(e.clientX, e.clientY)?.closest('g.n');
    select(g ? g.dataset.id : null);
  });
  svg.addEventListener('wheel', e => {
    e.preventDefault();
    const f = e.deltaY > 0 ? 1.12 : 1 / 1.12, r = svg.getBoundingClientRect();
    const mx = vb.x + (e.clientX - r.left) / r.width * vb.w, my = vb.y + (e.clientY - r.top) / r.height * vb.h;
    vb = { x: mx - (mx - vb.x) * f, y: my - (my - vb.y) * f, w: vb.w * f, h: vb.h * f }; setVB();
  }, { passive: false });
  return { focus, select, destroy() { host.innerHTML = ''; } };
}
