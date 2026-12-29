// The Store takes an update only with a higher number, and wants the fourth part to be 0.
// Releases stay 1.0.0 and count buildNumber up, so version 1.0.0 build 5 is 1.0.5.0 there.
import { readFileSync, writeFileSync } from 'node:fs';
export default async function storeManifest(file) {
  const { version, buildNumber } = JSON.parse(readFileSync(new URL('package.json', import.meta.url)));
  const [major, minor, patch] = version.split('.').map(Number);
  if (patch) throw new Error('The Store number has no room for a third part: raise the second part and see store-manifest.mjs.');
  const xml = readFileSync(file, 'utf8'); const own = /(<Identity [^>]*Version=")[^"]*"/;
  if (!own.test(xml)) throw new Error('No version in the package’s manifest.');
  writeFileSync(file, xml.replace(own, `$1${major}.${minor}.${buildNumber}.0"`));
}
