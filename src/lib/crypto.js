// All encryption happens here, with the browser's built-in Web Crypto.
//
//   password --PBKDF2 (600,000 rounds)--> master --HKDF--> login key (sent to Supabase as the "password")
//                                                \-HKDF--> wrap key  (never leaves this computer)
//   vault key: 32 random bytes, encrypts every snippet. Stored only wrapped,
//   once by the wrap key and once by the recovery key.
const enc = new TextEncoder();
const dec = new TextDecoder();
const ROUNDS = 600_000; // OWASP's recommendation for PBKDF2-HMAC-SHA256
const PAD = 256;

export const toB64 = (buf) => {
  let s = '';
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export const fromB64 = (s) =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export const normalizeEmail = (email) => email.trim().toLowerCase();

const hkdf = async (secret, info) => {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: enc.encode(info) }, base, 256));
};

export const importKey = (raw) =>
  crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

export async function deriveFromPassword(email, password) {
  const salt = await crypto.subtle.digest('SHA-256', enc.encode('snippets:v1:' + normalizeEmail(email)));
  const base = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const master = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ROUNDS }, base, 256);
  return {
    loginKey: toB64(await hkdf(master, 'snippets:v1:login')),
    wrapKey: await importKey(await hkdf(master, 'snippets:v1:wrap')),
  };
}

// `label` ties the ciphertext to its owner and place, so a tampered server
// can't swap one encrypted value for another without it being noticed.
export async function seal(key, bytes, label) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(label) }, key, bytes);
  return `v1.${toB64(iv)}.${toB64(ct)}`;
}
export async function open(key, sealed, label) {
  const [version, iv, ct] = sealed.split('.');
  if (version !== 'v1') throw new Error('Unknown encryption version');
  return new Uint8Array(await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromB64(iv), additionalData: enc.encode(label) }, key, fromB64(ct)));
}

export const passwordLabel = (uid) => `vault:password:${uid}`;
export const recoveryLabel = (uid) => `vault:recovery:${uid}`;
const snippetLabel = (uid, id) => `snippet:${uid}:${id}`;

// Padded to a multiple of 256 bytes, which hides how long each snippet is.
// Folders are sealed the same way, so the server can't tell them apart.
export function sealSnippet(key, uid, id, data) {
  const json = enc.encode(JSON.stringify(data));
  const padded = new Uint8Array(Math.ceil((json.length + 1) / PAD) * PAD).fill(0x20);
  padded.set(json);
  return seal(key, padded, snippetLabel(uid, id));
}
export async function openSnippet(key, uid, id, sealed) {
  return JSON.parse(dec.decode(await open(key, sealed, snippetLabel(uid, id))));
}

// Recovery key: 160 random bits, written without letters that look alike.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function newRecoveryKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (b) => ALPHABET[b & 31]).join('').match(/.{4}/g).join('-');
}
export async function recoveryWrapKey(text) {
  const clean = text.toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/[^0-9A-Z]/g, '');
  if (clean.length !== 32) throw new UserError('A recovery key has 32 letters and numbers. Check that all of it is there.');
  return importKey(await hkdf(enc.encode(clean), 'snippets:v1:recovery'));
}

// An error whose message is written for the person using the extension.
export class UserError extends Error {}
