// Passkeys (WebAuthn Level 3 / FIDO2) via SimpleWebAuthn.
// Phishing-resistant: the browser binds every assertion to the site origin, the
// server stores only a public key, and there is no shared secret to steal.
// Challenges are single-use, expire in 5 minutes and are bound to a random
// HttpOnly cookie so one browser cannot complete another's ceremony.
import { randomBytes } from 'node:crypto';
import {
  generateRegistrationOptions, verifyRegistrationResponse,
  generateAuthenticationOptions, verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import { cookieOf } from './auth.js';

const CH_COOKIE = 'niyam_wa';
const CH_TTL = 5 * 60_000;
const err = (status, message) => Object.assign(new Error(message), { status });

export class Passkeys {
  constructor(db, { rpName = 'Niyam', rpId, origin } = {}) {
    Object.assign(this, { db, rpName, rpIdFixed: rpId, originFixed: origin });
    db.exec(`CREATE TABLE IF NOT EXISTS passkeys (
      id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, public_key TEXT NOT NULL,
      counter INTEGER NOT NULL DEFAULT 0, transports TEXT, device_type TEXT, backed_up INTEGER, label TEXT,
      created_at TEXT NOT NULL, last_used TEXT)`);
    this.challenges = new Map(); // nonce -> { challenge, userId?, kind, exp }
  }

  // Relying party = the host the browser is on (or RP_ID / ORIGIN when set behind a proxy).
  rp(req) {
    const host = req.hostname;
    return { rpID: this.rpIdFixed || host, origin: this.originFixed || `${req.protocol}://${req.get('host')}` };
  }
  remember(res, data) {
    const now = Date.now();
    for (const [k, v] of this.challenges) if (v.exp < now) this.challenges.delete(k);
    const nonce = randomBytes(18).toString('base64url');
    this.challenges.set(nonce, { ...data, exp: now + CH_TTL });
    res.append('Set-Cookie', `${CH_COOKIE}=${nonce}; Max-Age=${CH_TTL / 1000}; Path=/api/passkeys; HttpOnly; SameSite=Strict${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
  }
  take(req, kind) {
    const nonce = cookieOf(req, CH_COOKIE);
    const c = nonce && this.challenges.get(nonce);
    if (nonce) this.challenges.delete(nonce); // single use
    if (!c || c.kind !== kind || c.exp < Date.now()) throw err(400, 'Passkey request expired. Try again.');
    return c;
  }

  list(userId) {
    return this.db.prepare('SELECT id, label, device_type, backed_up, created_at, last_used FROM passkeys WHERE user_id = ? ORDER BY created_at DESC').all(userId)
      .map(p => ({ id: p.id, label: p.label, synced: !!p.backed_up, deviceType: p.device_type, created: p.created_at, lastUsed: p.last_used }));
  }
  remove(userId, id) { return this.db.prepare('DELETE FROM passkeys WHERE user_id = ? AND id = ?').run(userId, String(id)).changes > 0; }

  async registrationOptions(req, res, user) {
    const { rpID } = this.rp(req);
    const existing = this.db.prepare('SELECT id, transports FROM passkeys WHERE user_id = ?').all(user.id);
    const options = await generateRegistrationOptions({
      rpName: this.rpName, rpID, userName: user.email, userDisplayName: user.name,
      userID: new TextEncoder().encode(`niyam-user-${user.id}`),
      attestationType: 'none',
      excludeCredentials: existing.map(c => ({ id: c.id, transports: c.transports ? JSON.parse(c.transports) : undefined })),
      authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
      supportedAlgorithmIDs: [-8, -7, -257], // Ed25519, ES256, RS256
    });
    this.remember(res, { kind: 'reg', challenge: options.challenge, userId: user.id });
    return options;
  }

  async verifyRegistration(req, user, body) {
    const c = this.take(req, 'reg');
    if (c.userId !== user.id) throw err(400, 'Passkey request belongs to another user');
    const { rpID, origin } = this.rp(req);
    let v;
    try {
      v = await verifyRegistrationResponse({ response: body.response, expectedChallenge: c.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: false });
    } catch (e) { throw err(400, `Passkey not accepted: ${e.message}`); }
    if (!v.verified || !v.registrationInfo) throw err(400, 'Passkey could not be verified');
    const { credential, credentialDeviceType, credentialBackedUp } = v.registrationInfo;
    const label = String(body.label || '').trim().slice(0, 60) || `Passkey ${new Date().toLocaleDateString('en-IN')}`;
    this.db.prepare(`INSERT INTO passkeys (id, user_id, public_key, counter, transports, device_type, backed_up, label, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(credential.id, user.id, Buffer.from(credential.publicKey).toString('base64'), credential.counter,
        JSON.stringify(credential.transports || body.response?.response?.transports || []), credentialDeviceType, credentialBackedUp ? 1 : 0, label, new Date().toISOString());
    return { id: credential.id, label };
  }

  async authenticationOptions(req, res) {
    const { rpID } = this.rp(req);
    // Discoverable credentials: no username needed, the authenticator offers the account.
    const options = await generateAuthenticationOptions({ rpID, userVerification: 'preferred', allowCredentials: [] });
    this.remember(res, { kind: 'auth', challenge: options.challenge });
    return options;
  }

  // Returns the user id on success.
  async verifyAuthentication(req, body) {
    const c = this.take(req, 'auth');
    const id = String(body.response?.id || '');
    const row = this.db.prepare('SELECT * FROM passkeys WHERE id = ?').get(id);
    if (!row) throw err(401, 'This passkey is not registered with Niyam');
    const { rpID, origin } = this.rp(req);
    let v;
    try {
      v = await verifyAuthenticationResponse({
        response: body.response, expectedChallenge: c.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: false,
        credential: { id: row.id, publicKey: new Uint8Array(Buffer.from(row.public_key, 'base64')), counter: row.counter, transports: row.transports ? JSON.parse(row.transports) : undefined },
      });
    } catch (e) { throw err(401, `Passkey sign-in failed: ${e.message}`); }
    if (!v.verified) throw err(401, 'Passkey sign-in failed');
    // Signature counter: a non-increasing counter (when used) signals a cloned authenticator.
    this.db.prepare('UPDATE passkeys SET counter = ?, last_used = ? WHERE id = ?').run(v.authenticationInfo.newCounter, new Date().toISOString(), row.id);
    return row.user_id;
  }
}
