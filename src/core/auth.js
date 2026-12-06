// Authentication and RBAC.
// - Passwords: scrypt (memory-hard), constant-time compare.
// - Sessions: opaque 256-bit random tokens; only an HMAC of the token is stored
//   (a DB leak does not leak live sessions). Server-side, so they can be listed
//   and revoked. Absolute TTL 8 h, idle timeout 2 h.
// - Passkeys (WebAuthn / FIDO2): phishing-resistant sign-in, see passkeys.js.
// - Brute force: per-IP rate limit plus per-account lockout.
import { scryptSync, randomBytes, timingSafeEqual, createHmac } from 'node:crypto';

export function hashPassword(pw) {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('base64')}$${scryptSync(pw, salt, 32).toString('base64')}`;
}
export function checkPassword(pw, stored) {
  const [, s, h] = String(stored).split('$');
  if (!s || !h) return false;
  const a = scryptSync(pw, Buffer.from(s, 'base64'), 32), b = Buffer.from(h, 'base64');
  return a.length === b.length && timingSafeEqual(a, b);
}

// Role -> permissions (least privilege). Auditor is read-only plus evidence verification.
export const ROLES = {
  dpo:      ['view', 'project:create', 'scan:run', 'fix:apply', 'finding:status', 'incident:manage', 'ledger:verify', 'demo:reset', 'ledger:tamper', 'ask'],
  engineer: ['view', 'project:create', 'scan:run', 'fix:apply', 'demo:reset', 'ledger:verify', 'ask'],
  auditor:  ['view', 'ledger:verify', 'ask', 'audit:export'],
};
export const ROLE_LABEL = { dpo: 'Data Protection Officer', engineer: 'Engineer', auditor: 'Auditor' };
export const can = (user, perm) => !!user && (ROLES[user.role] || []).includes(perm);

const COOKIE = 'niyam_sess';
const TTL = 8 * 3600_000, IDLE = 2 * 3600_000;
const secure = () => (process.env.NODE_ENV === 'production' ? '; Secure' : '');
export const cookieOf = (req, name) => new RegExp(`(?:^|;\\s*)${name}=([^;]+)`).exec(req.headers.cookie || '')?.[1] || null;

export function sessions(db, secret) {
  db.exec(`CREATE TABLE IF NOT EXISTS sessions (
    id_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, method TEXT NOT NULL,
    ua TEXT, ip TEXT, created_at TEXT NOT NULL, last_seen INTEGER NOT NULL, expires_at INTEGER NOT NULL)`);
  const digest = t => createHmac('sha256', secret).update(t).digest('hex');
  const flags = () => `Path=/; HttpOnly; SameSite=Strict${secure()}`;
  return {
    issue(req, res, userId, method) {
      const token = randomBytes(32).toString('base64url');
      const now = Date.now();
      db.prepare('INSERT INTO sessions (id_hash, user_id, method, ua, ip, created_at, last_seen, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(digest(token), userId, method, String(req.get('user-agent') || '').slice(0, 200), req.ip || '', new Date(now).toISOString(), now, now + TTL);
      db.prepare('DELETE FROM sessions WHERE expires_at < ? OR last_seen < ?').run(now, now - IDLE);
      res.append('Set-Cookie', `${COOKIE}=${token}; Max-Age=${TTL / 1000}; ${flags()}`);
    },
    clear(req, res) {
      const t = cookieOf(req, COOKIE);
      if (t) db.prepare('DELETE FROM sessions WHERE id_hash = ?').run(digest(t));
      res.append('Set-Cookie', `${COOKIE}=; Max-Age=0; ${flags()}`);
    },
    // Returns { userId, sid, method } or null.
    read(req) {
      const t = cookieOf(req, COOKIE);
      if (!t || t.length > 100) return null;
      const id = digest(t), now = Date.now();
      const s = db.prepare('SELECT * FROM sessions WHERE id_hash = ?').get(id);
      if (!s) return null;
      if (now > s.expires_at || now - s.last_seen > IDLE) { db.prepare('DELETE FROM sessions WHERE id_hash = ?').run(id); return null; }
      if (now - s.last_seen > 60_000) db.prepare('UPDATE sessions SET last_seen = ? WHERE id_hash = ?').run(now, id);
      return { userId: s.user_id, sid: id.slice(0, 12), method: s.method };
    },
    list(userId) {
      return db.prepare('SELECT id_hash, method, ua, ip, created_at, last_seen FROM sessions WHERE user_id = ? ORDER BY last_seen DESC').all(userId)
        .map(s => ({ id: s.id_hash.slice(0, 12), method: s.method, device: device(s.ua), ip: s.ip, created: s.created_at, lastSeen: new Date(s.last_seen).toISOString() }));
    },
    revoke(userId, sid) {
      const r = db.prepare("DELETE FROM sessions WHERE user_id = ? AND substr(id_hash, 1, 12) = ?").run(userId, String(sid));
      return r.changes > 0;
    },
    revokeOthers(userId, keepSid) {
      return db.prepare("DELETE FROM sessions WHERE user_id = ? AND substr(id_hash, 1, 12) != ?").run(userId, keepSid).changes;
    },
  };
}

function device(ua = '') {
  const b = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : /node|undici/i.test(ua) ? 'API client' : 'Browser';
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${b} on ${os}` : b;
}

// Fixed-window rate limiter (per key).
export function rateLimit({ windowMs, max }) {
  const hits = new Map();
  return key => {
    const now = Date.now(), h = hits.get(key);
    if (hits.size > 10_000) for (const [k, v] of hits) if (now - v.start > windowMs) hits.delete(k);
    if (!h || now - h.start > windowMs) { hits.set(key, { start: now, n: 1 }); return true; }
    return ++h.n <= max;
  };
}

// Per-account lockout: 5 failures -> locked for 5 minutes.
export function lockout({ max = 5, lockMs = 5 * 60_000 } = {}) {
  const fails = new Map();
  return {
    locked(key) { const f = fails.get(key); return !!f && f.until > Date.now(); },
    fail(key) { const f = fails.get(key) || { n: 0, until: 0 }; f.n++; if (f.n >= max) { f.until = Date.now() + lockMs; f.n = 0; } fails.set(key, f); },
    ok(key) { fails.delete(key); },
  };
}
