import * as V from './lib/vault.js';
import { UserError } from './lib/crypto.js';
import { api, settings } from './lib/store.js';
import { render } from './lib/render.js';
import { SITE } from './config.js';

// Web pages' content scripts may ask for these two things only. They learn the
// shortcuts, and the text of one snippet at the moment its shortcut is typed.
const onPaused = async (hosts) => {
  const { paused } = await settings();
  return Array.isArray(hosts) && hosts.some((h) => paused.includes(h));
};
const forPages = {
  async shortcuts({ hosts }) {
    if (await onPaused(hosts)) return { shortcuts: [] };
    return { shortcuts: await V.shortcuts(), mode: (await settings()).mode };
  },
  // A name to show beside each shortcut in the list under the caret.
  async labels({ hosts, shortcuts }) {
    if (!Array.isArray(shortcuts) || await onPaused(hosts)) return [];
    return Promise.all(shortcuts.slice(0, 6).map(async (s) => ({ shortcut: s, label: await V.labelFor(s) })));
  },
  // A page says whether shortcuts can work in it, which sets the toolbar icon.
  async here({ hosts, works }, sender) {
    if (!sender.tab?.id || sender.frameId) return;
    const why = !works ? 'Snipo doesn’t work in this app'
      : await onPaused(hosts) ? 'Snipo is turned off on this site'
        : !(await V.signedIn()) ? 'Sign in to use Snipo' : '';
    const path = Object.fromEntries([16, 32, 48].map((n) => [n, `/icons/${why ? 'off-' : ''}${n}.png`]));
    await Promise.all([
      api.action.setIcon({ tabId: sender.tab.id, path }),
      api.action.setTitle({ tabId: sender.tab.id, title: why || 'Snipo' }),
    ]).catch(() => {}); // the tab was closed
  },
  async expand({ hosts, shortcut }) {
    if (await onPaused(hosts)) return null;
    const text = await V.textFor(shortcut);
    if (text === undefined) return null;
    const out = render(text);
    V.used(shortcut, out.text.length).catch(() => {});
    return out;
  },
};
// The toolbar popup and the account page on Snipo's own website
const forOwn = {
  view: V.view, sync: V.pull, signOut: V.signOut,
  signUp: V.signUp, signIn: V.signIn, confirmEmail: V.confirmEmail, resendCode: V.resendCode, sendReset: V.sendReset, reset: V.reset,
  changePassword: V.changePassword, renewRecovery: V.renewRecovery, deleteAccount: V.deleteAccount,
  save: V.save, trash: V.trash, restore: V.restore, remove: V.remove, emptyTrash: V.emptyTrash,
  saveFolder: V.saveFolder, removeFolder: V.removeFolder, usage: V.usage, importAll: V.importAll, saveMode: V.saveMode, setPaused: V.setPaused,
};
const fromSite = ({ url, frameId }) => { try { return frameId === 0 && new URL(url).origin === SITE; } catch { return false; } };
const HOME = api.runtime.getURL('');

api.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== api.runtime.id) return;
  const own = sender.url?.startsWith(HOME) || (msg?.site && fromSite(sender));
  const table = own ? forOwn : forPages;
  if (!Object.hasOwn(table, msg?.type)) return;
  table[msg.type](msg, sender).then(
    (value) => reply({ ok: true, value }),
    (e) => {
      if (!(e instanceof UserError)) console.error(e);
      reply({ ok: false, error: e instanceof UserError ? e.message : 'Something went wrong. Try again.' });
    });
  return true;
});

// Chrome starts content scripts only in pages that load from now on. After an
// install, update or switch-on, start them in the tabs that are already open.
// The session store is empty exactly then (and after signing out, harmlessly).
(async () => {
  if ((await api.storage.session.get('started')).started) return;
  await api.storage.session.set({ started: true });
  const { matches, js } = api.runtime.getManifest().content_scripts[0];
  for (const { id } of await api.tabs.query({ url: matches })) {
    api.scripting.executeScript({ target: { tabId: id, allFrames: true }, files: js }).catch(() => {}); // a page that allows no extensions
  }
})().catch(() => {});

api.runtime.onInstalled.addListener(({ reason }) => {
  api.alarms.create('sync', { periodInMinutes: 10 });
  if (reason === 'install') api.tabs.create({ url: `${SITE}/account` });
});
api.runtime.onStartup.addListener(() => {
  api.alarms.create('sync', { periodInMinutes: 10 });
  V.pull().catch(() => {});
});
api.alarms.onAlarm.addListener(() => V.pull().catch(() => {}));
