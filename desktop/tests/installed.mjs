// Installs what was just built, starts it and takes a picture (Windows and Mac).
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAC } from '../src/install.js';
const { version, buildNumber } = JSON.parse(readFileSync('package.json'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const run = (f, a) => execFileSync(f, a, { encoding: 'utf8' });
let bad = 0; const ok = (n, v, got = '') => { if (!v) bad++; console.log(v ? 'ok  ' : 'FAIL', n, v ? '' : got); };
mkdirSync('shots', { recursive: true });
if (process.platform === 'win32') {
  run(`dist/Snipo-Setup-${version}.exe`, ['/S']);
  const exe = join(process.env.LOCALAPPDATA, 'Programs', 'snipo', 'Snipo.exe');
  ok('installs', existsSync(exe), exe);
  spawn(exe, [], { detached: true, stdio: 'ignore' }).unref(); await wait(15000);
  const ps = (s) => run('powershell', ['-NoProfile', '-Command', s]).trim();
  ok('runs', /Snipo/i.test(ps('Get-Process Snipo | Select -Expand Name')));
  ok('its window opens', ps('(Get-Process Snipo | Where MainWindowTitle).MainWindowTitle').includes('Snipo'), ps('Get-Process Snipo | Format-List MainWindowTitle'));
  ok('the helper runs', /snipo-keys/.test(ps('Get-Process snipo-keys -EA SilentlyContinue | Select -Expand Name')));
  ok('starts with Windows', ps("Get-ItemProperty HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run | Out-String").includes('Snipo.exe'));
  ps("Add-Type -A System.Windows.Forms,System.Drawing; $s=[Windows.Forms.Screen]::PrimaryScreen.Bounds; $b=New-Object Drawing.Bitmap $s.Width,$s.Height; [Drawing.Graphics]::FromImage($b).CopyFromScreen(0,0,0,0,$b.Size); $b.Save((Join-Path (Get-Location) 'shots/windows.png'))");
  // What the app does to update itself (src/update.js)
  ps('Stop-Process -Name Snipo -Force'); await wait(1000);
  spawn(`dist/Snipo-Setup-${version}.exe`, ['--updated', '/S', '--force-run'], { detached: true, stdio: 'ignore' }).unref(); await wait(30000);
  const line = ps("(Get-CimInstance Win32_Process -Filter \"Name='Snipo.exe'\").CommandLine"); ok('an update starts Snipo again', line.includes('--updated'), line);
  ok('without opening its window', !ps('(Get-Process Snipo | Where MainWindowTitle).MainWindowTitle').includes('Snipo'));
  ok('and it still starts with Windows', ps("Get-ItemProperty HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run | Out-String").includes('Snipo.exe'));
  run(join(process.env.LOCALAPPDATA, 'Programs', 'snipo', 'Uninstall Snipo.exe'), ['/S']); await wait(8000);
  ok('uninstalls while running', !existsSync(exe));
  ok('and no longer starts with Windows', !ps("Get-ItemProperty HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run | Out-String").includes('Snipo.exe'));
} else {
  run('hdiutil', ['attach', '-nobrowse', '-mountpoint', '/tmp/snipo-disk', `dist/Snipo-${version}.dmg`]);
  run('ditto', ['/tmp/snipo-disk/Snipo.app', '/Applications/Snipo.app']); run('hdiutil', ['detach', '/tmp/snipo-disk']);
  try { run('codesign', ['--verify', '--deep', '--strict', '/Applications/Snipo.app']); ok('is signed in one piece', true); } catch (e) { ok('is signed in one piece', false, e.message); }
  run('open', ['/Applications/Snipo.app']); await wait(12000);
  ok('runs', (() => { try { return run('pgrep', ['-x', 'Snipo']); } catch { return false; } })());
  try { const w = run('osascript', ['-e', 'tell application "System Events" to get name of windows of process "Snipo"']); ok('its window opens', w.includes('Snipo'), w); } catch (e) { console.log('can’t check the window', e.message.slice(0, 300)); }
  try { run('screencapture', ['-x', 'shots/mac.png']); } catch (e) { console.log('no picture', e.message); }
  // What the app does to update itself (src/install.js): once as it should be, once with a wrong build
  const pid = () => { try { return run('pgrep', ['-x', 'Snipo']).trim().split('\n')[0]; } catch { return ''; } };
  for (const [build, how] of [[buildNumber, '--updated'], [buildNumber + 1, '--update-failed']]) {
    const old = pid(); const made = run('stat', ['-f', '%i', '/Applications/Snipo.app']);
    spawn('/bin/sh', ['-c', MAC, 'snipo', old, join(process.cwd(), `dist/Snipo-${version}.dmg`), '/Applications/Snipo.app', String(build)], { detached: true, stdio: 'ignore' }).unref();
    await wait(1000); run('kill', [old]); await wait(20000);
    const now = pid(); ok(`${how}: Snipo runs again`, now && now !== old && run('ps', ['-o', 'args=', '-p', now]).includes(how), now && run('ps', ['-o', 'args=', '-p', now]));
    ok(`${how}: ${how === '--updated' ? 'the app was replaced' : 'the old app stays'}`, (run('stat', ['-f', '%i', '/Applications/Snipo.app']) !== made) === (how === '--updated'));
    try { run('codesign', ['--verify', '--deep', '--strict', '/Applications/Snipo.app']); ok(`${how}: in one piece`, true); } catch (e) { ok(`${how}: in one piece`, false, e.message); }
  }
  ok('nothing is left behind', !run('ls', ['-A', '/Applications']).includes('.snipo.') && !run('mount', []).includes('.snipo.'));
  try { run('pkill', ['-x', 'Snipo']); } catch { /* gone */ }
}
console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
