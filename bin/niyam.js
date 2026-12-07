#!/usr/bin/env node
// Niyam CLI: DPDP compliance-as-code.
//   niyam scan <path> [--fail-on critical|high|medium|none] [--json] [--sarif <file>]
//   niyam ask "<question>" [--path <repo>]
//   niyam verify <evidence-bundle.json>
//   niyam mcp            (Model Context Protocol server on stdio, for AI coding agents)
import dotenv from 'dotenv';
import { resolve } from 'node:path';
import { writeFileSync, readFileSync, existsSync, statSync } from 'node:fs';
import { makeClassifier } from '../src/ai/provider.js';
import { toSarif } from '../src/core/sarif.js';
import { sevRank } from '../src/policy/engine.js';
import { scanLocal, pack } from '../src/core/local.js';

dotenv.config({ quiet: true });
const args = process.argv.slice(2);
const cmd = args[0];
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i < 0 ? def : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const tty = process.stdout.isTTY && !opt('json', false);
const c = (code, s) => tty ? `\x1b[${code}m${s}\x1b[0m` : s;
const SEV = { critical: s => c('31;1', s), high: s => c('33;1', s), medium: s => c('33', s), low: s => c('2', s) };
const isDir = p => existsSync(p) && statSync(p).isDirectory();

const HELP = `Niyam - DPDP compliance-as-code

Usage:
  niyam scan <path> [--fail-on critical|high|medium|none] [--json] [--sarif <file>]
  niyam ask "<question>" [--path <repo>]     GraphRAG answer with verified DPDP citations
  niyam verify <bundle.json>                 offline check of an exported evidence bundle
  niyam mcp                                  MCP server (stdio) for Claude Code, Cursor, Copilot

Options:
  --fail-on   exit 1 if any finding is at or above this severity (default: high)
  --json      print the full machine-readable report
  --sarif     also write SARIF 2.1.0 for GitHub code scanning
Environment:
  AI_PROVIDER=groq|gemini|openrouter|ollama, AI_API_KEY=...  (optional; names only are sent)`;

if (cmd === 'mcp') {
  const { startMcp } = await import('../src/mcp/server.js');
  startMcp();
  process.stderr.write('niyam MCP server ready on stdio\n');
} else if (cmd === 'verify' && args[1]) {
  await verifyCmd(resolve(args[1]));
} else if (cmd === 'ask' && args[1]) {
  await askCmd(args[1]);
} else if (cmd === 'scan' && args[1]) {
  await scanCmd(resolve(args[1]));
} else {
  console.log(HELP);
  process.exit(cmd && cmd !== 'help' && cmd !== '--help' ? 2 : 0);
}

async function scanCmd(root) {
  if (!isDir(root)) { console.error(`Not a folder: ${root}`); process.exit(2); }
  const failOn = String(opt('fail-on', 'high'));
  const { view, result, findings } = await scanLocal(root, { classifier: makeClassifier(), onProgress: m => { if (tty) process.stderr.write(c('2', `  · ${m.message}\n`)); } });
  const sc = view.score;
  const sarifPath = opt('sarif', null);
  if (sarifPath) writeFileSync(resolve(String(sarifPath)), JSON.stringify(toSarif(findings, pack(), result), null, 2));
  if (opt('json', false)) {
    console.log(JSON.stringify({ score: sc, stats: result.stats, facts: result.facts, findings }, null, 2));
  } else {
    const bar = n => c(n < 40 ? '31' : n < 70 ? '33' : '32', '█'.repeat(Math.round(n / 5)).padEnd(20, '░'));
    console.log(`\n${c('1', 'Niyam DPDP scan')}  ${c('2', root)}`);
    console.log(`Readiness  ${bar(sc.overall)}  ${c('1', sc.overall + '%')}   ${result.stats.files} files · ${result.stats.personalFields} personal-data fields · ${result.stats.ms} ms\n`);
    for (const o of sc.obligations.filter(o => o.applicable)) console.log(`  ${o.label.padEnd(28)} ${bar(o.score)} ${String(o.score).padStart(3)}`);
    console.log('');
    for (const f of findings) {
      console.log(`${SEV[f.severity](f.severity.toUpperCase().padEnd(8))} ${f.title}`);
      console.log(c('2', `         ${f.file ? `${f.file}:${f.line}` : 'repository'} · ${f.ruleId} · DPDP ${f.citations.join(', ')}`));
    }
    if (sarifPath) console.log(c('2', `\nSARIF written to ${sarifPath}`));
  }
  const threshold = failOn === 'none' ? Infinity : sevRank(failOn);
  const blocking = findings.filter(f => sevRank(f.severity) >= threshold);
  if (!opt('json', false)) console.log(blocking.length ? `\n${c('31;1', '✗ Gate failed')}: ${blocking.length} finding(s) at or above "${failOn}".` : `\n${c('32;1', '✓ Gate passed')} (fail-on: ${failOn}).`);
  process.exit(blocking.length ? 1 : 0);
}

