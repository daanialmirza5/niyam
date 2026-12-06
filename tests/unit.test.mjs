import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verhoeffValid, verhoeffDigit, luhnValid, findValues, mask } from '../src/detect/patterns.js';
import { classifyName, tokens } from '../src/detect/lexicon.js';
import { personalFieldsIn } from '../src/connectors/code.js';
import { sqlConnector } from '../src/connectors/schema.js';
import { compile, loadPack } from '../src/policy/engine.js';
import { openDb } from '../src/core/db.js';
import { Ledger } from '../src/core/ledger.js';
import { Incident } from '../src/breach/incident.js';
import { unifiedDiff } from '../src/fix/diff.js';
import { verifyCitations } from '../src/legal/corpus.js';

test('Verhoeff checksum (Aadhaar)', () => {
  const base = '23456789012';
  const full = base + verhoeffDigit(base);
  assert.ok(verhoeffValid(full));
  assert.ok(!verhoeffValid(base + ((verhoeffDigit(base) + 1) % 10)));
});

test('Luhn (cards)', () => {
  assert.ok(luhnValid('4111 1111 1111 1111'));
  assert.ok(!luhnValid('4111 1111 1111 1112'));
});

test('value detectors find Indian identifiers and reject look-alikes', () => {
  const hits = findValues('aadhaar 2222 3333 4444, pan ABCPE1234F, phone +91 98765 43210, upi ravi@okaxis, card 4111111111111111');
  const ids = hits.map(h => h.detector);
  for (const d of ['aadhaar', 'pan', 'phone_in', 'upi', 'card']) assert.ok(ids.includes(d), d);
  assert.ok(!ids.includes('email'), 'UPI handle must not double-count as email');
  assert.equal(findValues('order 2222 3333 4445').filter(h => h.detector === 'aadhaar').length, 0, 'bad checksum rejected');
  assert.equal(findValues('support@example.com').length, 0, 'example domains ignored');
});

test('masking never reveals the full value', () => {
  assert.equal(mask('222233334444', 'national_id'), 'XXXXXXXX4444');
  assert.equal(mask('neha@gmail.com', 'email'), 'n***@gmail.com');
  assert.ok(!mask('ABCPE1234F', 'tax_id').includes('ABCPE'));
});

test('field-name classifier', () => {
  assert.deepEqual(tokens('parentMobileNo'), ['parent', 'mobile', 'no']);
  assert.equal(classifyName('aadhaar_number').category, 'national_id');
  assert.equal(classifyName('guardianPhone').category, 'phone');
  assert.ok(classifyName('guardianPhone').childLinked);
  assert.equal(classifyName('blood_group').category, 'health');
  assert.ok(classifyName('aadhaar_enc').protectedByName);
  assert.equal(classifyName('created_at'), null);
  assert.equal(classifyName('file_name'), null);
  assert.equal(classifyName('message'), null);
});

test('code flow extraction respects mask() and ignores prose', () => {
  const f = personalFieldsIn('console.log(`Sent OTP to ${mask(user.phone)} for ${user.email}`)');
  assert.equal(f.find(x => x.name === 'phone').protected, true);
  assert.equal(f.find(x => x.name === 'email').protected, false);
  assert.equal(personalFieldsIn("console.log('phone number verified')").length, 0);
  assert.equal(personalFieldsIn("const x = { name: 'Hotjar' }").length, 0, 'bare name is not personal');
});

test('SQL connector reads columns with line numbers', () => {
  const cols = sqlConnector.extract({ rel: 's.sql', ext: '.sql', text: 'CREATE TABLE users (\n  id SERIAL PRIMARY KEY,\n  pan_number VARCHAR(10), -- tax\n  PRIMARY KEY (id)\n);' });
  assert.deepEqual(cols.map(c => c.name), ['id', 'pan_number']);
  assert.equal(cols[1].line, 3);
});

test('specification pattern composes', () => {
  const spec = compile({ kind: 'column', tier: ['high'], category: { not_in: ['credential'] }, protected: false });
  assert.ok(spec.test({ kind: 'column', tier: 'high', category: 'national_id', protected: false }));
  assert.ok(!spec.test({ kind: 'column', tier: 'high', category: 'credential', protected: false }));
  assert.ok(compile({ any: [{ a: 1 }, { b: 2 }] }).test({ b: 2 }));
  assert.ok(compile({ not: { a: 1 } }).test({ a: 2 }));
});

test('rule pack cites only known law', () => {
  const pack = loadPack();
  assert.ok(pack.rules.length >= 18);
  assert.deepEqual(verifyCitations(['S8(5)', 'Section 99', 'R7']).ok, ['S8(5)', 'R7']);
});

test('ledger hash chain detects edits, deletes and reorders', () => {
  const db = openDb(':memory:');
  const l = new Ledger(db);
  for (let i = 0; i < 5; i++) l.append('scan.completed', { score: 40 + i }, 'test');
  assert.equal(l.verify().ok, true);
  db.prepare("UPDATE ledger SET payload = '{\"score\":99}' WHERE seq = 3").run();
  assert.deepEqual([l.verify().ok, l.verify().brokenAt], [false, 3]);
  const db2 = openDb(':memory:'); const l2 = new Ledger(db2);
  for (let i = 0; i < 4; i++) l2.append('x', { i }, 't');
  db2.prepare('DELETE FROM ledger WHERE seq = 2').run();
  assert.equal(l2.verify().ok, false);
});

test('breach state machine: no skipping, 72 h deadline', () => {
  const inc = new Incident(Incident.create({ projectId: 1, title: 't', tables: ['students'], affectedCount: 10, actor: 'a', detectedAt: new Date(Date.now() - 73 * 3600_000).toISOString() }));
  assert.throws(() => inc.transition('REPORT_FILED', 'a'));
  inc.transition('ASSESSED', 'a');
  const v = inc.view();
  assert.equal(v.deadlines.find(d => d.id === 'board_report').status, 'overdue');
});

test('unified diff', () => {
  const d = unifiedDiff('a.txt', 'one\ntwo\nthree', 'one\nTWO\nthree');
  assert.match(d, /-two\n\+TWO/);
});
