// Evidence ledger (event sourcing + SHA-256 hash chain).
// Every domain event is appended with the hash of the previous entry, so any
// edit, deletion or reordering breaks the chain at a precise sequence number.
import { createHash } from 'node:crypto';

const GENESIS = '0'.repeat(64);

export function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}

export function entryHash({ seq, ts, actor, type, payload, prev_hash }) {
  return createHash('sha256').update([seq, ts, actor, type, payload, prev_hash].join('\n')).digest('hex');
}

export class Ledger {
  constructor(db) { this.db = db; }
  head() { return this.db.prepare('SELECT * FROM ledger ORDER BY seq DESC LIMIT 1').get(); }
  append(type, payload, actor = 'system') {
    const prev = this.head();
    const e = { seq: (prev?.seq || 0) + 1, ts: new Date().toISOString(), actor, type, payload: canonical(payload), prev_hash: prev?.hash || GENESIS };
    e.hash = entryHash(e);
    this.db.prepare('INSERT INTO ledger (seq, ts, actor, type, payload, prev_hash, hash) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(e.seq, e.ts, e.actor, e.type, e.payload, e.prev_hash, e.hash);
    return e;
  }
  list({ limit = 200, type } = {}) {
    const rows = type
      ? this.db.prepare('SELECT * FROM ledger WHERE type LIKE ? ORDER BY seq DESC LIMIT ?').all(`${type}%`, limit)
      : this.db.prepare('SELECT * FROM ledger ORDER BY seq DESC LIMIT ?').all(limit);
    return rows.map(r => ({ ...r, payload: JSON.parse(r.payload) }));
  }
  count() { return this.db.prepare('SELECT COUNT(*) AS n FROM ledger').get().n; }
  verify() {
    const rows = this.db.prepare('SELECT * FROM ledger ORDER BY seq').all();
    let prev = GENESIS, expectSeq = 1;
    for (const r of rows) {
      if (r.seq !== expectSeq) return { ok: false, checked: rows.length, brokenAt: r.seq, reason: `sequence gap: expected ${expectSeq}` };
      if (r.prev_hash !== prev) return { ok: false, checked: rows.length, brokenAt: r.seq, reason: 'previous-hash link broken' };
      if (entryHash(r) !== r.hash) return { ok: false, checked: rows.length, brokenAt: r.seq, reason: 'entry content was modified' };
      prev = r.hash; expectSeq++;
    }
    return { ok: true, checked: rows.length, head: prev };
  }
  // Exportable proof: the auditor can re-verify offline with any SHA-256 tool.
  export() {
    return { algorithm: 'sha256(seq\\nts\\nactor\\ntype\\npayload\\nprev_hash)', genesis: GENESIS,
      entries: this.db.prepare('SELECT * FROM ledger ORDER BY seq').all() };
  }
}
