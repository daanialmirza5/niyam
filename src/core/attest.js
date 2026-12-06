// Signed evidence (transparency-log style, as in Certificate Transparency / Sigstore).
// - Merkle tree over ledger entry hashes, RFC 9162 (CT v2) hashing:
//     leaf = SHA-256(0x00 || entryHash), node = SHA-256(0x01 || left || right)
// - Signed Tree Head (STH): Ed25519 signature over (size, root, timestamp).
// - Inclusion proofs let anyone prove one entry is in a signed tree, offline.
// A hash chain alone can be recomputed end to end by an insider with DB access;
// a signature from a key kept outside the database cannot.
import { createHash, generateKeyPairSync, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const H = (...parts) => createHash('sha256').update(Buffer.concat(parts)).digest();
const ZERO = Buffer.from([0]), ONE = Buffer.from([1]);
export const leafHash = entryHashHex => H(ZERO, Buffer.from(entryHashHex, 'hex'));
const nodeHash = (l, r) => H(ONE, l, r);
const split = n => { let k = 1; while (k * 2 < n) k *= 2; return k; }; // largest power of 2 < n

// Merkle Tree Hash (RFC 9162 2.1.1). Input: leaf hashes (Buffers).
export function merkleRoot(leaves) {
  if (!leaves.length) return H();
  if (leaves.length === 1) return leaves[0];
  const k = split(leaves.length);
  return nodeHash(merkleRoot(leaves.slice(0, k)), merkleRoot(leaves.slice(k)));
}

// Inclusion path (RFC 9162 2.1.3.1), ordered leaf -> root.
export function inclusionPath(m, leaves) {
  if (leaves.length <= 1) return [];
  const k = split(leaves.length);
  return m < k
    ? [...inclusionPath(m, leaves.slice(0, k)), merkleRoot(leaves.slice(k))]
    : [...inclusionPath(m - k, leaves.slice(k)), merkleRoot(leaves.slice(0, k))];
}

// Verify an inclusion proof (RFC 9162 2.1.3.2).
export function verifyInclusion(leaf, index, size, path, rootHex) {
  if (index >= size) return false;
  let fn = index, sn = size - 1, r = leaf;
  for (const pHex of path) {
    const p = Buffer.from(pHex, 'hex');
    if (sn === 0) return false;
    if (fn % 2 === 1 || fn === sn) {
      r = nodeHash(p, r);
      if (fn % 2 === 0) while (fn % 2 === 0 && fn !== 0) { fn >>= 1; sn >>= 1; }
    } else r = nodeHash(r, p);
    fn >>= 1; sn >>= 1;
  }
  return sn === 0 && r.toString('hex') === rootHex;
}

export const sthMessage = ({ size, root, ts }) => Buffer.from(`niyam-sth-v1\n${size}\n${root}\n${ts}`);

// Ed25519 signer. Key comes from LEDGER_SIGNING_KEY (PEM, e.g. from a secret
// manager) or is generated once into the data directory with 0600 permissions.
export class Signer {
  constructor({ pem, file } = {}) {
    if (!pem && file && existsSync(file)) pem = readFileSync(file, 'utf8');
    if (!pem) {
      const { privateKey } = generateKeyPairSync('ed25519');
      pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
      if (file) { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, pem, { mode: 0o600 }); }
    }
    this.priv = createPrivateKey(pem);
    this.pub = createPublicKey(this.priv);
    this.publicPem = this.pub.export({ type: 'spki', format: 'pem' });
    this.keyId = 'ed25519:' + createHash('sha256').update(this.pub.export({ type: 'spki', format: 'der' })).digest('hex').slice(0, 16);
  }
  signTree(size, root) {
    const sth = { size, root, ts: new Date().toISOString(), keyId: this.keyId };
    return { ...sth, sig: sign(null, sthMessage(sth), this.priv).toString('base64') };
  }
}

export function verifySth(sth, publicPem) {
  try { return verify(null, sthMessage(sth), createPublicKey(publicPem), Buffer.from(sth.sig, 'base64')); }
  catch { return false; }
}
