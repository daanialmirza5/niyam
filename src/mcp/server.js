// Model Context Protocol server (JSON-RPC 2.0 over stdio).
// Lets AI coding agents (Claude Code, Cursor, VS Code Copilot, Windsurf) check
// DPDP compliance while they write code: "is this change safe for Aadhaar data?"
// Read-only by design: tools scan and preview patches but never write files,
// so the agent's own permission prompts stay in control of any change.
import { resolve } from 'node:path';
import { existsSync, statSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { scanLocal, pack } from '../core/local.js';
import { buildGraph } from '../graph/kg.js';
import { GraphRAG, answer } from '../graph/graphrag.js';
import { planFix } from '../fix/fixes.js';
import { cite, CORPUS } from '../legal/corpus.js';
import { sevRank } from '../policy/engine.js';

const VERSION = '1.1.0';
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];

const dirOf = p => {
  const d = resolve(String(p || '.'));
  if (!existsSync(d) || !statSync(d).isDirectory()) throw new Error(`Not a folder: ${d}`);
  return d;
};
const text = (t, structured) => ({ content: [{ type: 'text', text: t }], ...(structured ? { structuredContent: structured } : {}) });

export const TOOLS = [
  {
    name: 'dpdp_scan',
    description: 'Scan a local repository for personal data (Aadhaar, PAN, UPI, phone, children\'s data...) and check it against India\'s DPDP Act 2023 and DPDP Rules 2025. Returns the readiness score and findings with law citations.',
    inputSchema: { type: 'object', properties: { path: { type: 'string', description: 'Folder to scan (default: current directory)' }, min_severity: { type: 'string', enum: ['critical', 'high', 'medium', 'low'] } } },
    async run({ path, min_severity = 'low' }) {
      const { view } = await scanLocal(dirOf(path));
      const fs = view.findings.filter(f => sevRank(f.severity) >= sevRank(min_severity));
      const lines = fs.map((f, i) => `${i + 1}. [${f.severity.toUpperCase()}] ${f.title} (${f.file ? `${f.file}:${f.line}` : 'repository'}; ${f.ruleId}; DPDP ${f.citations.map(c => c.id).join(', ')})`);
      return text(`DPDP readiness ${view.score.overall}% for ${view.project.name}: ${view.findings.length} findings, ${view.stats.personalFields} personal-data fields in ${view.stats.files} files.\n\n${lines.join('\n') || 'No findings at this severity.'}`,
        { score: view.score.overall, findings: fs.map(f => ({ id: f.id, ruleId: f.ruleId, severity: f.severity, title: f.title, file: f.file, line: f.line, citations: f.citations.map(c => c.id), fixable: f.fixable })) });
    },
  },
  {
    name: 'dpdp_fix_preview',
    description: 'Preview the patch Niyam would apply for one finding (unified diff). Does not modify files; apply it yourself after review.',
    inputSchema: { type: 'object', properties: { path: { type: 'string' }, finding_id: { type: 'string', description: 'Finding id from dpdp_scan' } }, required: ['finding_id'] },
    async run({ path, finding_id }) {
      const root = dirOf(path);
      const { findings, result } = await scanLocal(root);
      const f = findings.find(x => x.id === finding_id);
      if (!f) throw new Error('Finding not found; run dpdp_scan again');
      const plan = planFix(f, { root, scan: result });
      if (!plan?.changes?.length) return text(`No automatic fix for ${f.ruleId}. ${(plan?.notes || []).join(' ')}`);
      return text(`${plan.title}\n\n${plan.changes.map(c => c.diff).join('\n')}${plan.notes?.length ? `\nNotes: ${plan.notes.join(' ')}` : ''}`);
    },
  },
  {
    name: 'dpdp_ask',
    description: 'Ask a DPDP compliance question. Answers with GraphRAG over the DPDP Act/Rules knowledge graph, linked to findings in the given repository. Citations are verified against the legal corpus.',
    inputSchema: { type: 'object', properties: { question: { type: 'string' }, path: { type: 'string', description: 'Optional repository to ground the answer in' } }, required: ['question'] },
    async run({ question, path }) {
      const view = path ? (await scanLocal(dirOf(path))).view : null;
      const a = await answer(new GraphRAG(buildGraph(pack(), view)), question, { projectName: view?.project.name });
      return text(`${a.summary}\n\n${a.actions.length ? `Next steps:\n${a.actions.map(s => `- ${s}`).join('\n')}\n\n` : ''}Citations: ${a.citations.join(', ') || 'none'}`,
        { summary: a.summary, actions: a.actions, citations: a.citations });
    },
  },
  {
    name: 'dpdp_section',
    description: 'Look up a section of the DPDP Act (e.g. S8(5), S9) or DPDP Rules (e.g. R7) in plain English.',
    inputSchema: { type: 'object', properties: { id: { type: 'string', description: `One of: ${Object.keys(CORPUS).join(', ')}` } }, required: ['id'] },
    async run({ id }) {
      const c = cite(String(id).toUpperCase().replace(/\s/g, ''));
      if (!c) throw new Error(`Unknown section. Known: ${Object.keys(CORPUS).join(', ')}`);
      return text(`${c.id} ${c.title} (${c.source}): ${c.text}`);
    },
  },
];

export async function handle(msg) {
  const { id, method, params } = msg;
  const ok = result => ({ jsonrpc: '2.0', id, result });
  const fail = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
  if (id === undefined) return null; // notification (e.g. notifications/initialized)
  switch (method) {
    case 'initialize': {
      const v = PROTOCOLS.includes(params?.protocolVersion) ? params.protocolVersion : PROTOCOLS[0];
      return ok({ protocolVersion: v, capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'niyam', title: 'Niyam DPDP compliance', version: VERSION },
        instructions: 'Use dpdp_scan before committing code that touches personal data of Indian users. Cite DPDP sections from tool output only.' });
    }
    case 'ping': return ok({});
    case 'tools/list': return ok({ tools: TOOLS.map(({ run, ...t }) => t) });
    case 'tools/call': {
      const tool = TOOLS.find(t => t.name === params?.name);
      if (!tool) return fail(-32602, `Unknown tool: ${params?.name}`);
      try { return ok(await tool.run(params.arguments || {})); }
      catch (e) { return ok({ content: [{ type: 'text', text: `Error: ${e.message}` }], isError: true }); }
    }
    default: return fail(-32601, `Method not found: ${method}`);
  }
}

export function startMcp({ input = process.stdin, output = process.stdout } = {}) {
  const rl = createInterface({ input });
  rl.on('line', async line => {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch { output.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) + '\n'); return; }
    const res = await handle(msg);
    if (res) output.write(JSON.stringify(res) + '\n');
  });
  return rl;
}
