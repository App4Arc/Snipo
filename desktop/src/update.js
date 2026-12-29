// Asks GitHub which version of Snipo is the newest. Nothing about the person is sent.
import { app } from 'electron';
import { existsSync } from 'node:fs';

const REPO = 'mahmudulmashrafe/snipo'; // GitHub sends this on to App4Arc/snipo once the project is there
const FILES = /^https:\/\/github\.com\/(App4Arc|mahmudulmashrafe)\/snipo\/releases\/download\//i;
const from = (!app.isPackaged && process.env.SNIPO_TEST_LATEST) || `https://api.github.com/repos/${REPO}/releases/latest`;
export const isNewer = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
};
const KIND = process.platform === 'darwin' ? '.dmg' : process.platform === 'win32' ? '.exe' : existsSync('/usr/bin/dpkg') ? '.deb' : '.rpm';
export async function findUpdate(current) {
  const res = await fetch(from, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) return null;
  const { tag_name: tag, assets } = await res.json();
  const version = /^v(\d+\.\d+\.\d+)$/.exec(tag)?.[1];
  if (!version || !isNewer(version, current)) return null;
  const url = assets.find((a) => a.name.endsWith(KIND))?.browser_download_url;
  return url && FILES.test(url) ? { version, url } : null;
}