async function askCmd(question) {
  const { buildGraph } = await import('../src/graph/kg.js');
  const { GraphRAG, answer } = await import('../src/graph/graphrag.js');
  const p = opt('path', null);
  if (p && !isDir(resolve(String(p)))) { console.error(`Not a folder: ${p}`); process.exit(2); }
  const view = p ? (await scanLocal(resolve(String(p)))).view : null;
  const a = await answer(new GraphRAG(buildGraph(pack(), view)), question, { llm: makeClassifier().primary, projectName: view?.project.name });
  if (opt('json', false)) { console.log(JSON.stringify(a, null, 2)); return; }
  console.log(`\n${a.summary}\n`);
  if (a.actions.length) console.log(`${c('1', 'Next steps')}\n${a.actions.map(s => `  - ${s}`).join('\n')}\n`);
  for (const f of a.findings.slice(0, 4)) console.log(`  ${SEV[f.severity](f.severity.padEnd(8))} ${f.title} ${c('2', f.file ? `${f.file}:${f.line}` : '')}`);
  console.log(c('2', `\nCitations: ${a.citations.join(', ') || 'none'} · ${a.by} · ${a.retrieved} graph nodes · ${a.ms} ms`));
}

async function verifyCmd(file) {
  const { verifyEntries } = await import('../src/core/ledger.js');
  let b;
  try { b = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { console.error(`Cannot read bundle: ${e.message}`); process.exit(2); }
  if (!Array.isArray(b.entries)) { console.error('Not a Niyam evidence bundle'); process.exit(2); }
  const r = verifyEntries(b.entries, { checkpoints: b.checkpoints || [], publicPem: b.publicKey });
  const tick = (ok, s) => console.log(`${ok ? c('32', '✓') : c('31', '✗')} ${s}`);
  console.log(`\n${c('1', 'Niyam evidence bundle')}  ${c('2', file)}`);
  tick(r.chainOk, `Hash chain: ${r.checked} entries${r.brokenAt ? ` (broken at #${r.brokenAt}: ${r.reason})` : ''}`);
  if (b.publicKey) {
    tick(r.signed.signatureValid, `Ed25519 signature on tree head (key ${r.signed.keyId}, ${r.signed.checkpoints} checkpoints${r.signed.badSignatures ? `, ${r.signed.badSignatures} bad` : ''})`);
    tick(r.signed.rootMatches, `Merkle root matches signed root (size ${r.signed.size})${r.signed.firstBadCheckpoint ? `; first mismatch at checkpoint ${r.signed.firstBadCheckpoint}` : ''}`);
  } else console.log(c('33', '! No public key in bundle: signatures not checked'));
  console.log(r.ok ? c('32;1', '\nEvidence intact.') : c('31;1', '\nEvidence has been altered.'));
  process.exit(r.ok ? 0 : 1);
}
