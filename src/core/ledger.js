// Evidence ledger (event sourcing + SHA-256 hash chain + signed Merkle checkpoints).
// Every domain event is appended with the hash of the previous entry, so any
// edit, deletion or reordering breaks the chain at a precise sequence number.
// After each append the Merkle root of all entries is signed with Ed25519
// (a Signed Tree Head), so even a full recomputation of the chain is caught.
import { createHash } from 'node:crypto';
import { leafHash, merkleRoot, inclusionPath, verifyInclusion, verifySth } from './attest.js';

const GENESIS = '0'.repeat(64);

export function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}

export function entryHash({ seq, ts, actor, type, payload, prev_hash }) {
  return createHash('sha256').update([seq, ts, actor, type, payload, prev_hash].join('\n')).digest('hex');
}

// Pure verification, shared by the server and the offline CLI verifier.
export function verifyEntries(rows, { checkpoints = [], publicPem } = {}) {
  let prev = GENESIS, expectSeq = 1, chain = { ok: true };
  for (const r of rows) {
    if (r.seq !== expectSeq) { chain = { ok: false, brokenAt: r.seq, reason: `sequence gap: expected ${expectSeq}` }; break; }
    if (r.prev_hash !== prev) { chain = { ok: false, brokenAt: r.seq, reason: 'previous-hash link broken' }; break; }
    if (entryHash(r) !== r.hash) { chain = { ok: false, brokenAt: r.seq, reason: 'entry content was modified' }; break; }
    prev = r.hash; expectSeq++;
  }
  // Leaves are recomputed from content, so an edit changes the Merkle root.
  const leaves = rows.map(r => leafHash(entryHash(r)));
  const cps = checkpoints.filter(c => c.size <= rows.length).sort((a, b) => a.size - b.size);
  const latest = cps[cps.length - 1];
  let signed = { ok: false, reason: 'no signed checkpoint yet' };
  if (latest && publicPem) {
    const rootNow = (n) => merkleRoot(leaves.slice(0, n)).toString('hex');
    const signatureValid = verifySth(latest, publicPem);
    const rootMatches = rootNow(latest.size) === latest.root;
    let firstBadCheckpoint = null;
    if (!rootMatches) {
      // Monotonic: once a tampered entry is inside a tree, every later root differs.
      let lo = 0, hi = cps.length - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (rootNow(cps[mid].size) === cps[mid].root) lo = mid + 1; else hi = mid; }
      firstBadCheckpoint = cps[lo].size;
    }
    const badSigs = cps.filter(c => !verifySth(c, publicPem)).length;
    signed = { ok: signatureValid && rootMatches && !badSigs, signatureValid, rootMatches, badSignatures: badSigs, firstBadCheckpoint,
      keyId: latest.keyId, size: latest.size, root: latest.root, ts: latest.ts, checkpoints: cps.length,
      unsignedTail: rows.length - latest.size };
  }
  // ok must come last: the chain result alone must never mask a signature failure.
  return { checked: rows.length, head: prev, ...chain, signed, chainOk: chain.ok, ok: chain.ok && (signed.ok || !publicPem) };
}

export class Ledger {
  constructor(db, signer = null) {
    this.db = db; this.signer = signer;
    db.exec(`CREATE TABLE IF NOT EXISTS checkpoints (size INTEGER PRIMARY KEY, root TEXT NOT NULL, ts TEXT NOT NULL, key_id TEXT NOT NULL, sig TEXT NOT NULL)`);
    this.leaves = null; // cache of leaf hashes for fast checkpointing
  }
  head() { return this.db.prepare('SELECT * FROM ledger ORDER BY seq DESC LIMIT 1').get(); }
  rows() { return this.db.prepare('SELECT * FROM ledger ORDER BY seq').all(); }
  append(type, payload, actor = 'system') {
    const prev = this.head();
    const e = { seq: (prev?.seq || 0) + 1, ts: new Date().toISOString(), actor, type, payload: canonical(payload), prev_hash: prev?.hash || GENESIS };
    e.hash = entryHash(e);
    this.db.prepare('INSERT INTO ledger (seq, ts, actor, type, payload, prev_hash, hash) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(e.seq, e.ts, e.actor, e.type, e.payload, e.prev_hash, e.hash);
    this.checkpoint(e);
    return e;
  }
  checkpoint(e) {
    if (!this.signer) return null;
    if (!this.leaves || this.leaves.length !== e.seq - 1) this.leaves = this.rows().slice(0, e.seq - 1).map(r => leafHash(r.hash));
    this.leaves.push(leafHash(e.hash));
    const sth = this.signer.signTree(this.leaves.length, merkleRoot(this.leaves).toString('hex'));
    this.db.prepare('INSERT OR REPLACE INTO checkpoints (size, root, ts, key_id, sig) VALUES (?, ?, ?, ?, ?)').run(sth.size, sth.root, sth.ts, sth.keyId, sth.sig);
    return sth;
  }
  checkpoints() { return this.db.prepare('SELECT size, root, ts, key_id AS keyId, sig FROM checkpoints ORDER BY size').all(); }
  latestSth() { return this.db.prepare('SELECT size, root, ts, key_id AS keyId, sig FROM checkpoints ORDER BY size DESC LIMIT 1').get() || null; }
  list({ limit = 200, type } = {}) {
    const rows = type
      ? this.db.prepare('SELECT * FROM ledger WHERE type LIKE ? ORDER BY seq DESC LIMIT ?').all(`${type}%`, limit)
      : this.db.prepare('SELECT * FROM ledger ORDER BY seq DESC LIMIT ?').all(limit);
    return rows.map(r => ({ ...r, payload: safeParse(r.payload) }));
  }
  count() { return this.db.prepare('SELECT COUNT(*) AS n FROM ledger').get().n; }
  verify() {
    this.leaves = null;
    return verifyEntries(this.rows(), { checkpoints: this.checkpoints(), publicPem: this.signer?.publicPem });
  }
  // Inclusion proof for one entry against the latest signed tree head.
  proof(seq) {
    const sth = this.latestSth();
    const rows = this.rows();
    const i = rows.findIndex(r => r.seq === Number(seq));
    if (!sth || i < 0 || i >= sth.size) return null;
    const leaves = rows.slice(0, sth.size).map(r => leafHash(entryHash(r)));
    const path = inclusionPath(i, leaves).map(b => b.toString('hex'));
    return { seq: rows[i].seq, index: i, entryHash: entryHash(rows[i]), path, sth,
      verified: verifyInclusion(leaves[i], i, sth.size, path, sth.root) && verifySth(sth, this.signer.publicPem) };
  }
  // Exportable bundle: re-verifiable offline with `niyam verify <file>`.
  export() {
    return { format: 'niyam-evidence-bundle/v1', exportedAt: new Date().toISOString(),
      algorithm: { entry: 'sha256(seq\\nts\\nactor\\ntype\\npayload\\nprev_hash)', merkle: 'RFC 9162 (0x00 leaf / 0x01 node, SHA-256)', signature: 'Ed25519 over "niyam-sth-v1\\nsize\\nroot\\nts"' },
      genesis: GENESIS, keyId: this.signer?.keyId || null, publicKey: this.signer?.publicPem || null,
      sth: this.latestSth(), checkpoints: this.checkpoints(), entries: this.rows() };
  }
}

function safeParse(s) { try { return JSON.parse(s); } catch { return { raw: s }; } }
