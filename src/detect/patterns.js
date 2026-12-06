// Value detectors for Indian personal data. Each detector returns real matches
// only: checksums (Verhoeff for Aadhaar, Luhn for cards) and structural checks
// cut false positives before anything reaches the AI layer.
import { createHash } from 'node:crypto';

// ---- Verhoeff checksum (used by Aadhaar) ----
const D = [
  [0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],[3,4,0,1,2,8,9,5,6,7],
  [4,0,1,2,3,9,5,6,7,8],[5,9,8,7,6,0,4,3,2,1],[6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],
  [8,7,6,5,9,3,2,1,0,4],[9,8,7,6,5,4,3,2,1,0]];
const P = [
  [0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],[8,9,1,6,0,4,3,5,2,7],
  [9,4,5,3,1,2,6,8,7,0],[4,2,8,6,5,7,3,9,0,1],[2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8]];

export function verhoeffValid(num) {
  let c = 0;
  const digits = String(num).split('').reverse().map(Number);
  for (let i = 0; i < digits.length; i++) c = D[c][P[i % 8][digits[i]]];
  return c === 0;
}

export function verhoeffDigit(num) {
  let c = 0;
  const digits = (String(num) + '0').split('').reverse().map(Number);
  for (let i = 0; i < digits.length; i++) c = D[c][P[i % 8][digits[i]]];
  return [0,4,3,2,1,5,6,7,8,9][c];
}

export function luhnValid(num) {
  const s = String(num).replace(/\D/g, '');
  let sum = 0, alt = false;
  for (let i = s.length - 1; i >= 0; i--) {
    let n = +s[i];
    if (alt) { n *= 2; if (n > 9) n -= 9; }
    sum += n; alt = !alt;
  }
  return s.length >= 13 && s.length <= 19 && sum % 10 === 0;
}

// ---- Detectors ----
// Each: { id, category, regex, validate?(match) }. Regexes are global.
export const DETECTORS = [
  { id: 'aadhaar', category: 'national_id', label: 'Aadhaar number',
    regex: /(?<![\d])[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}(?![\d])/g,
    validate: m => verhoeffValid(m.replace(/\D/g, '')) },
  { id: 'pan', category: 'tax_id', label: 'PAN',
    regex: /(?<![A-Z0-9])[A-Z]{3}[PCHFATBLJG][A-Z]\d{4}[A-Z](?![A-Z0-9])/g },
  { id: 'card', category: 'financial', label: 'Payment card number',
    regex: /(?<![\d])(?:\d[ -]?){12,18}\d(?![\d])/g,
    validate: m => { const d = m.replace(/\D/g, ''); return /^[3-6]/.test(d) && luhnValid(d); } },
  { id: 'phone_in', category: 'phone', label: 'Indian mobile number',
    regex: /(?<![\d\w])(?:\+91[ -]?|0)?[6-9]\d{4}[ -]?\d{5}(?![\d])/g },
  { id: 'email', category: 'email', label: 'Email address',
    regex: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
    validate: m => !/@(example\.(com|org|net|in)|test\.com|niyam\.local|localhost)$/i.test(m) },
  { id: 'upi', category: 'financial', label: 'UPI ID',
    regex: /[A-Za-z0-9._-]{2,}@(?:ok(?:axis|sbi|hdfcbank|icici)|ybl|ibl|axl|paytm|apl|upi|yapl|ptyes|ptsbi)\b/g },
  { id: 'ifsc_acct', category: 'financial', label: 'IFSC code',
    regex: /(?<![A-Z0-9])[A-Z]{4}0[A-Z0-9]{6}(?![A-Z0-9])/g },
];

// Cheap prefilters so most lines never reach the heavier regexes.
const PRE = { aadhaar: /\d{4}/, pan: /[A-Z]{5}\d/, card: /\d{4}/, phone_in: /[6-9]\d{4}/, email: /@/, upi: /@/, ifsc_acct: /[A-Z]{4}0/ };
export function findValues(text) {
  const hits = [];
  if (!/\d{4}|@|[A-Z]{4}/.test(text)) return hits;
  for (const d of DETECTORS) {
    if (PRE[d.id] && !PRE[d.id].test(text)) continue;
    d.regex.lastIndex = 0;
    for (const m of text.matchAll(d.regex)) {
      const v = m[0];
      if (d.validate && !d.validate(v)) continue;
      hits.push({ detector: d.id, category: d.category, label: d.label, value: v, index: m.index });
    }
  }
  // A UPI handle also matches the email regex; keep the more specific one.
  return hits.filter(h => !(h.detector === 'email' && hits.some(o => o.detector === 'upi' && o.index === h.index)));
}

// ---- Masking: raw personal data never leaves the detector ----
export function mask(value, category) {
  const v = String(value);
  if (category === 'email') {
    const [u, dom] = v.split('@');
    return `${u[0]}***@${dom}`;
  }
  if (category === 'financial' && v.includes('@')) {
    const [u, dom] = v.split('@');
    return `${u.slice(0, 2)}***@${dom}`;
  }
  const digits = v.replace(/[^A-Za-z0-9]/g, '');
  if (digits.length <= 4) return '****';
  const keep = category === 'tax_id' ? 1 : 4;
  return 'X'.repeat(Math.max(digits.length - keep, 4)) + digits.slice(-keep);
}

const SALT = process.env.NIYAM_HASH_SALT || 'niyam-local-salt';
export function fingerprintValue(value) {
  return createHash('sha256').update(SALT + '|' + String(value).replace(/\s|-/g, '')).digest('hex').slice(0, 16);
}
