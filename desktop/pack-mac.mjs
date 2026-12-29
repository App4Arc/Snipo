// Puts Snipo.app together, on any system. finish-mac.sh then does what only a Mac can.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { packager } from '@electron/packager';
import { flipFuses, FuseVersion, FuseV1Options as F } from '@electron/fuses';
import { execFileSync } from 'node:child_process';

execFileSync(process.execPath, ['build.mjs'], { stdio: 'inherit' });
const { version, buildNumber } = JSON.parse(readFileSync('package.json'));
rmSync('dist/mac', { recursive: true, force: true });
mkdirSync('dist/mac/in', { recursive: true });
cpSync('out', 'dist/mac/in/out', { recursive: true });
writeFileSync('dist/mac/in/package.json', JSON.stringify({ name: 'snipo', productName: 'Snipo', version, buildNumber, type: 'module', main: 'out/main.js' }));
// An .icns file is a list of PNGs with a name and a length in front of each
const png = readFileSync('assets/icon-mac.png'); const num = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
const parts = [['ic10', png], ['ic09', readFileSync('assets/icon-mac-512.png')], ['ic08', readFileSync('assets/icon-mac-256.png')], ['ic07', readFileSync('assets/icon-mac-128.png')]].flatMap(([n, d]) => [Buffer.from(n), num(d.length + 8), d]);
const body = Buffer.concat(parts);
writeFileSync('dist/mac/icon.icns', Buffer.concat([Buffer.from('icns'), num(body.length + 8), body]));
const [dir] = await packager({
  dir: 'dist/mac/in', out: 'dist/mac', name: 'Snipo', platform: 'darwin', arch: 'arm64', electronVersion: JSON.parse(readFileSync('node_modules/electron/package.json')).version,
  asar: true, prune: false, overwrite: true, icon: 'dist/mac/icon.icns', appBundleId: 'com.app4arc.snipo', appVersion: version, buildVersion: String(buildNumber),
  appCategoryType: 'public.app-category.productivity', appCopyright: 'Copyright © 2026 App4Arc', darwinDarkModeSupport: false,
});
// Nobody can start Snipo as a bare Node program to borrow its permissions
await flipFuses(`${dir}/Snipo.app`, {
  version: FuseVersion.V1, resetAdHocDarwinSignature: false,
  [F.RunAsNode]: false, [F.EnableNodeOptionsEnvironmentVariable]: false, [F.EnableNodeCliInspectArguments]: false,
  [F.EnableEmbeddedAsarIntegrityValidation]: true, [F.OnlyLoadAppFromAsar]: true, [F.GrantFileProtocolExtraPrivileges]: false,
});
execFileSync('tar', ['-czf', '../Snipo-mac-unfinished.tar.gz', 'Snipo.app'], { cwd: dir });
