// Stateless local scan (used by the CLI and the MCP server). Produces the same
// shape as NiyamService.view() so the graph, RAG and fixes work identically.
import { scanRepo } from './scan.js';
import { loadPack, evaluate, score } from '../policy/engine.js';
import { autoFixable } from './service.js';
import { cite } from '../legal/corpus.js';
import { basename } from 'node:path';

let PACK;
export const pack = () => (PACK ||= loadPack());

export async function scanLocal(root, { classifier, onProgress } = {}) {
  const result = await scanRepo(root, { classifier, onProgress });
  const findings = evaluate(result, pack()).map(f => ({ ...f, status: 'open' }));
  const sc = score(findings, pack(), result.facts);
  const view = {
    project: { id: 0, name: basename(root), source_type: 'path' }, scanned: true, score: sc, stats: result.stats, facts: result.facts,
    findings: findings.map(f => ({ ...f, fixable: autoFixable(f, result.facts), citations: f.citations.map(cite).filter(Boolean) })),
    inventory: result.assets.map(a => ({ container: a.container, name: a.name, category: a.category, tier: a.tier, protected: a.protected, child: a.childContainer, file: a.file, line: a.line, by: a.by })),
    dataMap: result.dataMap, packVersion: pack().version,
  };
  return { view, result, findings };
}
