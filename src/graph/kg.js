// Compliance knowledge graph (property graph, Neo4j-compatible model).
// Links the law to your code:
//   (Law)<-[:GROUNDED_IN]-(Obligation)<-[:ENFORCES]-(Rule)<-[:VIOLATES]-(Finding)
//   (Finding)-[:AFFECTS]->(Field)-[:PART_OF]->(Table)-[:FLOWS_TO]->(Sink)
// It powers GraphRAG retrieval, blast-radius questions ("what does a leak of
// this table expose?") and exports to Neo4j as Cypher.
import { CORPUS } from '../legal/corpus.js';
import { CATEGORIES } from '../detect/lexicon.js';

export class KnowledgeGraph {
  constructor() { this.nodes = new Map(); this.edges = []; this.adj = new Map(); this.keys = new Set(); }
  node(id, type, label, props = {}) {
    if (!this.nodes.has(id)) { this.nodes.set(id, { id, type, label, props }); this.adj.set(id, []); }
    else Object.assign(this.nodes.get(id).props, props);
    return id;
  }
  edge(from, rel, to) {
    if (!this.nodes.has(from) || !this.nodes.has(to) || from === to) return;
    const k = `${from}|${rel}|${to}`;
    if (this.keys.has(k)) return;
    this.keys.add(k);
    const e = { from, rel, to };
    this.edges.push(e);
    this.adj.get(from).push({ e, other: to, dir: 'out' });
    this.adj.get(to).push({ e, other: from, dir: 'in' });
  }
  neighbors(id) { return this.adj.get(id) || []; }
  // Breadth-first k-hop expansion with per-hop decay.
  expand(seeds, { hops = 2, decay = 0.5, skipTypes = [] } = {}) {
    const score = new Map(seeds.map(([id, s]) => [id, s]));
    let frontier = seeds;
    for (let h = 0; h < hops; h++) {
      const next = [];
      for (const [id, s] of frontier) for (const { other } of this.neighbors(id)) {
        if (skipTypes.includes(this.nodes.get(other).type)) continue;
        const v = s * decay;
        if (v > (score.get(other) || 0)) { score.set(other, v); next.push([other, v]); }
      }
      frontier = next;
    }
    return score;
  }
  // Shortest path (unweighted BFS) between two nodes, as a node-id list.
  path(a, b, maxDepth = 6) {
    const prev = new Map([[a, null]]);
    let q = [a];
    for (let d = 0; d < maxDepth && q.length; d++) {
      const nq = [];
      for (const id of q) for (const { other } of this.neighbors(id)) {
        if (prev.has(other)) continue;
        prev.set(other, id);
        if (other === b) { const out = [b]; let c = id; while (c) { out.unshift(c); c = prev.get(c); } return out; }
        nq.push(other);
      }
      q = nq;
    }
    return null;
  }
  subgraph(ids) {
    const set = new Set(ids);
    return { nodes: [...set].map(id => this.nodes.get(id)).filter(Boolean), edges: this.edges.filter(e => set.has(e.from) && set.has(e.to)) };
  }
  stats() {
    const byType = {};
    for (const n of this.nodes.values()) byType[n.type] = (byType[n.type] || 0) + 1;
    return { nodes: this.nodes.size, edges: this.edges.length, byType };
  }
  toJSON() { return { nodes: [...this.nodes.values()], edges: this.edges }; }
  // Neo4j import script (paste into Neo4j Browser or pipe to cypher-shell).
  toCypher() {
    const q = v => `'${String(v).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, ' ')}'`;
    const props = n => {
      const kv = { id: n.id, label: n.label, ...Object.fromEntries(Object.entries(n.props).filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v))) };
      return `{${Object.entries(kv).map(([k, v]) => `${k}: ${typeof v === 'string' ? q(v) : v}`).join(', ')}}`;
    };
    const lines = ['// Niyam compliance knowledge graph. Import: cypher-shell -f niyam-graph.cypher',
      'CREATE CONSTRAINT niyam_id IF NOT EXISTS FOR (n:Niyam) REQUIRE n.id IS UNIQUE;'];
    for (const n of this.nodes.values()) lines.push(`MERGE (n:Niyam:${n.type} {id: ${q(n.id)}}) SET n += ${props(n)};`);
    for (const e of this.edges) lines.push(`MATCH (a:Niyam {id: ${q(e.from)}}), (b:Niyam {id: ${q(e.to)}}) MERGE (a)-[:${e.rel}]->(b);`);
    return lines.join('\n') + '\n';
  }
}

