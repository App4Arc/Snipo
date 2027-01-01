// Snipo for Windows, Mac and Linux. Accounts, encryption and snippets are the browser
// extension's own code (../src/lib/vault.js), running here, out of the window's reach.
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, net, Notification, powerMonitor, protocol, screen, session, shell, Tray } from 'electron';
import { join, normalize, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as V from '../../src/lib/vault.js';
import { render } from '../../src/lib/render.js';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as S from './store.js';
import * as Keys from './keys.js';
import * as List from './list.js';
import { BROWSERS, nice, OWN, TERMINALS } from './apps.js';
import { asRoot, clear, download, findUpdate, replace } from './update.js';
import { browserSignIn, cancel } from './browser.js';

const MAC = process.platform === 'darwin'; const LINUX = process.platform === 'linux';
const STORE = !!process.windowsStore; // from the Microsoft Store, which updates Snipo and lets Windows start it
const ORIGIN = 'snipo://app';
const PAGES = join(import.meta.dirname, 'pages');
globalThis.fetch = (url, init) => net.fetch(url, init); // follows the system's proxy settings
if (!globalThis.navigator?.locks) Object.defineProperty(globalThis, 'navigator', { value: { locks: { request: (name, fn) => fn() } } });

let win = null; let tray = null; let quitting = false; let lastApp = '';
protocol.registerSchemesAsPrivileged([{ scheme: 'snipo', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => open());
  app.on('activate', () => open());
  app.on('before-quit', () => { quitting = true; });
  app.on('will-quit', () => { Keys.stop(); if (installing) putInPlace(); });
  app.on('window-all-closed', () => {}); // keeps working in the menu bar or tray
  app.whenReady().then(ready);
}

/* ---------- Settings of this computer ---------- */

// From macOS 27.3 an app has to be added to the list of permissions by hand
const newer = (v, major, minor) => { const [a, b = 0] = v.split('.').map(Number); return a > major || (a === major && b >= minor); };
async function desktop() {
  const s = await S.settings();
  return {
    mac: MAC, addByHand: MAC && newer(process.getSystemVersion(), 27, 3), version: app.getVersion(), build: BUILD, allowed: Keys.allowed(), working: Keys.working,
    on: s.on !== false, store: STORE, atLogin: STORE ? undefined : LINUX ? existsSync(autostart()) : app.getLoginItemSettings(login).openAtLogin, startLabel: START, denied: Keys.denied, browsers: s.inBrowsers !== false, suggest: s.suggest !== false, update: !!update, updating: busy, autoUpdate: s.autoUpdate !== false, updates: UPDATES || TEST_UPDATES, quiet: QUIET,
  };
}
const login = MAC ? {} : { args: ['--hidden'] };
const START = MAC ? 'Open at login' : LINUX ? 'Start with the computer' : 'Start with Windows';
const autostart = () => join(app.getPath('appData'), 'autostart', 'snipo.desktop');
function setAtLogin(openAtLogin) {
  if (!app.isPackaged || STORE) return;
  if (!LINUX) app.setLoginItemSettings({ openAtLogin, ...login });
  else if (!openAtLogin) rmSync(autostart(), { force: true });
  else {
    mkdirSync(join(app.getPath('appData'), 'autostart'), { recursive: true });
    writeFileSync(autostart(), `[Desktop Entry]\nType=Application\nName=Snipo\nIcon=snipo\nExec="${process.execPath}" --ozone-platform=x11 --hidden\nX-GNOME-Autostart-enabled=true\n`);
  }
}
// Windows keeps the switch for apps from the Store (assets/store-startup.xml)
const startupSettings = () => { if (STORE) shell.openExternal('ms-settings:startupapps'); };
async function setDesktop(patch) {
  if (typeof patch.atLogin === 'boolean') setAtLogin(patch.atLogin);
  if (typeof patch.on === 'boolean') await S.saveSettings({ on: patch.on });
  if (typeof patch.browsers === 'boolean') await S.saveSettings({ inBrowsers: patch.browsers });
  if (typeof patch.suggest === 'boolean') await S.saveSettings({ suggest: patch.suggest });
  if (typeof patch.autoUpdate === 'boolean') { await S.saveSettings({ autoUpdate: patch.autoUpdate }); if (patch.autoUpdate) fetchUpdate(); }
  await S.announce();
}

/* ---------- New versions ---------- */

const BUILD = JSON.parse(readFileSync(join(app.getAppPath(), 'package.json'), 'utf8')).buildNumber;
const UPDATES = app.isPackaged && !STORE;
const TEST_UPDATES = !app.isPackaged && !!process.env.SNIPO_TEST_LATEST;
// Only Windows updates unnoticed. A Mac asks for the typing permission again, Linux for the password.
const QUIET = process.platform === 'win32' || (TEST_UPDATES && process.env.SNIPO_TEST_QUIET === '1');
let update = null; // { version, build, id, url, name, size, sha }
let file = null; // the checked download of it
let busy = false; let installing = false;
async function checkUpdate() {
  const found = await findUpdate({ version: app.getVersion(), build: BUILD }).catch(() => null);
  if (!found) return;
  if (found.id === update?.id) { if ((await S.settings()).autoUpdate !== false) fetchUpdate(); return; }
  update = found; file = null;
  tell();
  const s = await S.settings();
  if (s.autoUpdate !== false) { await fetchUpdate(); if (file && QUIET && s.tried !== found.id) return; } // see whenQuiet
  // The system's own message comes once for each version; the window and the menu keep showing it
  if (s.told === found.id) return;
  await S.saveSettings({ told: found.id });
  say('A new version of Snipo is ready', 'Click to update.', getUpdate);
}
let notification; // kept, or the click could get lost
function say(title, body, click) {
  if (!Notification.isSupported()) return;
  notification = new Notification({ title, body });
  notification.on('click', click);
  notification.show();
}
let fetching = null;
const fetchUpdate = () => (fetching ??= (async () => {
  const u = update;
  if (!u || file) return;
  const f = await download(u).catch((e) => { console.error(e); return null; });
  if (u === update) file = f;
})().finally(() => { fetching = null; }));
// "Update now": downloads if needed, then installs. Opens the download if Snipo can't do it.
async function getUpdate() {
  if (!update || busy) return;
  busy = true; tell();
  const u = update;
  try {
    await fetchUpdate();
    if (!file) shell.openExternal(u.url);
    else if (LINUX && app.isPackaged) { if (await asRoot(u, file)) { clear(); restart(); } }
    else install();
  } finally { busy = false; tell(); }
}
function restart() { app.relaunch({ args: [...process.argv.slice(1).filter((a) => !/^--(hidden|updated|update-failed)$/.test(a)), '--updated'] }); app.quit(); }
function install() { installing = true; app.quit(); } // goes on in will-quit, unless unsaved changes keep Snipo open
function putInPlace() {
  if (app.isPackaged) replace(update, file); else writeFileSync(join(app.getPath('userData'), 'installed'), file);
}
// Windows: once nobody has touched the computer for a minute and Snipo's window is closed.
// Only one try for each version; after that the button is left.
async function whenQuiet() {
  const s = await S.settings();
  if (!QUIET || !file || busy || installing || win?.isVisible() || s.autoUpdate === false || s.tried === update.id || powerMonitor.getSystemIdleTime() < (TEST_UPDATES ? 0 : 60)) return;
  await S.saveSettings({ tried: update.id });
  install();
}
async function afterUpdate() { // the first start after one
  if (process.argv.includes('--updated')) {
    setTimeout(clear, 60_000); // the installer may still be running
    say(`Snipo was updated to ${app.getVersion()}`, Keys.allowed() ? 'Your snippets and settings are as before.' : 'Click to let it type in other apps again.', () => open());
  } else if (process.argv.includes('--update-failed')) say('Snipo could not update itself', 'Click to open Snipo and download the new version.', () => open());
}

/* ---------- Typing in other apps ---------- */

async function teach() { // what the helper should look for, and where
  const s = await S.settings();
  Keys.send('off', ...OWN, ...s.paused, ...(s.inBrowsers === false ? BROWSERS : []));
  Keys.send('nolist', ...TERMINALS);
  Keys.send('list', s.suggest === false ? 'off' : 'on');
  Keys.send('codes', s.mode, ...(s.on === false ? [] : await V.shortcuts()));
}
async function heard(type, ...a) {
  if (type === 'ready') { await teach(); tell(); }
  else if (type === 'stopped') { List.hide(); tell(); }
  else if (type === 'app') { if (!OWN.includes(a[0])) { lastApp = a[0]; menu(); } }
  else if (type === 'none') { offers++; List.hide(); }
  else if (type === 'away') { if (!List.under(screen.getCursorScreenPoint())) Keys.send('close'); }
  else if (type === 'offer') {
    const mine = ++offers; const [x, y, h, known, chosen, ...codes] = a;
    const items = await Promise.all(codes.map(async (shortcut) => ({ shortcut, label: await V.labelFor(shortcut).catch(() => '') })));
    if (mine === offers) List.show({ x: +x, y: +y, h: +h, known: known === '1' }, items, +chosen);
  } else if (type === 'fire') {
    const [n, shortcut] = a;
    const text = await V.textFor(shortcut);
    if (text === undefined) { Keys.send('cancel', n); return; }
    const out = render(text); const spaced = (await S.settings()).mode === 'space';
    const back = [...new Intl.Segmenter().segment(out.after)].length;
    Keys.send('insert', n, Math.min(back, 2000), out.text + (spaced && !out.after ? ' ' : ''));
    V.used(shortcut, out.text.length).catch(() => {});
  }
}
let offers = 0;

/* ---------- The window ---------- */

const web = { preload: join(import.meta.dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, spellcheck: false };
function open(hash) {
  if (!app.isReady()) return;
  if (!win) {
    // On a Mac the green button fills the screen but keeps the window's own bar: in full screen
    // macOS slides that bar over Snipo's logo and account button.
    win = new BrowserWindow({ fullscreenable: !MAC, width: 980, height: 660, minWidth: 400, minHeight: 420, title: 'Snipo', backgroundColor: '#ffffff', autoHideMenuBar: true, icon: MAC ? undefined : join(PAGES, 'icon.png'), webPreferences: web });
    win.on('close', (e) => { if (!quitting) { e.preventDefault(); win.hide(); win.webContents.send('go', 'closed'); if (MAC) app.dock.hide(); } });
    win.on('closed', () => { win = null; });
    win.on('focus', () => sync());
    win.webContents.on('will-prevent-unload', (e) => {
      if (installing && !win.isVisible()) { quitting = installing = false; return; } // not over unsaved changes
      const leave = dialog.showMessageBoxSync(win, { message: 'Quit without saving your changes?', buttons: ['Quit', 'Cancel'], cancelId: 1, defaultId: 1 }) === 0;
      if (leave) e.preventDefault(); else quitting = installing = false;
    });
    win.loadURL(`${ORIGIN}/account${hash ?? ''}`);
  } else if (hash) win.webContents.send('go', hash);
  if (MAC) app.dock.show();
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
}
const tell = () => { win?.webContents.send('changed'); menu(); };
let syncing = null;
const sync = () => (syncing ??= V.pull().catch(() => {}).finally(() => { syncing = null; }));

let last = '';
async function menu() {
  if (!tray) return;
  const [d, s, inside] = await Promise.all([desktop(), S.settings(), V.signedIn()]);
  const paused = s.paused.includes(lastApp) || (BROWSERS.includes(lastApp) && !d.browsers);
  const now = JSON.stringify([d, paused, inside, lastApp]);
  if (now === last) return; // rebuilding a menu closes it
  last = now;
  tray.setToolTip(!inside ? 'Snipo: signed out' : !d.allowed ? 'Snipo needs your permission' : d.on ? 'Snipo' : 'Snipo is off');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: inside ? 'Open Snipo' : 'Sign in', click: () => open() },
    { label: d.updating ? 'Updating…' : 'Update now…', visible: !!d.update, enabled: !d.updating, click: getUpdate },
    { label: 'New snippet', visible: inside, click: () => open('#new') },
    { type: 'separator' },
    { label: 'Allow typing in other apps…', visible: !d.allowed, click: () => permission() },
    { label: 'Replace shortcuts', type: 'checkbox', checked: d.on, click: () => setDesktop({ on: !d.on }) },
    { label: 'Show suggestions', type: 'checkbox', visible: d.on, checked: d.suggest, click: () => setDesktop({ suggest: !d.suggest }) },
    { label: `In ${nice(lastApp)}`, type: 'checkbox', visible: !!lastApp && d.on, checked: !paused, click: () => appOn(lastApp, paused) },
    { label: `${START}…`, visible: STORE, click: startupSettings },
    { label: START, visible: !STORE, type: 'checkbox', checked: d.atLogin, click: () => setDesktop({ atLogin: !d.atLogin }) },
    { type: 'separator' },
    { label: 'Quit Snipo', click: () => app.quit() },
  ]));
}
async function appOn(name, on) {
  // Turning on one browser when all are off turns on browsers
  if (on && BROWSERS.includes(name) && (await S.settings()).inBrowsers === false) await S.saveSettings({ inBrowsers: true });
  await V.setPaused({ host: name, paused: !on });
}
function permission() {
  Keys.askPermission();
  shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility');
}

