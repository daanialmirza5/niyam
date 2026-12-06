// Niyam benchmark: detection quality and scan throughput.
// Writes bench/RESULTS.md. Run: npm run bench
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { classifyName } from '../src/detect/lexicon.js';
import { findValues, verhoeffDigit, luhnValid } from '../src/detect/patterns.js';
import { scanRepo } from '../src/core/scan.js';
import { loadPack, evaluate } from '../src/policy/engine.js';
import { FIELD_LABELS } from './fields.js';

const pct = x => `${(x * 100).toFixed(1)}%`;
const rnd = n => Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join('');
const lines = [];

// ---------- 1. field-name classification ----------
{
  let tp = 0, fp = 0, fn = 0, tn = 0, catOk = 0;
  const errors = [];
  for (const [name, truth] of FIELD_LABELS) {
    const g = classifyName(name);
    const pred = g && g.category !== 'child_context' && g.confidence >= 0.6 ? g.category : null;
    if (truth && pred) { tp++; if (pred === truth) catOk++; else errors.push(`${name}: ${pred} (expected ${truth})`); }
    else if (!truth && pred) { fp++; errors.push(`${name}: ${pred} (expected not personal)`); }
    else if (truth && !pred) { fn++; errors.push(`${name}: missed (expected ${truth})`); }
    else tn++;
  }
  const P = tp / (tp + fp), R = tp / (tp + fn);
  lines.push('## 1. Field-name classifier (lexicon only, no AI)', '',
    `Labelled set: **${FIELD_LABELS.length} field names** in snake_case, camelCase and abbreviated forms (${FIELD_LABELS.filter(x => x[1]).length} personal, ${FIELD_LABELS.filter(x => !x[1]).length} not personal).`, '',
    '| Metric | Value |', '|---|---|',
    `| Precision (personal vs not) | ${pct(P)} |`, `| Recall (personal vs not) | ${pct(R)} |`, `| F1 | ${pct(2 * P * R / (P + R))} |`,
    `| Category accuracy on true positives | ${pct(catOk / tp)} |`, '',
    errors.length ? `Misclassified (${errors.length}): ${errors.map(e => '`' + e + '`').join(', ')}` : 'No misclassifications.', '',
    '> Caveat: this set was written by the team alongside the lexicon, so it works as a regression test rather than an unbiased estimate. A held-out set mined from public Indian open-source schemas is the next benchmark.', '');
}

// ---------- 2. value detectors ----------
{
  const N = 2000;
  const gen = {
    aadhaar: () => { const b = String(2 + Math.floor(Math.random() * 8)) + rnd(10); const v = b + verhoeffDigit(b); return `${v.slice(0, 4)} ${v.slice(4, 8)} ${v.slice(8)}`; },
    pan: () => { const L = () => String.fromCharCode(65 + Math.floor(Math.random() * 26)); return L() + L() + L() + 'P' + L() + rnd(4) + L(); },
    card: () => { let s; do { s = '4' + rnd(15); } while (!luhnValid(s)); return s; },
    phone_in: () => `+91 ${6 + Math.floor(Math.random() * 4)}${rnd(4)} ${rnd(5)}`,
    upi: () => `user${rnd(3)}@okaxis`,
  };
  const neg = [
    () => `order id ${rnd(12)}`, () => `timestamp ${Date.now() - Math.floor(Math.random() * 1e10)}`, () => `invoice INV${rnd(8)}`,
    () => `version 1.${rnd(2)}.${rnd(2)}`, () => `amount ${rnd(5)}.${rnd(2)}`, () => `sku ${rnd(6)}-${rnd(4)}`, () => `uuid ${crypto.randomUUID()}`,
    () => `build ${rnd(10)}`, () => `pincode ${rnd(6)}`, () => `ref ${rnd(16)}`,
  ];
  lines.push('## 2. Value detectors', '', `${N} synthetic positives per detector, and ${N * 5} realistic non-personal strings (order ids, timestamps, UUIDs, amounts, build numbers, 16-digit references).`, '',
    '| Detector | Recall | False positives on look-alikes | Note |', '|---|---|---|---|');
  const negs = Array.from({ length: N * 5 }, (_, i) => neg[i % neg.length]());
  for (const [id, g] of Object.entries(gen)) {
    let hit = 0;
    for (let i = 0; i < N; i++) if (findValues(`value: ${g()}`).some(h => h.detector === id)) hit++;
    const fpN = negs.filter(s => findValues(s).some(h => h.detector === id)).length;
    const note = { aadhaar: 'Verhoeff checksum: a random 12-digit number passes 1 time in 10, so context rules decide severity', card: 'Luhn checksum + issuer prefix', pan: 'structure incl. 4th-character entity type', phone_in: 'Indian mobile ranges 6-9', upi: 'known PSP handles' }[id];
    lines.push(`| ${id} | ${pct(hit / N)} | ${fpN} / ${negs.length} (${pct(fpN / negs.length)}) | ${note} |`);
  }
  lines.push('');
}

// ---------- 3. throughput ----------
{
  const dir = join(tmpdir(), `niyam-bench-${Date.now()}`);
  const FILES = 1000;
  mkdirSync(join(dir, 'src'), { recursive: true }); mkdirSync(join(dir, 'db'), { recursive: true });
  let total = 0;
  for (let i = 0; i < FILES; i++) {
    const body = [];
    body.push(`import { db } from '../db.js';`, `router.post('/api/r${i}', async (req, res) => {`);
    for (let k = 0; k < 95; k++) body.push(k % 30 === 0 ? `  logger.info(\`user \${user.id} updated \${user.phone}\`);` : `  const v${k} = await db.query('SELECT id, title FROM items WHERE id = $1', [req.params.id]); // ${rnd(6)}`);
    body.push('});');
    total += body.length;
    writeFileSync(join(dir, 'src', `f${i}.js`), body.join('\n'));
  }
  writeFileSync(join(dir, 'db', 'schema.sql'), Array.from({ length: 50 }, (_, t) => `CREATE TABLE t${t} (\n id SERIAL,\n email TEXT,\n phone TEXT,\n aadhaar_number TEXT,\n note TEXT\n);`).join('\n'));
  const runs = [];
  for (let r = 0; r < 3; r++) { const t = performance.now(); const s = await scanRepo(dir, {}); evaluate(s, loadPack()); runs.push(performance.now() - t); }
  rmSync(dir, { recursive: true, force: true });
  const best = Math.min(...runs);
  lines.push('## 3. Throughput', '', `Synthetic repository: ${FILES} source files + a 50-table schema, **${total.toLocaleString('en-IN')} lines**. Full pipeline (discover, classify, detect, policy). Best of 3 runs on a laptop, offline mode.`, '',
    '| Runs (ms) | Best | Lines per second |', '|---|---|---|', `| ${runs.map(x => Math.round(x)).join(', ')} | ${Math.round(best)} ms | ${Math.round(total / best * 1000).toLocaleString('en-IN')} |`, '');
}

const out = ['# Niyam benchmark results', '', `Generated ${new Date().toISOString()} · Node ${process.version}`, '', ...lines].join('\n');
writeFileSync(new URL('./RESULTS.md', import.meta.url), out);
console.log(out);
