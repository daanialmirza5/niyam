// Field-name classifier. Splits identifiers (camelCase, snake_case) into tokens
// and scores them against a lexicon of Indian personal-data vocabulary.
// Returns { category, confidence, reason } or null. Ambiguous names land in
// the 0.4-0.7 band and are handed to the AI strategy when one is configured.

export const CATEGORIES = {
  national_id:   { label: 'Aadhaar / national ID', tier: 'high' },
  govt_id:       { label: 'Government ID (passport, voter ID, licence)', tier: 'high' },
  tax_id:        { label: 'PAN / tax ID', tier: 'high' },
  financial:     { label: 'Financial (bank, card, UPI)', tier: 'high' },
  health:        { label: 'Health data', tier: 'high' },
  biometric:     { label: 'Biometric / photo', tier: 'high' },
  credential:    { label: 'Credential / secret', tier: 'high' },
  phone:         { label: 'Phone number', tier: 'medium' },
  email:         { label: 'Email address', tier: 'medium' },
  dob:           { label: 'Date of birth / age', tier: 'medium' },
  address:       { label: 'Postal address', tier: 'medium' },
  location:      { label: 'Precise location', tier: 'medium' },
  caste_religion:{ label: 'Caste / religion', tier: 'medium' },
  name:          { label: 'Name', tier: 'low' },
  gender:        { label: 'Gender', tier: 'low' },
  online_id:     { label: 'Online identifier (IP, device ID)', tier: 'low' },
  child_context: { label: 'Indicates a child (school, grade, guardian)', tier: 'context' },
};

// [tokens that must all appear, category, confidence]
const RULES = [
  [['aadhaar'], 'national_id', 0.98], [['aadhar'], 'national_id', 0.98], [['uidai'], 'national_id', 0.95],
  [['passport'], 'govt_id', 0.95], [['voter'], 'govt_id', 0.85], [['epic'], 'govt_id', 0.5],
  [['driving', 'licence'], 'govt_id', 0.9], [['driving', 'license'], 'govt_id', 0.9], [['dl', 'no'], 'govt_id', 0.6],
  [['pan'], 'tax_id', 0.9], [['gstin'], 'tax_id', 0.7], [['tan'], 'tax_id', 0.5],
  [['card', 'number'], 'financial', 0.95], [['card', 'no'], 'financial', 0.9], [['cvv'], 'financial', 0.99],
  [['bank', 'account'], 'financial', 0.95], [['acct'], 'financial', 0.75], [['account', 'number'], 'financial', 0.9],
  [['upi'], 'financial', 0.95], [['vpa'], 'financial', 0.85], [['iban'], 'financial', 0.9],
  [['salary'], 'financial', 0.8], [['income'], 'financial', 0.75], [['credit', 'score'], 'financial', 0.85],
  [['blood'], 'health', 0.9], [['allergy'], 'health', 0.95], [['allergies'], 'health', 0.95], [['diagnosis'], 'health', 0.95],
  [['medical'], 'health', 0.9], [['disease'], 'health', 0.9], [['prescription'], 'health', 0.95], [['disability'], 'health', 0.9],
  [['health'], 'health', 0.8], [['bmi'], 'health', 0.8], [['medication'], 'health', 0.95],
  [['fingerprint'], 'biometric', 0.98], [['face'], 'biometric', 0.7], [['selfie'], 'biometric', 0.9], [['iris'], 'biometric', 0.95],
  [['voice', 'sample'], 'biometric', 0.85], [['face', 'embedding'], 'biometric', 0.95],
  [['password'], 'credential', 0.95], [['passwd'], 'credential', 0.95], [['otp'], 'credential', 0.8], [['pin', 'code'], 'address', 0.85],
  [['secret'], 'credential', 0.7], [['api', 'key'], 'credential', 0.8],
  [['phone'], 'phone', 0.95], [['mobile'], 'phone', 0.95], [['mob'], 'phone', 0.6], [['whatsapp'], 'phone', 0.85],
  [['msisdn'], 'phone', 0.95], [['contact', 'no'], 'phone', 0.8], [['contact', 'number'], 'phone', 0.85], [['contact'], 'phone', 0.45],
  [['email'], 'email', 0.97], [['mail'], 'email', 0.6],
  [['dob'], 'dob', 0.97], [['birth'], 'dob', 0.95], [['birthday'], 'dob', 0.95], [['age'], 'dob', 0.75],
  [['address'], 'address', 0.85], [['pincode'], 'address', 0.85], [['zip'], 'address', 0.75], [['street'], 'address', 0.85],
  [['latitude'], 'location', 0.85], [['longitude'], 'location', 0.85], [['lat'], 'location', 0.6], [['lng'], 'location', 0.6],
  [['geo'], 'location', 0.6], [['gps'], 'location', 0.85], [['location'], 'location', 0.6],
  [['caste'], 'caste_religion', 0.95], [['religion'], 'caste_religion', 0.95], [['category', 'sc'], 'caste_religion', 0.6],
  [['name'], 'name', 0.7], [['fullname'], 'name', 0.9], [['first', 'name'], 'name', 0.9], [['last', 'name'], 'name', 0.9],
  [['surname'], 'name', 0.9],
  [['gender'], 'gender', 0.9], [['sex'], 'gender', 0.7],
  [['ip'], 'online_id', 0.6], [['ip', 'address'], 'online_id', 0.9], [['device', 'id'], 'online_id', 0.85],
  [['gaid'], 'online_id', 0.9], [['idfa'], 'online_id', 0.9], [['imei'], 'online_id', 0.95], [['fcm', 'token'], 'online_id', 0.7],
  [['grade'], 'child_context', 0.6], [['school'], 'child_context', 0.7], [['guardian'], 'child_context', 0.8],
  [['parent'], 'child_context', 0.7], [['student'], 'child_context', 0.5], [['class', 'section'], 'child_context', 0.6],
  [['minor'], 'child_context', 0.8], [['kid'], 'child_context', 0.8], [['child'], 'child_context', 0.85],
];

