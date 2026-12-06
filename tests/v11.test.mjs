// Unit tests for v1.1: signed Merkle evidence, GraphRAG, MCP server, passkey-free auth helpers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { Signer, leafHash, merkleRoot, inclusionPath, verifyInclusion, verifySth } from '../src/core/attest.js';
import { Ledger, verifyEntries } from '../src/core/ledger.js';
import { openDb } from '../src/core/db.js';
import { scanLocal, pack } from '../src/core/local.js';
import { buildGraph } from '../src/graph/kg.js';
import { GraphRAG, answer, tokenize } from '../src/graph/graphrag.js';
import { handle } from '../src/mcp/server.js';
import { lockout } from '../src/core/auth.js';

const SAMPLE = join(dirname(fileURLToPath(import.meta.url)), '..', 'samples', 'tinytutor');
const h = s => createHash('sha256').update(s).digest('hex');

test('Merkle inclusion proofs verify for every leaf and every tree size (RFC 9162)', () => {
  for (let n = 1; n <= 17; n++) {
    const leaves = Array.from({ length: n }, (_, i) => leafHash(h(`e${i}`)));
    const root = merkleRoot(leaves).toString('hex');
    for (let i = 0; i < n; i++) {
      const path = inclusionPath(i, leaves).map(b => b.toString('hex'));
      assert.ok(verifyInclusion(leaves[i], i, n, path, root), `n=${n} i=${i}`);
      if (n > 1) assert.ok(!verifyInclusion(leafHash(h('forged')), i, n, path, root), 'forged leaf rejected');
    }
  }
});

test('Ed25519 signed tree heads: valid, and invalid after any change', () => {
  const s = new Signer();
  const sth = s.signTree(3, 'ab'.repeat(32));
  assert.ok(verifySth(sth, s.publicPem));
  assert.ok(!verifySth({ ...sth, size: 4 }, s.publicPem));
  assert.ok(!verifySth(sth, new Signer().publicPem), 'other key rejected');
});

test('ledger: recomputing the whole chain is still caught by the signature', () => {
  const db = openDb(':memory:');
  const led = new Ledger(db, new Signer());
  for (let i = 0; i < 6; i++) led.append('scan.completed', { projectId: 1, score: 20 + i }, 'system');
  assert.equal(led.verify().ok, true);
  const rows = led.rows();
  // Insider rewrites entry 2 AND recomputes every hash after it: chain looks perfect...
  rows[1].payload = '{"projectId":1,"score":99}';
  const { entryHash } = { entryHash: r => createHash('sha256').update([r.seq, r.ts, r.actor, r.type, r.payload, r.prev_hash].join('\n')).digest('hex') };
  let prev = rows[0].hash;
  for (const r of rows.slice(1)) { r.prev_hash = prev; r.hash = entryHash(r); prev = r.hash; }
  const v = verifyEntries(rows, { checkpoints: led.checkpoints(), publicPem: led.signer.publicPem });
  assert.equal(v.brokenAt, undefined, 'hash chain alone is fooled');
  assert.equal(v.ok, false, 'but the signed Merkle root is not');
  assert.equal(v.signed.firstBadCheckpoint, 2, 'and it pinpoints the first altered entry');
});

test('GraphRAG: graph links law to code; retrieval follows graph hops', async () => {
  const { view } = await scanLocal(SAMPLE);
  const g = buildGraph(pack(), view);
  const st = g.stats();
  assert.ok(st.byType.Finding >= 15 && st.byType.Field >= 10 && st.byType.Law >= 20);
  const p = g.path('tbl:students', 'law:S9(1)');
  assert.ok(p && p.length <= 6, 'children table reaches the parental-consent section');
  const a = await answer(new GraphRAG(g), "Can we send kids' data to Mixpanel?", { projectName: 'tinytutor' });
  assert.ok(a.citations.some(c => c.startsWith('S9')), a.citations.join());
  assert.ok(a.findings.some(f => /Mixpanel/.test(f.title)));
  assert.ok(a.paths.length > 0);
  assert.deepEqual(tokenize('Students_Aadhaar-number'), ['student', 'aadhaar', 'number']);
});

test('GraphRAG: an LLM may only cite retrieved law; bad citations are dropped', async () => {
  const g = buildGraph(pack(), null);
  const llm = { id: 'fake', chat: async () => ({ answer: 'Report within 72 hours.', actions: [], citations: ['R7', 'S999', 'S2'] }) };
  const a = await answer(new GraphRAG(g), 'breach report within 72 hours', { llm });
  assert.ok(a.citations.includes('R7'));
  assert.ok(!a.citations.includes('S999'), 'invented section removed');
  assert.equal(a.by, 'graph-rag + fake');
  const broken = { id: 'down', chat: async () => { throw new Error('offline'); } };
  assert.match((await answer(new GraphRAG(g), 'breach report', { llm: broken })).by, /offline/);
});

test('MCP server: initialize, list tools, call tools (JSON-RPC 2.0)', async () => {
  const init = await handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.equal(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  const tools = (await handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' })).result.tools.map(t => t.name);
  assert.deepEqual(tools, ['dpdp_scan', 'dpdp_fix_preview', 'dpdp_ask', 'dpdp_section']);
  const scan = (await handle({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'dpdp_scan', arguments: { path: SAMPLE } } })).result;
  assert.ok(scan.structuredContent.findings.length > 10);
  const id = scan.structuredContent.findings.find(f => f.ruleId === 'NIYAM-SEC-03').id;
  const prev = (await handle({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'dpdp_fix_preview', arguments: { path: SAMPLE, finding_id: id } } })).result;
  assert.match(prev.content[0].text, /^[-+].*mask/m, 'returns a diff');
  const bad = (await handle({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'dpdp_section', arguments: { id: 'S999' } } })).result;
  assert.equal(bad.isError, true);
  assert.equal((await handle({ jsonrpc: '2.0', id: 6, method: 'nope' })).error.code, -32601);
});

test('per-account lockout', () => {
  const l = lockout({ max: 3, lockMs: 60_000 });
  for (let i = 0; i < 3; i++) l.fail('a');
  assert.ok(l.locked('a'));
  assert.ok(!l.locked('b'));
});