// Installs the Microsoft Store package as Windows would, starts it, types with it and
// removes it. The copy is signed with a certificate made here; the Store signs the real one.
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ps = (s) => execFileSync('pwsh', ['-NoProfile', '-Command', `$ErrorActionPreference='Stop'; ${s}`], { encoding: 'utf8' }).trim();
let bad = 0; const ok = (n, v, got = '') => { if (!v) bad++; console.log(v ? 'ok  ' : 'FAIL', n, v ? '' : got); };
mkdirSync('shots', { recursive: true });
const { buildNumber } = JSON.parse(readFileSync('package.json'));
const made = readdirSync('dist').find((f) => /^Store-.*\.appx$/.test(f));
const copy = resolve('dist/test-signed.appx'); copyFileSync(join('dist', made), copy);
const kits = 'C:/Program Files (x86)/Windows Kits/10/bin';
const signtool = readdirSync(kits).filter((d) => existsSync(join(kits, d, 'x64/signtool.exe'))).sort().map((d) => join(kits, d, 'x64/signtool.exe')).at(-1);
const publisher = ps(`Add-Type -A System.IO.Compression.FileSystem; $z=[IO.Compression.ZipFile]::OpenRead('${copy}'); $r=New-Object IO.StreamReader $z.GetEntry('AppxManifest.xml').Open(); $x=$r.ReadToEnd(); $z.Dispose(); $x | Set-Content shots/AppxManifest.xml; ([xml]$x).Package.Identity.Publisher`);
const thumb = ps(`$c=New-SelfSignedCertificate -Type Custom -Subject '${publisher}' -KeyUsage DigitalSignature -CertStoreLocation Cert:\\CurrentUser\\My -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.3','2.5.29.19={text}'); Export-Certificate -Cert $c -FilePath "$env:TEMP\\snipo-test.cer" | Out-Null; Import-Certificate "$env:TEMP\\snipo-test.cer" -CertStoreLocation Cert:\\LocalMachine\\TrustedPeople | Out-Null; $c.Thumbprint`);
execFileSync(signtool, ['sign', '/fd', 'SHA256', '/sha1', thumb, copy], { stdio: 'inherit' });
if (process.argv[2] === 'sign') process.exit(0);
const powershell = (s) => execFileSync('powershell', ['-NoProfile', '-Command', `$ErrorActionPreference='Stop'; ${s}`], { encoding: 'utf8', timeout: 60_000, env: { ...process.env, PSModulePath: '' } }).trim();
powershell(`Add-AppxPackage -Path '${copy}'`);
const pack = JSON.parse(powershell("Get-AppxPackage *Snipo* | Select Name,Version,PackageFamilyName,InstallLocation,@{n='Status';e={\"$($_.Status)\"}} | ConvertTo-Json"));
console.log(pack);
ok('installs', pack.Status === 'Ok'); ok('has the Store number', pack.Version === `1.0.${buildNumber}.0`, pack.Version);
const start = async (ms) => { powershell(`Start-Process 'shell:AppsFolder\\${pack.PackageFamilyName}!Snipo'`); await wait(ms); };
await start(15000);
const list = powershell('Get-Process Snipo,snipo-keys -EA SilentlyContinue | Select -Expand Path; exit 0');
ok('runs from the package', list.includes(join(pack.InstallLocation, 'app', 'Snipo.exe')), list);
ok('the helper runs', list.includes('snipo-keys.exe'), list);
ok('its window opens', powershell('(Get-Process Snipo | Where MainWindowTitle).MainWindowTitle').includes('Snipo'));
ok('leaves the old start-up list alone', !powershell('Get-ItemProperty HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run -EA SilentlyContinue | Out-String; exit 0').includes('Snipo'));
const task = powershell(`Get-ChildItem 'HKCU:\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppModel\\SystemAppData\\${pack.PackageFamilyName}\\SnipoStartup' -EA SilentlyContinue | Out-String; Get-ItemProperty 'HKCU:\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppModel\\SystemAppData\\${pack.PackageFamilyName}\\SnipoStartup' -EA SilentlyContinue | Format-List State | Out-String; exit 0`);
ok('Windows knows its start-up entry, turned on', /State\s*:\s*2/.test(task), task);
ps("Add-Type -A System.Windows.Forms,System.Drawing; $s=[Windows.Forms.Screen]::PrimaryScreen.Bounds; $b=New-Object Drawing.Bitmap $s.Width,$s.Height; [Drawing.Graphics]::FromImage($b).CopyFromScreen(0,0,0,0,$b.Size); $b.Save((Join-Path (Get-Location) 'shots/store.png'))");
powershell('Get-Process Snipo,snipo-keys -EA SilentlyContinue | Stop-Process -Force; exit 0'); await wait(2000);
// The helper typing into a real text box: a copy, since Windows starts nothing out of a
// package from outside, and then the real one, inside the package as Snipo starts it
const helper = join(pack.InstallLocation, 'app', 'resources', 'snipo-keys.exe'); const twin = join(tmpdir(), 'snipo-keys.exe'); copyFileSync(helper, twin);
const typed = spawnSync('node', ['tests/keys.mjs'], { stdio: 'inherit', timeout: 120_000, env: { ...process.env, SNIPO_KEYS: twin } });
ok('its helper types', typed.status === 0);
const out = resolve('shots/typing.txt');
writeFileSync('shots/type.cmd', `cd /d "${process.cwd()}"\r\nset "PATH=${process.env.PATH}"\r\nset "SNIPO_KEYS=${helper}"\r\n"${process.execPath}" tests\\keys.mjs\r\necho exit %errorlevel%\r\n`);
try { console.log(powershell(`Import-Module Appx; Invoke-CommandInDesktopPackage -PackageFamilyName '${pack.PackageFamilyName}' -AppId Snipo -PreventBreakaway -Command 'C:\\Windows\\System32\\cmd.exe' -Args '/c ${resolve('shots/type.cmd')} > ${out} 2>&1'`)); } catch (e) { console.log(e.message); }
let inside = ''; for (let i = 0; i < 100 && !/^exit \d/m.test(inside); i++) { await wait(1000); inside = existsSync(out) ? readFileSync(out, 'utf8') : ''; }
console.log(inside || 'nothing came out'); ok('and inside the package too', /^exit 0/m.test(inside));
await start(8000);
powershell(`Get-AppxPackage ${pack.Name} | Remove-AppxPackage`); await wait(3000);
ok('uninstalls while running', !existsSync(join(pack.InstallLocation, 'app', 'Snipo.exe')) && powershell('@(Get-Process Snipo -EA SilentlyContinue).Count; exit 0') === '0');
console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
