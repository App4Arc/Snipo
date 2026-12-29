// The build number decides, since a release may be published again under the same version.
// Asks GitHub which version of Snipo is the newest. Nothing about the person is sent.
import { app } from 'electron';
import { existsSync } from 'node:fs';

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
  const url = assets.find((a) => a.name.endsWith(KIND))?.browser_download_url;
  return url && FILES.test(url) ? { ...found, id: `${found.version} ${found.build}`, url } : null;
}