const SINK_LABEL = { log: 'Logs', insecure: 'Plain HTTP' };

// Build the graph for one project view (output of NiyamService.view()).
export function buildGraph(pack, view) {
  const g = new KnowledgeGraph();
  for (const [id, c] of Object.entries(CORPUS)) g.node(`law:${id}`, 'Law', `${id} ${c.title}`, { section: id, source: c.source, text: c.text });
  for (const [id, ob] of Object.entries(pack.obligations)) {
    g.node(`ob:${id}`, 'Obligation', ob.label, { weight: ob.weight });
    for (const c of ob.cite || []) g.edge(`ob:${id}`, 'GROUNDED_IN', `law:${c}`);
  }
  for (const r of pack.rules) {
    g.node(`rule:${r.id}`, 'Rule', r.id, { title: r.title, severity: r.severity, why: r.why || '', steps: (r.steps || []).join(' | ') });
    g.edge(`rule:${r.id}`, 'ENFORCES', `ob:${r.obligation}`);
    for (const c of r.cite || []) g.edge(`rule:${r.id}`, 'CITES', `law:${c}`);
  }
  if (!view?.scanned) return g;

  const proj = g.node(`proj:${view.project.id}`, 'Project', view.project.name, { score: view.score.overall });
  for (const a of view.inventory || []) {
    const t = g.node(`tbl:${a.container}`, 'Table', a.container, { child: !!a.child });
    g.edge(proj, 'CONTAINS', t);
    const f = g.node(`fld:${a.container}.${a.name}`, 'Field', `${a.container}.${a.name}`, { category: a.category, tier: a.tier, protected: !!a.protected, file: a.file, line: a.line });
    g.edge(f, 'PART_OF', t);
    if (CATEGORIES[a.category]) { g.node(`cat:${a.category}`, 'Category', CATEGORIES[a.category].label || a.category, { tier: CATEGORIES[a.category].tier }); g.edge(f, 'IS_A', `cat:${a.category}`); }
    if (a.file) { g.node(`file:${a.file}`, 'File', a.file); g.edge(t, 'DEFINED_IN', `file:${a.file}`); }
  }
  // Data map: routes -> tables -> sinks.
  const idOf = n => n.type === 'store' ? `tbl:${n.label}` : n.type === 'sink' ? `sink:${n.id}` : `route:${n.id}`;
  for (const n of view.dataMap?.nodes || []) {
    if (n.type === 'store') g.node(idOf(n), 'Table', n.label, { child: !!n.child });
    else if (n.type === 'sink') g.node(idOf(n), 'Sink', n.label, { kind: n.sinkKind || '' });
    else g.node(idOf(n), 'Route', n.label, { file: n.file || '' });
  }
  const byId = new Map((view.dataMap?.nodes || []).map(n => [n.id, n]));
  for (const e of view.dataMap?.edges || []) {
    const a = byId.get(e.from), b = byId.get(e.to);
    if (!a || !b) continue;
    g.edge(idOf(a), b.type === 'sink' ? 'FLOWS_TO' : 'WRITES', idOf(b));
  }
  for (const f of view.findings || []) {
    const id = g.node(`fd:${f.id}`, 'Finding', f.title, { severity: f.severity, status: f.status, rule: f.ruleId, file: f.file || '', line: f.line || 0, obligation: f.obligation });
    g.edge(id, 'VIOLATES', `rule:${f.ruleId}`);
    if (f.file) { g.node(`file:${f.file}`, 'File', f.file); g.edge(id, 'IN_FILE', `file:${f.file}`); }
    for (const it of f.detail?.items || []) {
      if (it.container && it.name) g.edge(id, 'AFFECTS', `fld:${it.container}.${it.name}`);
      else if (it.container) g.edge(id, 'AFFECTS', `tbl:${it.container}`);
      if (it.vendor) g.edge(id, 'AFFECTS', `sink:s:${it.vendor}`);
      if (it.kind === 'log') g.edge(id, 'AFFECTS', 'sink:s:logs');
      for (const fl of it.fields || []) for (const a of view.inventory || []) if (a.name === fl.name) g.edge(id, 'AFFECTS', `fld:${a.container}.${a.name}`);
    }
  }
  return g;
}

export const sinkLabel = k => SINK_LABEL[k] || k;