// Names that look personal but are not (cut false positives).
const NOT_PERSONAL = [
  /^(file|table|column|class|function|module|host|server|bucket|queue|event|app|product|plan|course|role|company|org|school|tenant|template|font|tag|key|index|domain|display|user)_?names?$/i,
  /^(created|updated|deleted|expires|started|finished)_?(at|on)$/i,
  /^(page|image|storage)_?age$/i, /^(average|percentage|usage|message|package|manage|stage|language|image|damage|coverage)$/i,
];

const PROTECTED_SUFFIX = /(_|^)(enc|encrypted|cipher|ciphertext|hash|hashed|digest|token|tokenized|masked|last4|redacted)$/i;

export function tokens(name) {
  return String(name)
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

const memo = new Map();
export function classifyName(name) {
  const key = String(name);
  if (memo.has(key)) { const r = memo.get(key); return r && { ...r }; }
  const r = classifyUncached(key);
  if (memo.size > 50_000) memo.clear();
  memo.set(key, r);
  return r && { ...r };
}

function classifyUncached(name) {
  const raw = String(name);
  if (NOT_PERSONAL.some(r => r.test(raw))) return null;
  const t = tokens(raw);
  if (!t.length) return null;
  const set = new Set(t);
  let best = null;
  for (const [need, category, conf] of RULES) {
    if (need.every(n => set.has(n) || (need.length === 1 && t.some(x => x.startsWith(n) && n.length >= 4 && x.length - n.length <= 4)))) {
      const bonus = need.length > 1 ? 0.03 : 0;
      if (!best || conf + bonus > best.confidence) best = { category, confidence: Math.min(conf + bonus, 0.99), reason: `name tokens: ${need.join('+')}` };
    }
  }
  if (!best) return null;
  // "parent_mobile", "guardian_name": personal data of the parent, linked to a child.
  if (best.category !== 'child_context' && (set.has('parent') || set.has('guardian'))) best.childLinked = true;
  best.protectedByName = PROTECTED_SUFFIX.test(raw);
  return best;
}

export const tierOf = c => CATEGORIES[c]?.tier || 'low';
