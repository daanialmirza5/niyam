// Authentication (scrypt + HMAC-signed session cookie) and RBAC.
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

// Role -> permissions. Auditor is read-only plus ledger verification.
export const ROLES = {
  dpo:      ['view', 'project:create', 'scan:run', 'fix:apply', 'finding:status', 'incident:manage', 'ledger:verify', 'demo:reset', 'ledger:tamper'],
  engineer: ['view', 'project:create', 'scan:run', 'fix:apply', 'demo:reset', 'ledger:verify'],
  auditor:  ['view', 'ledger:verify'],
};
export const can = (user, perm) => !!user && (ROLES[user.role] || []).includes(perm);

const COOKIE = 'niyam_sess';
const TTL = 8 * 3600_000;

export function sessions(secret) {
  const sign = v => createHmac('sha256', secret).update(v).digest('base64url');
  const flags = `Path=/; HttpOnly; SameSite=Strict${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`;
  return {
    issue(res, userId) {
      const v = `${userId}.${Date.now() + TTL}`;
      res.setHeader('Set-Cookie', `${COOKIE}=${v}.${sign(v)}; Max-Age=${TTL / 1000}; ${flags}`);
    },
    clear(res) { res.setHeader('Set-Cookie', `${COOKIE}=; Max-Age=0; ${flags}`); },
    read(req) {
      const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(req.headers.cookie || '');
      if (!m) return null;
      const [uid, exp, sig] = m[1].split('.');
      const v = `${uid}.${exp}`;
      const good = Buffer.from(sign(v)), got = Buffer.from(sig || '');
      if (good.length !== got.length || !timingSafeEqual(good, got) || Date.now() > Number(exp)) return null;
      return Number(uid);
    },
  };
}

// Fixed-window rate limiter (per key).
export function rateLimit({ windowMs, max }) {
  const hits = new Map();
  return key => {
    const now = Date.now(), h = hits.get(key);
    if (!h || now - h.start > windowMs) { hits.set(key, { start: now, n: 1 }); return true; }
    return ++h.n <= max;
  };
}
