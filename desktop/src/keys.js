// Runs the small helper (keys/) that watches typing and presses keys.
import { app, systemPreferences } from 'electron';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { join } from 'node:path';

const MAC = process.platform === 'darwin';
const FILE = MAC ? 'snipo-keys' : 'snipo-keys.exe';
const PATH = app.isPackaged ? join(process.resourcesPath, FILE) : join(app.getAppPath(), 'bin', FILE);
const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/\r\n?/g, '\n').replace(/\n/g, '\\n').replace(/\t/g, '\\t');
const unesc = (s) => s.replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c === 't' ? '\t' : c));

let child = null; let wanted = false; let timer = null; let fails = 0; let handle = () => {};
export let working = false;
// A Mac asks the user before an app may see and press keys in other apps
export const allowed = () => !MAC || systemPreferences.isTrustedAccessibilityClient(false);
export const askPermission = () => MAC && systemPreferences.isTrustedAccessibilityClient(true);

export const send = (...parts) => { if (child?.stdin.writable) child.stdin.write(parts.map(esc).join('\t') + '\n'); };
const again = (ms) => { clearTimeout(timer); timer = setTimeout(run, ms); };
function run() {
  if (!wanted || child) return;
  if (!allowed()) { again(1500); return; }
  const c = child = spawn(process.env.SNIPO_TEST_KEYS && !app.isPackaged ? process.env.SNIPO_TEST_KEYS : PATH, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  const gone = () => {
    if (child !== c) return;
    child = null; working = false; handle('stopped');
    if (wanted) again(Math.min(30_000, 500 * 2 ** fails++));
  };
  c.on('error', gone); c.on('exit', gone); c.stdin.on('error', () => {});
  createInterface({ input: c.stdout }).on('line', (l) => {
    const [type, ...rest] = l.split('\t').map(unesc);
    if (type === 'ready') { working = true; setTimeout(() => { if (child === c) fails = 0; }, 10_000); }
    handle(type, ...rest);
  });
}
export function start(fn) { handle = fn; wanted = true; run(); }
export function stop() { wanted = false; clearTimeout(timer); child?.kill(); }
