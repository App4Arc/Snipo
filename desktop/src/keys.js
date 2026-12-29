// Runs the small helper (keys/) that watches typing and presses keys.
import { app, systemPreferences } from 'electron';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { giveBack, lend } from './clip.js';

const MAC = process.platform === 'darwin';
const LINUX = process.platform === 'linux';
const path = (file) => (app.isPackaged ? join(process.resourcesPath, file) : join(app.getAppPath(), 'bin', file));
const PATH = path(process.platform === 'win32' ? 'snipo-keys.exe' : 'snipo-keys');
const TEST = !app.isPackaged && process.env.SNIPO_TEST_KEYS;
const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/\r\n?/g, '\n').replace(/\n/g, '\\n').replace(/\t/g, '\\t');
const unesc = (s) => s.replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c === 't' ? '\t' : c));

let child = null; let wanted = false; let timer = null; let fails = 0; let handle = () => {};
export let working = false;
export let denied = false; // Linux: the keyboard may not be read
// A Mac asks the user before an app may see and press keys in other apps
export const allowed = () => !MAC || systemPreferences.isTrustedAccessibilityClient(false);
export const askPermission = () => MAC && systemPreferences.isTrustedAccessibilityClient(true);

export const send = (...parts) => { if (child?.stdin.writable) child.stdin.write(parts.map(esc).join('\t') + '\n'); };

// Linux: a second helper knows the app in front, the keyboard layout and the text field
let look = null; let known = {}; // the last "front" and "layout" line
function runLook() {
  return new Promise((ready) => {
    const c = look = spawn(path('snipo-look'), [], { stdio: ['pipe', 'pipe', 'ignore'] });
    const gone = () => { if (look === c) look = null; ready(); };
    c.on('error', gone); c.on('exit', gone); c.stdin.on('error', () => {}); setTimeout(ready, 3000);
    createInterface({ input: c.stdout }).on('line', (l) => {
      const type = l.slice(0, l.indexOf('\t'));
      if (type !== 'spot') known[type] = l;
      if (type === 'layout') ready();
      if (child?.stdin.writable) child.stdin.write(l + '\n');
    });
  });
}
const tellLook = (l) => { if (look?.stdin.writable) look.stdin.write(l + '\n'); };
function helpLinux(type, n, text) { // what the first helper leaves to us
  if (type === 'ready') { denied = false; for (const l of Object.values(known)) child.stdin.write(l + '\n'); tellLook('twins'); return false; }
  if (type === 'denied') denied = true;
  else if (type === 'look') { if (look) tellLook('look\t' + n); else send('spot', n, 0, 0, 0, 0, 0, 0, ''); }
  else if (type === 'clip') { try { lend(text); } catch (e) { console.error(e); } send('clipped', n); }
  else if (type === 'unclip') { try { giveBack(); } catch (e) { console.error(e); } }
  else return false;
  return true;
}
const again = (ms) => { clearTimeout(timer); timer = setTimeout(run, ms); };
async function run() {
  if (!wanted || child) return;
  if (!allowed()) { again(1500); return; }
  if (LINUX && !TEST && !look) { await runLook(); if (!wanted || child) return; }
  const c = child = spawn(TEST || PATH, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  const gone = () => {
    if (child !== c) return;
    child = null; working = false; handle('stopped');
    if (wanted) again(Math.min(30_000, 500 * 2 ** fails++));
  };
  c.on('error', gone); c.on('exit', gone); c.stdin.on('error', () => {});
  createInterface({ input: c.stdout }).on('line', (l) => {
    const [type, ...rest] = l.split('\t').map(unesc);
    if (LINUX && helpLinux(type, ...rest)) return;
    if (type === 'ready') { working = true; setTimeout(() => { if (child === c) fails = 0; }, 10_000); }
    handle(type, ...rest);
  });
}
export function start(fn) { handle = fn; wanted = true; run(); }
export function stop() { wanted = false; clearTimeout(timer); child?.kill(); look?.kill(); }
