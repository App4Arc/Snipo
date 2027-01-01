// The Store takes an update only with a higher number, and wants the fourth part to be 0.
// Every release counts buildNumber up, so version 1.0.1 build 6 is 1.0.6.0 there.
import { readFileSync, writeFileSync } from 'node:fs';
export default async function storeManifest(file) {
  const { version, buildNumber } = JSON.parse(readFileSync(new URL('package.json', import.meta.url)));
  const [major, minor] = version.split('.').map(Number);
  const xml = readFileSync(file, 'utf8'); const own = /(<Identity [^>]*Version=")[^"]*"/;
  if (!own.test(xml)) throw new Error('No version in the package’s manifest.');
  writeFileSync(file, xml.replace(own, `$1${major}.${minor}.${buildNumber}.0"`));
}
