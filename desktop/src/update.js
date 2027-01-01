// Asks GitHub which version of Snipo is the newest, downloads and installs it. Nothing about the
// person is sent. The build number decides, since a version may be published again.
import { app } from 'electron';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, constants, createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { LINUX, MAC } from './install.js';

const REPO = 'App4Arc/snipo';
const FILES = /^https:\/\/github\.com\/(App4Arc|mahmudulmashrafe)\/snipo\/releases\/download\//i;
const from = (!app.isPackaged && process.env.SNIPO_TEST_LATEST) || `https://api.github.com/repos/${REPO}/releases/latest`;
export const isNewer = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
};
const KIND = process.platform === 'darwin' ? '.dmg' : process.platform === 'win32' ? '.exe' : existsSync('/usr/bin/dpkg') ? '.deb' : '.rpm';
// `build` counts up with every release; the release's text has a line "Build 5"
export const newer = (tag, text, own) => {
  const version = /^v(\d+\.\d+\.\d+)$/.exec(tag)?.[1]; const build = Number(/\bBuild (\d{1,9})\b/.exec(text ?? '')?.[1] ?? 0);
  return version && (build ? build > own.build : isNewer(version, own.version)) ? { version, build } : null;
};
export async function findUpdate(own) {
  const res = await fetch(from, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) return null;
  const { tag_name: tag, body, assets } = await res.json();
  const found = newer(tag, body, own);
  if (!found) return null;
  const { browser_download_url: url, name, size, digest } = assets.find((a) => a.name.endsWith(KIND)) ?? {};
  if (!url || !(FILES.test(url) || (TEST && url.startsWith('http://127.0.0.1:')))) return null;
  const sha = /^sha256:([0-9a-f]{64})$/.exec(digest ?? '')?.[1];
  return { ...found, id: `${found.version} ${found.build}`, url, size, sha, name: /^[\w.-]+$/.test(name) ? name : null };
}

const TEST = !app.isPackaged && !!process.env.SNIPO_TEST_LATEST;
const folder = () => join(app.getPath('userData'), 'updates');
const bundle = () => dirname(dirname(dirname(app.getPath('exe')))); // Snipo.app
const mayWrite = (path) => { try { accessSync(path, constants.W_OK); return true; } catch { return false; } };
// Where Snipo can't replace itself, the button opens the download as before
function can(u) {
  if (!u.sha || !u.name || !u.build || !(u.size > 0)) return false;
  if (TEST || process.platform === 'win32') return true;
  if (process.platform === 'darwin') return !/^\/Volumes\/|\/AppTranslocation\//.test(bundle()) && mayWrite(dirname(bundle())) && mayWrite(bundle());
  return existsSync('/usr/bin/pkexec');
}
const shaOf = async (file) => { const h = createHash('sha256'); await pipeline(createReadStream(file), h); return h.digest('hex'); };
// Resolves to the checked file, or to null if Snipo can't install it itself
export async function download(u) {
  if (!can(u)) return null;
  const file = join(folder(), u.name);
  mkdirSync(folder(), { recursive: true, mode: 0o700 });
  for (const f of readdirSync(folder())) if (f !== u.name) rmSync(join(folder(), f), { force: true, recursive: true });
  if (existsSync(file) && (await shaOf(file)) === u.sha) return file;
  const res = await fetch(u.url, { signal: AbortSignal.timeout(30 * 60_000) });
  if (!res.ok) throw new Error(`download: ${res.status}`);
  const hash = createHash('sha256'); let size = 0;
  const check = new Transform({ transform(part, e, next) { size += part.length; hash.update(part); next(size > u.size ? new Error('download: too long') : null, part); } });
  try {
    await pipeline(Readable.fromWeb(res.body), check, createWriteStream(file, { mode: 0o600 }));
    if (hash.digest('hex') !== u.sha) throw new Error('download: not the published file');
  } catch (e) { rmSync(file, { force: true }); throw e; }
  return file;
}
export const clear = () => { try { rmSync(folder(), { force: true, recursive: true }); } catch { /* in use; the next download clears it */ } };

// Windows and Mac: called while Snipo quits. The new version starts by itself.
export function replace(u, file) {
  const start = (cmd, args) => spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref();
  if (process.platform === 'win32') start(file, ['--updated', '/S', '--force-run']);
  else start('/bin/sh', ['-c', MAC, 'snipo', String(process.pid), file, bundle(), String(u.build)]);
}
// Linux: the system asks for the password, then installs. Resolves to whether it did.
export const asRoot = (u, file) => new Promise((resolve) => {
  const c = spawn('/usr/bin/pkexec', ['/bin/sh', '-c', LINUX, 'snipo', file, u.name, u.sha], { stdio: 'ignore' });
  c.on('error', () => resolve(false)); c.on('exit', (code) => resolve(code === 0));
});