/* ---------- What the window may ask for ---------- */

const TABLE = {
  view: async () => { const v = await V.view(); return { ...v, pausedNames: Object.fromEntries(v.paused.map((p) => [p, nice(p)])) }; },
  sync: V.pull, signOut: V.signOut,
  signUp: V.signUp, signIn: V.signIn, confirmEmail: V.confirmEmail, resendCode: V.resendCode, sendReset: V.sendReset, reset: V.reset,
  changePassword: V.changePassword, renewRecovery: V.renewRecovery, deleteAccount: V.deleteAccount,
  save: V.save, trash: V.trash, restore: V.restore, remove: V.remove, emptyTrash: V.emptyTrash,
  saveFolder: V.saveFolder, removeFolder: V.removeFolder, usage: V.usage, importAll: V.importAll, saveMode: V.saveMode, setPaused: V.setPaused,
  browserSignIn: () => browserSignIn((url) => shell.openExternal(url), async (data) => { await V.connected(data); open(); if (MAC) app.focus({ steal: true }); }),
  cancelBrowser: async () => cancel(),
  desktop, setDesktop, permission: async () => permission(), getUpdate, startupSettings: async () => startupSettings(),
};
ipcMain.handle('ask', async (e, type, data) => {
  if (e.sender !== win?.webContents || !e.senderFrame?.url.startsWith(ORIGIN + '/') || !Object.hasOwn(TABLE, type)) return { ok: false, error: 'Not allowed.' };
  try { return { ok: true, value: await TABLE[type](data ?? {}) }; }
  catch (x) {
    if (!(x instanceof V.UserError)) console.error(x);
    return { ok: false, error: x instanceof V.UserError ? x.message : 'Something went wrong. Try again.' };
  }
});

