// Accounts and snippets. Runs only in the background script.
import * as C from './crypto.js';
import * as S from './store.js';
import * as B from './supabase.js';
import { SUPABASE_URL } from '../config.js';
const { UserError } = C;
export { UserError };

let state;          // { account, key, items: Map(id -> snippet or folder), damaged }
let loading;        // the first load, shared by everyone who asks at once
let refreshing;     // the token refresh, likewise

async function openRows(account, key, rows) {
  const items = new Map();
  let damaged = 0;
  await Promise.all(rows.map(async (r) => {
    try { items.set(r.id, { ...(await C.openSnippet(key, account.uid, r.id, r.ciphertext)), id: r.id, rev: r.rev }); }
    catch { damaged++; }
  }));
  return { items, damaged };
}
// One encrypted row is a folder { type: 'folder', name } or a snippet
// { shortcut, name, text, folder, deleted }. `deleted` is when it went to the trash.
const folders = (s) => [...s.items.values()].filter((x) => x.type === 'folder');
const live = (s) => [...s.items.values()].filter((x) => x.type !== 'folder' && !x.deleted);
const trashed = (s) => [...s.items.values()].filter((x) => x.type !== 'folder' && x.deleted);
const inFolder = (s, id) => (s.items.get(id)?.type === 'folder' ? id : '');
async function load() {
  if (state) return state;
  loading ??= (async () => {
    const saved = await S.loadAccount();
    if (saved) state = { ...saved, ...(await openRows(saved.account, saved.key, await S.loadRows())) };
  })().finally(() => { loading = null; });
  await loading;
  return state;
}
async function need() {
  const s = await load();
  if (!s) throw new UserError('Sign in first.');
  return s;
}

