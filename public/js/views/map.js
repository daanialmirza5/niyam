import { html, raw, esc, CAT_LABEL } from '../ui.js';
import { state } from '../app.js';

const HIGH = new Set(['national_id', 'govt_id', 'tax_id', 'financial', 'health', 'biometric', 'credential']);

export async function render(el) {
  const draw = () => {
    const v = state.view;
    if (!v?.scanned) { el.innerHTML = '<div class="card pad empty">No scan yet.</div>'; return; }
    const { nodes, edges } = v.dataMap;
    const cols = { source: nodes.filter(n => n.type === 'source'), store: nodes.filter(n => n.type === 'store'), sink: nodes.filter(n => n.type === 'sink') };
    const W = 1040, NW = 250, NH = 46, GAP = 16, TOP = 46;
    const X = { source: 10, store: (W - NW) / 2, sink: W - NW - 10 };
    const rows = Math.max(...Object.values(cols).map(c => c.length), 1);
    const H = TOP + rows * (NH + GAP) + 10;
    const pos = {};
    for (const [t, list] of Object.entries(cols)) {
      const offset = TOP + ((rows - list.length) * (NH + GAP)) / 2;
      list.forEach((n, i) => { pos[n.id] = { x: X[t], y: offset + i * (NH + GAP) }; });
    }
    const nodeById = Object.fromEntries(nodes.map(n => [n.id, n]));
    const risk = e => {
      const to = nodeById[e.to], from = nodeById[e.from];
      if (to?.sinkKind === 'insecure') return 'crit';
      if (['analytics', 'advertising'].includes(to?.sinkKind) && from?.child) return 'crit';
      if (to?.type === 'sink' && e.categories.some(c => HIGH.has(c) || c === 'request body')) return 'crit';
      if (to?.type === 'sink') return 'high';
      return 'calm';
    };
    const COLOR = { crit: '#fb7185', high: '#fb923c', calm: '#8b9cff' };
    const sub = n => n.type === 'store' ? `${n.categories.length} data categories${n.child ? ' · children' : ''}${n.unprotected ? ` · ${n.unprotected} unencrypted` : ''}`
      : n.type === 'sink' ? ({ log: 'log files', analytics: 'analytics vendor', advertising: 'ad vendor', payments: 'payment processor', messaging: 'messaging processor', ai: 'AI processor', insecure: 'unencrypted transfer' }[n.sinkKind] || n.sinkKind)
      : (n.file || '');
    const trunc = (s, n) => s.length > n ? s.slice(0, n - 1) + '…' : s;

    const svg = `<svg class="map" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Personal data map">
      <text class="col-title" x="${X.source}" y="20">Where data enters</text>
      <text class="col-title" x="${X.store}" y="20">Where it is stored</text>
      <text class="col-title" x="${X.sink}" y="20">Where it goes</text>
      ${edges.map((e, i) => {
        const a = pos[e.from], b = pos[e.to]; if (!a || !b) return '';
        const x1 = a.x + NW, y1 = a.y + NH / 2, x2 = b.x, y2 = b.y + NH / 2, mx = (x1 + x2) / 2;
        const r = risk(e);
        return `<path class="edge" data-i="${i}" data-from="${esc(e.from)}" data-to="${esc(e.to)}" d="M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}" stroke="${COLOR[r]}" stroke-width="${r === 'crit' ? 2.6 : 2}"><title>${esc(e.categories.map(c => CAT_LABEL[c] || c).join(', '))}</title></path>`;
      }).join('')}
      ${nodes.map(n => { const p = pos[n.id]; if (!p) return ''; return `<g class="node ${n.unprotected || n.sinkKind === 'insecure' ? 'hot' : ''} ${n.child ? 'child' : ''}" data-id="${esc(n.id)}" transform="translate(${p.x},${p.y})" tabindex="0">
        <rect width="${NW}" height="${NH}" rx="12"/>
        <circle cx="16" cy="${NH / 2}" r="4" fill="${n.type === 'source' ? '#8b9cff' : n.type === 'store' ? (n.unprotected ? '#fb7185' : '#2dd4bf') : (n.sinkKind === 'insecure' ? '#fb7185' : '#fb923c')}"/>
        <text x="30" y="20" font-weight="600">${esc(trunc(n.label, 30))}</text>
        <text class="sub" x="30" y="36">${esc(trunc(sub(n), 38))}</text>
        <title>${esc(n.label)}${n.categories ? '\n' + esc(n.categories.map(c => CAT_LABEL[c] || c).join(', ')) : ''}</title></g>`; }).join('')}
    </svg>`;

    const crit = edges.filter(e => risk(e) === 'crit').length;
    el.innerHTML = String(html`
    <div class="stack">
      <div class="card pad row wrap" style="gap:18px">
        <div><div class="eyebrow">Sources</div><b style="font-size:20px">${cols.source.length}</b></div>
        <div><div class="eyebrow">Stores</div><b style="font-size:20px">${cols.store.length}</b></div>
        <div><div class="eyebrow">Destinations</div><b style="font-size:20px">${cols.sink.length}</b></div>
        <div><div class="eyebrow">Risky flows</div><b style="font-size:20px;color:var(--crit)">${crit}</b></div>
        <div class="spacer"></div>
        <div class="map-legend"><span><i style="background:#fb7185"></i>high-risk or illegal flow</span><span><i style="background:#fb923c"></i>leaves the system</span><span><i style="background:#8b9cff"></i>internal</span><span><i style="background:#facc15"></i>children's data (outline)</span></div>
      </div>
      <div class="card pad map-wrap">${edges.length ? raw(svg) : html`<div class="empty">No personal-data flows detected.</div>`}</div>
      <p class="muted" style="margin:0;font-size:13px">Built automatically from API routes, schema files, log statements, SDK calls and outbound HTTP calls. Hover a box to trace its flows.</p>
    </div>`);

    const s = el.querySelector('svg.map');
    if (!s) return;
    const focus = id => {
      s.classList.add('focus');
      // Walk downstream and upstream from the hovered node.
      const walk = (start, dir) => {
        const seen = new Set([start]), q = [start];
        while (q.length) { const n = q.shift(); for (const e of edges) { const [a, b] = dir ? [e.from, e.to] : [e.to, e.from]; if (a === n && !seen.has(b)) { seen.add(b); q.push(b); } } }
        return seen;
      };
      const on = new Set([...walk(id, true), ...walk(id, false)]);
      s.querySelectorAll('.node').forEach(g => g.classList.toggle('on', on.has(g.dataset.id)));
      s.querySelectorAll('path.edge').forEach(p => p.classList.toggle('on', on.has(p.dataset.from) && on.has(p.dataset.to)));
    };
    const clear = () => { s.classList.remove('focus'); s.querySelectorAll('.on').forEach(x => x.classList.remove('on')); };
    s.querySelectorAll('.node').forEach(g => { g.addEventListener('mouseenter', () => focus(g.dataset.id)); g.addEventListener('focus', () => focus(g.dataset.id)); g.addEventListener('mouseleave', clear); g.addEventListener('blur', clear); });
  };
  draw();
  const onView = () => draw();
  document.addEventListener('niyam:view', onView);
  return { destroy() { document.removeEventListener('niyam:view', onView); } };
}