/* ---------- Start ---------- */

const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
async function serve(req) {
  const path = decodeURIComponent(new URL(req.url).pathname);
  const file = normalize(join(PAGES, path === '/account' ? 'account.html' : path));
  if (!file.startsWith(PAGES + sep)) return new Response('', { status: 404 });
  const res = await net.fetch(pathToFileURL(file).href).catch(() => null);
  if (!res) return new Response('', { status: 404 });
  const headers = new Headers(res.headers); headers.set('Content-Security-Policy', CSP); headers.set('Cache-Control', 'no-store');
  return new Response(res.body, { headers });
}
app.on('web-contents-created', (e, c) => {
  c.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  c.on('will-navigate', (x) => {
    if (x.url === 'mailto:mail@app4arc.com') shell.openExternal(x.url);
    if (!x.url.startsWith(ORIGIN + '/')) x.preventDefault();
  });
  c.on('will-attach-webview', (x) => x.preventDefault());
});

async function ready() {
  app.setAboutPanelOptions({ applicationName: 'Snipo', applicationVersion: app.getVersion(), version: String(BUILD), copyright: '© 2026 App4Arc', credits: 'Developed by App4Arc\napp4arc.com  ·  mail@app4arc.com', website: 'https://app4arc.com' });
  if (process.platform === 'win32' && !STORE) app.setAppUserModelId('com.app4arc.snipo');
  protocol.handle('snipo', serve);
  // No spelling dictionaries fetched from Google
  session.defaultSession.setSpellCheckerLanguages([]); session.defaultSession.setSpellCheckerEnabled(false);
  session.defaultSession.setPermissionRequestHandler((c, what, done) => done(what === 'clipboard-sanitized-write'));
  Menu.setApplicationMenu(MAC ? Menu.buildFromTemplate([
    { role: 'appMenu' }, { role: 'editMenu' }, { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'close' }] },
  ]) : null);
  const image = nativeImage.createFromPath(join(PAGES, MAC ? 'trayTemplate.png' : 'tray.png'));
  tray = new Tray(image);
  if (!MAC) tray.on('click', () => open());
  List.make(`${ORIGIN}/list.html`, (row) => Keys.send('pick', row));
  S.onAnnounce(() => { teach(); tell(); });
  if (!(await S.settings()).started) { setAtLogin(true); await S.saveSettings({ started: true }); }
  await menu();
  Keys.start(heard);
  const hidden = process.argv.includes('--hidden') || (MAC && app.getLoginItemSettings().wasOpenedAtLogin);
  if ((process.argv.includes('--updated') && Keys.allowed()) || (hidden && await V.signedIn())) { if (MAC) app.dock.hide(); } else open();
  sync();
  setInterval(sync, 10 * 60_000);
  if (UPDATES || TEST_UPDATES) { afterUpdate(); checkUpdate(); setInterval(checkUpdate, 6 * 3600_000); setInterval(whenQuiet, TEST_UPDATES ? 500 : 30_000); }
  powerMonitor.on('resume', () => setTimeout(() => { sync(); if (UPDATES) checkUpdate(); }, 5000));
  if (MAC) { let was = Keys.allowed(); setInterval(() => { if (Keys.allowed() !== was) { was = !was; tell(); } }, 1500); }
}
