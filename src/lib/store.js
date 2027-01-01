// What stays on this computer, all of it out of reach of web pages.
//   session (memory only): sign-in and vault key, gone when the browser closes
//   IndexedDB: encrypted snippets, plus sign-in and vault key if the user chose to
//              stay signed in. The extension's key can't be exported. The website's
//              can, so that it can sign in the desktop app (vault.js, connect).
import { fromB64, importKey, toB64 } from './crypto.js';

// The website brings its own small stand-in for the browser's storage (site/web.js).
export const api = globalThis.snipoApi ?? globalThis.browser ?? globalThis.chrome;

const db = () => new Promise((resolve, reject) => {
  const req = indexedDB.open('snipo', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('kv');
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
async function kv(mode, fn) {
  const d = await db();
  try {
    return await new Promise((resolve, reject) => {
      const tx = d.transaction('kv', mode);
      const req = fn(tx.objectStore('kv'));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally { d.close(); }
}
const get = (k) => kv('readonly', (s) => s.get(k));
const set = (k, v) => kv('readwrite', (s) => s.put(v, k));

// account = { uid, email, access, refresh, expires, remember }
export async function saveAccount(account, rawKey) {
  if (account.remember) {
    if (rawKey) await set('key', await importKey(rawKey, !!globalThis.snipoApi));
    await set('account', account);
  } else {
    if (rawKey) await api.storage.session.set({ key: toB64(rawKey) });
    await api.storage.session.set({ account });
  }
}
export async function loadAccount() {
  const s = await api.storage.session.get(['account', 'key']);
  if (s.account && s.key) return { account: s.account, key: await importKey(fromB64(s.key)) };
  const [account, key] = [await get('account'), await get('key')];
  return account && key ? { account, key } : null;
}
// The vault key itself, or null if this browser can't give it out
export async function exportKey() {
  const { key } = await api.storage.session.get('key');
  if (key) return fromB64(key);
  const k = await get('key');
  return k?.extractable ? new Uint8Array(await crypto.subtle.exportKey('raw', k)) : null;
}
export const saveRows = (rows) => set('rows', rows);
export const loadRows = async () => (await get('rows')) ?? [];

export async function wipe() {
  await api.storage.session.clear();
  await kv('readwrite', (s) => s.clear());
}

const DEFAULTS = { mode: 'instant', paused: [] };
export async function settings() {
  return { ...DEFAULTS, ...(await api.storage.local.get(Object.keys(DEFAULTS))) };
}
export const saveSettings = (patch) => api.storage.local.set(patch);
// Counts only: which snippet (by its random id), how many times, how many characters.
const usageKey = (uid) => `usage:${uid}`;
export const loadUsage = async (uid) =>
  (await api.storage.local.get(usageKey(uid)))[usageKey(uid)] ?? { since: null, count: 0, characters: 0, by: {} };
export const dropUsage = (uid) => api.storage.local.remove(usageKey(uid));
let counting = Promise.resolve(); // one at a time, so quick uses don't overwrite each other
export const addUsage = (uid, id, characters) => (counting = counting.catch(() => {}).then(async () => {
  const u = await loadUsage(uid);
  await api.storage.local.set({ [usageKey(uid)]: {
    since: u.since ?? Date.now(), count: u.count + 1, characters: u.characters + characters, by: { ...u.by, [id]: (u.by[id] ?? 0) + 1 },
  } });
}));

// Tells open tabs and extension pages to ask for the latest shortcuts.
export const announce = () => api.storage.local.set({ rev: Date.now() + Math.random() });