// Until 2026-12-29 the accounts lived in another Supabase project. A sign-in from there is no use here.
const MOVED = 'https://uigkdshyiwcyahiaktrd.supabase.co';
function fromOldServer(access) {
  try { return JSON.parse(atob(access.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).iss.startsWith(MOVED); } catch { return false; }
}
async function token() {
  const s = await need();
  if (fromOldServer(s.account.access)) {
    if (state === s) await forget();
    throw new UserError('Snipo moved to a new server. Sign in again with the same email and password.');
  }
  if (s.account.expires - Date.now() > 60_000) return s.account.access;
  // A refresh token works once. Another tab of the website may have used it already.
  refreshing ??= navigator.locks.request('snipo-refresh', async () => {
    try {
      const saved = (await S.loadAccount())?.account;
      if (saved?.uid === s.account.uid && saved.expires > s.account.expires) s.account = saved;
      if (s.account.expires - Date.now() > 60_000) return;
      const fresh = await B.refresh(s.account.refresh);
      s.account = { ...s.account, ...fresh };
      if (state === s) await S.saveAccount(s.account);
    } catch (e) {
      if (e instanceof B.HttpError && [400, 401, 403].includes(e.status)) {
        if (state === s) await forget();
        throw new UserError('You were signed out. Sign in again.');
      }
      throw e;
    }
  }).finally(() => { refreshing = null; });
  await refreshing;
  return s.account.access;
}
// Another tab of the website changed something: read it again.
export function reread() { state = null; }
async function forget() {
  state = null;
  await S.wipe();
  await S.announce();
}

const checkPassword = (p) => {
  if (p.length < 12) throw new UserError('Use at least 12 characters. A few random words work well.');
};
const getVault = async (session) =>
  (await B.call(`/rest/v1/vaults?user_id=eq.${session.uid}&select=*`, { token: session.access }))[0];
const patchVault = async (session, body) => {
  const rows = await B.call(`/rest/v1/vaults?user_id=eq.${session.uid}`, {
    method: 'PATCH', token: session.access, body, headers: { Prefer: 'return=representation' },
  });
  if (rows.length !== 1) throw new UserError('Your account’s key could not be updated. Nothing was changed.');
};

async function createVault(session, wrapKey) {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const recoveryKey = C.newRecoveryKey();
  await B.call('/rest/v1/vaults', {
    method: 'POST', token: session.access,
    body: {
      wrapped_key: await C.seal(wrapKey, raw, C.passwordLabel(session.uid)),
      wrapped_key_recovery: await C.seal(await C.recoveryWrapKey(recoveryKey), raw, C.recoveryLabel(session.uid)),
    },
  });
  return { raw, recoveryKey };
}
async function unwrap(vault, wrapKey, uid) {
  for (const sealed of [vault.wrapped_key, vault.wrapped_key_pending]) {
    if (!sealed) continue;
    try { return await C.open(wrapKey, sealed, C.passwordLabel(uid)); } catch { /* try the next */ }
  }
  throw new UserError('Your password is right, but it doesn’t open your snippets. Use “Forgot password” and your recovery key.');
}
async function begin(session, raw, remember) {
  await S.wipe();
  const account = { ...session, remember };
  await S.saveAccount(account, raw);
  state = { account, key: await C.importKey(raw), items: new Map(), damaged: 0 };
  await pull();
}
const signInWith = async (email, keys, remember) =>
  enter(await B.signIn(C.normalizeEmail(email), keys.loginKey), keys, remember);
async function enter(session, keys, remember) {
  let vault = await getVault(session);
  let raw, recoveryKey;
  if (!vault) {
    try { ({ raw, recoveryKey } = await createVault(session, keys.wrapKey)); }
    catch (e) { // another device got there first
      if (e.code !== '23505') throw e;
      vault = await getVault(session);
    }
  }
  raw ??= await unwrap(vault, keys.wrapKey, session.uid);
  await begin(session, raw, remember);
  return { recoveryKey };
}

// Puts the new wrapped key in the pending slot first, so whichever step is cut
// off, the password that works for signing in also opens the snippets.
async function replacePassword(session, raw, keys, current) {
  const wrapped = await C.seal(keys.wrapKey, raw, C.passwordLabel(session.uid));
  await patchVault(session, { wrapped_key_pending: wrapped });
  await B.setPassword(session.access, keys.loginKey, current);
  await patchVault(session, { wrapped_key: wrapped, wrapped_key_pending: null });
}

export async function signUp({ email, password, remember }) {
  checkPassword(password);
  const keys = await C.deriveFromPassword(email, password);
  const res = await B.signUp(C.normalizeEmail(email), keys.loginKey);
  if (!res.access_token) return { confirm: true };
  return signInWith(email, keys, remember);
}
export async function signIn({ email, password, remember }) {
  const keys = await C.deriveFromPassword(email, password);
  try { return await signInWith(email, keys, remember); }
  catch (e) {
    if (e.code !== 'email_not_confirmed') throw e;
    await B.resendCode(C.normalizeEmail(email));
    return { confirm: true };
  }
}
// Finishes a sign-up with the code from the email.
export async function confirmEmail({ email, password, code, remember }) {
  const keys = await C.deriveFromPassword(email, password);
  return enter(await B.verifyEmail('signup', C.normalizeEmail(email), code), keys, remember);
}
export const resendCode = async ({ email }) => { await B.resendCode(C.normalizeEmail(email)); };
export const sendReset = async ({ email }) => { await B.sendReset(C.normalizeEmail(email)); };

let resetSession; // the email code works once, so a mistyped recovery key must not use it up
export async function reset({ email, code, recoveryKey, erase, password, remember }) {
  checkPassword(password);
  email = C.normalizeEmail(email);
  const recovery = erase ? null : await C.recoveryWrapKey(recoveryKey);
  resetSession ??= (await S.api.storage.session.get('reset')).reset;
  if (resetSession?.email !== email || resetSession.expires < Date.now()) {
    resetSession = await B.verifyEmail('recovery', email, code);
    await S.api.storage.session.set({ reset: resetSession });
  }
  const session = resetSession;
  const keys = await C.deriveFromPassword(email, password);
  const vault = await getVault(session);
  if (vault && !erase) {
    let raw;
    try { raw = await C.open(recovery, vault.wrapped_key_recovery, C.recoveryLabel(session.uid)); }
    catch { throw new UserError('That recovery key doesn’t match this account.'); }
    await replacePassword(session, raw, keys);
  } else {
    await B.setPassword(session.access, keys.loginKey);
    if (erase) {
      await B.call(`/rest/v1/snippets?user_id=eq.${session.uid}`, { method: 'DELETE', token: session.access });
      await B.call(`/rest/v1/vaults?user_id=eq.${session.uid}`, { method: 'DELETE', token: session.access });
    }
  }
  await B.signOut(session.access, 'others').catch(() => {});
  resetSession = null;
  await S.api.storage.session.remove('reset');
  return signInWith(email, keys, remember);
}

// Checks the current password and returns what it opens.
async function confirmPassword(password) {
  const { account } = await need();
  const keys = await C.deriveFromPassword(account.email, password);
  let session;
  try { session = await B.signIn(account.email, keys.loginKey); }
  catch (e) { throw e.code === 'invalid_credentials' ? new UserError('That isn’t your current password.') : e; }
  return { session, keys, raw: await unwrap(await getVault(session), keys.wrapKey, session.uid), remember: account.remember };
}
export async function changePassword({ current, password }) {
  checkPassword(password);
  const c = await confirmPassword(current);
  await replacePassword(c.session, c.raw, await C.deriveFromPassword(c.session.email, password), c.keys.loginKey);
  await B.signOut(c.session.access, 'others').catch(() => {});
  await begin(c.session, c.raw, c.remember);
}
export async function renewRecovery({ current }) {
  const c = await confirmPassword(current);
  const recoveryKey = C.newRecoveryKey();
  await patchVault(c.session, {
    wrapped_key_recovery: await C.seal(await C.recoveryWrapKey(recoveryKey), c.raw, C.recoveryLabel(c.session.uid)),
  });
  await B.signOut(c.session.access, 'local').catch(() => {});
  return { recoveryKey };
}
export async function signOut() {
  if (!(await load())) return;
  const access = await token().catch(() => null);
  await forget();
  if (access) await B.signOut(access, 'local').catch(() => {});
}
export async function deleteAccount({ current }) {
  const c = await confirmPassword(current);
  await B.call('/rest/v1/rpc/delete_my_account', { method: 'POST', token: c.session.access, body: {} });
  await S.dropUsage(c.session.uid);
  await forget();
}

/* ---------- Signing in the desktop app from the browser ---------- */

// The website's half: what the app needs to sign in by itself, sealed for that app only.
// Returns { password: true } if this browser has to ask for the password once.
export async function connect({ key, state: id, password }) {
  const s = await need();
  let raw;
  if (password) {
    const c = await confirmPassword(password);
    raw = c.raw;
    await B.signOut(c.session.access, 'local').catch(() => {});
    await S.saveAccount(s.account, raw);
  } else raw = await S.exportKey();
  if (!raw) return { password: true };
  const { code } = await B.call('/functions/v1/connect', { method: 'POST', token: await token(), body: {} });
  return { sealed: await C.sealTo(key, id, { uid: s.account.uid, code, raw: C.toB64(raw) }) };
}
// The app's half: a sign-in of its own, so signing out of one leaves the other.
export async function connected({ uid, code, raw }) {
  const session = await B.verifyCode(code);
  if (session.uid !== uid) throw new UserError('Sign in again in your browser.');
  await begin(session, C.fromB64(raw), true);
}

export async function pull() {
  if (!(await load())) return;
  const t = await token();
  const s = state;
  const rows = await B.allRows('/rest/v1/snippets?select=id,ciphertext,rev', t);
  const opened = await openRows(s.account, s.key, rows);
  if (state !== s) return; // signed out meanwhile
  Object.assign(s, opened);
  await S.saveRows(rows);
  await S.announce();
}

const clean = (d) => {
  const out = { shortcut: String(d.shortcut ?? '').trim(), name: String(d.name ?? '').trim().slice(0, 100), text: String(d.text ?? '') };
  if (out.shortcut.length < 2 || out.shortcut.length > 32) throw new UserError('A shortcut needs 2 to 32 characters.');
  if (/\s/.test(out.shortcut)) throw new UserError('A shortcut can’t contain spaces.');
  if (!out.text) throw new UserError('Add the text this shortcut should type.');
  if (out.text.length > 20000) throw new UserError('Text can be up to 20,000 characters.');
  return out;
};
const byShortcut = (s, shortcut) => live(s).find((x) => x.shortcut === shortcut);
const checkFree = (s, shortcut, id) => {
  const other = byShortcut(s, shortcut);
  if (other && other.id !== id) throw new UserError(`${shortcut} is already used by another snippet.`);
};

// Encrypts one snippet or folder and stores it, new or in place of the old one.
async function put(s, id, data) {
  const old = id && s.items.get(id);
  const newId = old ? id : crypto.randomUUID();
  const ciphertext = await C.sealSnippet(s.key, s.account.uid, newId, data);
  const t = await token();
  const rows = await B.call(
    old ? `/rest/v1/snippets?id=eq.${id}&rev=eq.${old.rev}&select=id,ciphertext,rev` : '/rest/v1/snippets?select=id,ciphertext,rev',
    { method: old ? 'PATCH' : 'POST', token: t, body: old ? { ciphertext } : { id: newId, ciphertext }, headers: { Prefer: 'return=representation' } });
  if (!rows.length) {
    await pull();
    throw new UserError(s.items.has(id)
      ? 'This was changed on another device. Try again to replace that version.'
      : 'This was deleted on another device. Save again to keep it.');
  }
  s.items.set(newId, { ...data, id: newId, rev: rows[0].rev });
  await S.saveRows([...(await S.loadRows()).filter((r) => r.id !== newId), rows[0]]);
  await S.announce();
  return { id: newId };
}
async function erase(s, ids) {
  for (let i = 0; i < ids.length; i += 100) {
    await B.call(`/rest/v1/snippets?id=in.(${ids.slice(i, i + 100).map(encodeURIComponent)})`, { method: 'DELETE', token: await token() });
  }
  for (const id of ids) s.items.delete(id);
  await S.saveRows((await S.loadRows()).filter((r) => !ids.includes(r.id)));
  await S.announce();
}

export async function save({ id, folder, ...draft }) {
  const s = await need();
  const d = clean(draft);
  checkFree(s, d.shortcut, id);
  return put(s, id, { ...d, folder: inFolder(s, folder) });
}
const inTrash = (s, id) => {
  const x = s.items.get(id);
  if (!x?.deleted) throw new UserError('This snippet isn’t in the trash any more.');
  return x;
};
export async function trash({ id }) {
  const s = await need();
  const x = s.items.get(id);
  if (!x || x.type === 'folder' || x.deleted) throw new UserError('This snippet was already deleted.');
  await put(s, id, { shortcut: x.shortcut, name: x.name, text: x.text, folder: x.folder, deleted: Date.now() });
}
export async function restore({ id }) {
  const s = await need();
  const x = inTrash(s, id);
  checkFree(s, x.shortcut, id);
  await put(s, id, { shortcut: x.shortcut, name: x.name, text: x.text, folder: inFolder(s, x.folder) });
}
export async function remove({ id }) {
  const s = await need();
  await erase(s, [inTrash(s, id).id]);
}
export async function emptyTrash() {
  const s = await need();
  await erase(s, trashed(s).map((x) => x.id));
}

const folderName = (v) => String(v ?? '').trim().slice(0, 60);
const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();
// The empty shortcut and text keep version 3.0 from stumbling over a folder.
const folderData = (name) => ({ type: 'folder', name, shortcut: '', text: '' });
export async function saveFolder({ id, name }) {
  const s = await need();
  name = folderName(name);
  if (!name) throw new UserError('Give the folder a name.');
  if (folders(s).some((f) => f.id !== id && sameName(f.name, name))) throw new UserError(`You already have a folder called ${name}.`);
  return put(s, id, folderData(name));
}
// Its snippets stay, outside any folder.
export async function removeFolder({ id }) {
  const s = await need();
  if (inFolder(s, id)) await erase(s, [id]);
}

export async function importAll({ items }) {
  const s = await need();
  if (!Array.isArray(items)) throw new UserError('That file isn’t a snippets export.');
  const taken = new Set(live(s).map((x) => x.shortcut));
  const known = new Map(folders(s).map((f) => [f.name.toLowerCase(), f.id]));
  const rows = [];
  let skipped = 0;
  let added = 0;
  for (const item of items) {
    let d;
    try { d = clean(item ?? {}); } catch { skipped++; continue; }
    if (taken.has(d.shortcut)) { skipped++; continue; }
    taken.add(d.shortcut);
    const add = async (data) => {
      const id = crypto.randomUUID();
      rows.push({ id, ciphertext: await C.sealSnippet(s.key, s.account.uid, id, data) });
      return id;
    };
    const name = folderName(item.folder);
    if (name && !known.has(name.toLowerCase())) known.set(name.toLowerCase(), await add(folderData(name)));
    await add({ ...d, folder: known.get(name.toLowerCase()) ?? '' });
    added++;
  }
  for (let i = 0; i < rows.length; i += 100) {
    await B.call('/rest/v1/snippets', { method: 'POST', token: await token(), body: rows.slice(i, i + 100) });
  }
  await pull();
  return { added, skipped };
}

export async function view() {
  const s = await load();
  const conf = await S.settings();
  return {
    server: SUPABASE_URL, mode: conf.mode, paused: conf.paused,
    email: s?.account.email, damaged: s?.damaged ?? 0,
    snippets: s ? live(s).map((x) => ({ ...x, folder: inFolder(s, x.folder) })).sort((a, b) => a.shortcut.localeCompare(b.shortcut)) : null,
    folders: s ? folders(s).map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)) : [],
    trash: s ? trashed(s).sort((a, b) => b.deleted - a.deleted) : [],
  };
}
export async function shortcuts() {
  const s = await load();
  return s ? live(s).map((x) => x.shortcut) : [];
}
export const signedIn = async () => !!(await load());
export async function labelFor(shortcut) {
  const s = await load();
  const x = s && byShortcut(s, shortcut);
  return x ? x.name || x.text.replace(/\s+/g, ' ').slice(0, 70) : '';
}
export async function textFor(shortcut) {
  const s = await load();
  return s ? byShortcut(s, shortcut)?.text : undefined;
}

// How often each snippet was used, kept on this computer only
export async function used(shortcut, length) {
  const s = await load();
  const x = s && byShortcut(s, shortcut);
  if (x) await S.addUsage(s.account.uid, x.id, Math.max(0, length - shortcut.length));
}
export async function usage() {
  return S.loadUsage((await need()).account.uid);
}

export async function saveMode({ mode }) {
  await S.saveSettings({ mode: mode === 'space' ? 'space' : 'instant' });
  await S.announce();
}
export async function setPaused({ host, paused }) {
  const list = new Set((await S.settings()).paused);
  paused ? list.add(host) : list.delete(host);
  await S.saveSettings({ paused: [...list].sort() });
  await S.announce();
}
