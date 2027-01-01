// The desktop app's stand-in for ../src/lib/store.js. The sign-in and vault key
// are locked by the system (Keychain on Mac, DPAPI on Windows) before they are
// written. Snippets are stored as they come from the server: encrypted.
import { app, safeStorage } from 'electron';
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fromB64, importKey, toB64 } from '../../src/lib/crypto.js';

const file = (name) => join(app.getPath('userData'), name);
const read = (name) => { try { return readFileSync(file(name)); } catch { return null; } };
const json = (name, or) => { try { return JSON.parse(read(name)); } catch { return or; } };
// Written beside the old file first, so a crash can't leave half a file
const write = (name, data) => { writeFileSync(file(name) + '.new', data, { mode: 0o600 }); renameSync(file(name) + '.new', file(name)); };

const memory = new Map();
export const api = {
  storage: {
    session: {
      async get(keys) { return Object.fromEntries([keys].flat().filter((k) => memory.has(k)).map((k) => [k, memory.get(k)])); },
      async set(values) { for (const [k, v] of Object.entries(values)) memory.set(k, v); },
      async remove(k) { memory.delete(k); },
    },
  },
};

let account = null; let rawKey = null; let rows = null; // rawKey: base64
export async function saveAccount(a, key) {
  account = a;
  if (key) rawKey = toB64(key);
  if (!a.remember || !(await safeStorage.isAsyncEncryptionAvailable())) return;
  write('account', await safeStorage.encryptStringAsync(JSON.stringify({ account, rawKey })));
}
export async function loadAccount() {
  if (!account) {
    const locked = read('account');
    if (!locked) return null;
    try { ({ account, rawKey } = JSON.parse((await safeStorage.decryptStringAsync(locked)).result)); }
    catch { return null; } // copied from another computer, or access was refused
  }
  return { account, key: await importKey(fromB64(rawKey)) };
}
export const exportKey = async () => null; // only the website signs in another program
export async function saveRows(r) { rows = r; if (account?.remember) write('snippets', JSON.stringify(r)); }
export async function loadRows() { return rows ?? json('snippets', []); }
export async function wipe() {
  account = rawKey = rows = null; memory.clear();
  for (const f of ['account', 'snippets']) rmSync(file(f), { force: true });
}

const DEFAULTS = { mode: 'instant', paused: [] };
let local = null;
const settingsNow = () => (local ??= json('settings', {}));
const change = (patch) => { local = { ...settingsNow(), ...patch }; write('settings', JSON.stringify(local, null, 2)); };
export async function settings() { return { ...DEFAULTS, ...settingsNow() }; }
export async function saveSettings(patch) { change(patch); }

const usageKey = (uid) => `usage:${uid}`;
export const loadUsage = async (uid) => settingsNow()[usageKey(uid)] ?? { since: null, count: 0, characters: 0, by: {} };
export const dropUsage = async (uid) => change({ [usageKey(uid)]: undefined });
export async function addUsage(uid, id, characters) {
  const u = await loadUsage(uid);
  change({ [usageKey(uid)]: { since: u.since ?? Date.now(), count: u.count + 1, characters: u.characters + characters, by: { ...u.by, [id]: (u.by[id] ?? 0) + 1 } } });
}

const listeners = [];
export const onAnnounce = (fn) => listeners.push(fn);
export async function announce() { for (const fn of listeners) fn(); }
