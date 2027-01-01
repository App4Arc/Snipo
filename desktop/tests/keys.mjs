// Types into a real text box and checks what comes out. Runs on Windows, on a Mac
// that lets the terminal control it, on Linux (as root,
// see linux.sh), and with WINE=1 the Windows one under Wine: xvfb-run -a node tests/keys.mjs
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = (f) => fileURLToPath(new URL(f, import.meta.url));
const MAC = process.platform === 'darwin'; const WINE = !!process.env.WINE; const LINUX = process.platform === 'linux' && !WINE; const WAYLAND = LINUX && !!process.env.WAYLAND_DISPLAY;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const window_ = join(mkdtempSync(join(tmpdir(), 'keys-')), MAC || LINUX ? 'window' : 'window.exe');
if (MAC) execFileSync('clang', ['-fobjc-arc', '-O1', '-o', window_, here('window.m'), '-framework', 'AppKit', '-framework', 'Carbon'], { stdio: 'inherit' });
else if (LINUX) execFileSync('bash', ['-c', 'gcc -O1 -o "$0" "$1" $(pkg-config --cflags --libs gtk+-3.0)', window_, here('window-linux.c')], { stdio: 'inherit' });
else execFileSync('x86_64-w64-mingw32-gcc', ['-O1', '-static', '-o', window_, here('window.c'), '-lgdi32'], { stdio: 'inherit' });
const env = { ...process.env, WINEDEBUG: '-all' };
const start = (file, on) => { const p = WINE ? spawn('wine', [file], { env, stdio: ['pipe', 'pipe', 'ignore'] }) : spawn(file, [], { stdio: ['pipe', 'pipe', 'inherit'] }); let b = ''; p.stdout.on('data', (d) => { b += d; const l = b.split(/\r?\n/); b = l.pop(); l.forEach(on); }); return p; };
let spaced = false; let text = '', secret = ''; const said = []; let bad = 0;
const TEXTS = [['/ad', '12 Lake Road, Dhaka', 0], ['/multi', 'Dear \\n\\nBest,\\nMash', 12], [';sig', 'Mash é 😀', 0], ['/admin', 'x', 0], ['/slow', null]];
let done = () => {};
const box = start(window_, (l) => { if (l === 'done') done(); if (l.startsWith('text ')) text = l.slice(5); if (l.startsWith('secret ')) secret = l.slice(7); });
const order = (s) => new Promise((r) => { done = r; box.stdin.write(s + '\n'); setTimeout(r, 8000); });
// On Linux the helper asks for what it can't know; here this script stands in for Snipo
const lines = {}; let kept = '', running = false; // running: the helper is there to be told
const clip = (text) => (WAYLAND ? spawnSync('wl-copy', [], { input: text, stdio: ['pipe', 'ignore', 'ignore'] }) : spawnSync('xclip', ['-selection', 'clipboard'], { input: text, stdio: ['pipe', 'ignore', 'ignore'] }));
const paste = () => spawnSync(...(WAYLAND ? ['wl-paste', ['-n']] : ['xclip', ['-selection', 'clipboard', '-o']]), { encoding: 'utf8' }).stdout ?? '';
const look = LINUX && start(here('../bin/snipo-look'), (l) => { const t = l.split('\t')[0]; if (process.env.SHOW) console.log('   look:', l); if (t !== 'spot') lines[t] = l; if (running) keys.stdin.write(l + '\n'); });
function linux(l) {
  const [c, n, text] = l.split('\t'); if (process.env.SHOW) console.log('   keys:', l);
  if (c === 'look') look.stdin.write(l + '\n');
  if (c === 'clip') { kept = paste(); clip(text.replace(/\\n/g, '\n')); keys.stdin.write(`clipped\t${n}\n`); }
  if (c === 'unclip') clip(kept);
  if (c === 'ready') { running = true; for (const x of Object.values(lines)) keys.stdin.write(x + '\n'); look.stdin.write('twins\n'); }
}
if (LINUX) await wait(2500);
const keys = start(process.env.SNIPO_KEYS || here(MAC || LINUX ? '../bin/snipo-keys' : '../bin/snipo-keys.exe'), (l) => {
  said.push(l); if (LINUX) linux(l); const [c, n, i] = l.split('\t');
  const t = TEXTS.find((x) => x[0] === i) ?? TEXTS[0]; if (c === 'fire' && t[1] !== null) keys.stdin.write(`insert\t${n}\t${t[2]}\t${t[1]}${spaced ? ' ' : ''}\n`);
});
const codes = (mode, list = TEXTS.map((t) => t[0])) => keys.stdin.write(`codes\t${mode}\t${list.join('\t')}\n`);
const type = async (s, gap = 25) => { await order(`type ${gap} ${s}`); await wait(500); };
const key = async (...k) => { await order('key ' + k.join(' ')); await wait(300); };
const ok = (n, v, got) => { if (!v) bad++; console.log(v ? 'ok  ' : 'FAIL', n, v ? '' : JSON.stringify(got)); };
const clear = async () => { await key('ctrl+Home', 'ctrl+shift+End', 'Delete'); said.length = 0; };
for (let i = 0; i < 60 && !said.includes('ready'); i++) await wait(500);
if (!said.includes('ready')) { console.log('FAIL the helper didn’t start', said); process.exit(1); }
await wait(1500); codes('instant'); await order('click box'); await wait(400);
await type('Hi '); ok('typing passes', text === 'Hi ', text);
ok('knows the app', said.some((l) => l === 'app\twindow'), said);
await clear(); await type('To /ad now'); ok('a shortcut expands, later keys follow', text === 'To 12 Lake Road, Dhaka now', text);
await clear(); await type('/ad', 0); await type(' fast typing goes on', 2); ok('fast typing', text === '12 Lake Road, Dhaka fast typing goes on', text);
await clear(); await type('x.com/ad and/ad'); ok('not inside a web address', text === 'x.com/ad and/ad', text);
await clear(); await type('a;sig'); ok('accents and emoji', text === 'aMash é 😀', text);
await clear(); await type('/m'); const o = said.filter((l) => l.startsWith('offer')).at(-1)?.split('\t'); ok('the list opens at the caret', o && (WAYLAND || (+o[1] > 5 && +o[4] === 1)) && +o[5] === 0 && o[6] === '/multi', o);
await key('Return'); await wait(500); await type('Rahim,'); ok('Enter picks, lines are pasted, caret goes back', text === 'Dear Rahim,\\n\\nBest,\\nMash', text);
await clear(); await type('/'); await key('Return'); ok('a lone / keeps Enter', text === '/\\n', text);
await clear(); await type('/m'); await key('Escape'); await key('Return'); ok('Esc closes the list', text === '/m\\n', text);
await clear(); await type('/m'); said.length = 0; codes('instant'); await wait(300); ok('a sync leaves the list open', !said.includes('none'), said); await type('u'); ok('and the word goes on', said.at(-1)?.endsWith('\t/multi'), said); await key('Escape');
await clear(); keys.stdin.write('list\toff\n'); await type('/m'); ok('no list when it is turned off', !said.some((l) => l.startsWith('offer')), said); await clear(); await type('/ad'); ok('shortcuts work without it', text === '12 Lake Road, Dhaka', text); keys.stdin.write('list\ton\n');
await clear(); await type('/m'); await key('BackSpace', 'BackSpace'); ok('erasing closes it', said.at(-1) === 'none' && text === '', said);
await clear(); await type('/'); await key('Down', 'Down', 'Tab'); await wait(400); ok('arrows choose', text.startsWith('Dear'), text);
await clear(); await type('/slow'); await wait(2300); ok('no answer: the key is given back', text === '/slow', text);
await clear(); await type('/zz /a'); await order('click box'); await wait(300); ok('a click is reported', said.at(-1) === 'away', said); keys.stdin.write('close\n'); await wait(200);
await type('d'); ok('and ends the word', text === '/zz /ad', text);
await order('click secret'); await wait(300); await type('/ad/m'); ok('password boxes are left alone', secret === '/ad/m', secret);
await order('click box'); await wait(300);
await clear(); spaced = true; codes('space', ['omw', '/ad']); await type('tomw omw'); await type(' x'); ok('after Space', false || text === 'tomw 12 Lake Road, Dhaka x' , text);
spaced = false; codes('instant'); keys.stdin.write('off\twindow\n'); await clear(); await type('/ad'); ok('turned off here', text === '/ad', text);
keys.stdin.write('off\n'); await clear();
// The clipboard comes back
await type('copied'); await key('ctrl+Home', 'ctrl+shift+End', 'ctrl+c'); await key('BackSpace'); await type('/multi'); await wait(1300); await clear(); await key('ctrl+v'); ok('the clipboard is given back', text === 'copied', text);
// Real browsers, on a page that reports its text box
const FOUND = (MAC
  ? [['Google Chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'], ['Microsoft Edge', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']]
  : [['chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe'], ['msedge', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe']]).filter(([, file]) => !WINE && existsSync(file));
if (LINUX) FOUND.push([WAYLAND ? 'google chrome' : 'google-chrome', '/usr/bin/google-chrome']);
let page = '';
const site = createServer((q, s) => {
  if (q.method === 'POST') { let b = ''; q.on('data', (d) => { b += d; }).on('end', () => { page = b; s.end(); }); return; }
  s.setHeader('content-type', 'text/html; charset=utf-8');
  s.end('<!doctype html><title>Box</title><style>body{margin:0}textarea{width:100vw;height:100vh;border:0}</style><textarea spellcheck=false></textarea><script>const t=document.querySelector("textarea");let was=null;setInterval(()=>{if(t.value!==was)fetch("/",{method:"POST",body:was=t.value})},40);t.focus()</script>');
}).listen(0, '127.0.0.1');
await new Promise((r) => { site.on('listening', r); if (site.listening) r(); });
for (const [name, file] of FOUND) {
  page = null;
  const b = spawn(file, [`--app=http://127.0.0.1:${site.address().port}/`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'browser-'))}`, '--window-position=20,460', '--window-size=700,290', ...(LINUX ? ['--no-sandbox', '--password-store=basic', `--ozone-platform=${WAYLAND ? 'wayland' : 'x11'}`] : []), '--no-first-run', '--no-default-browser-check', '--disable-sync', '--use-mock-keychain', ...(WAYLAND ? ['--disable-gpu'] : [])], { stdio: ['ignore', 'ignore', process.env.SHOW ? 'inherit' : 'ignore'] });
  for (let i = 0; i < 60 && page === null; i++) await wait(500);
  await wait(2500); await order('click 300 650'); await wait(800);
  const empty = async () => { await key('ctrl+Home', 'ctrl+shift+End', 'Delete'); said.length = 0; };
  // A browser that has just started can show typed text seconds late, so give the right text time to arrive
  const shows = async (text) => { for (let i = 0; i < 100 && page !== text; i++) await wait(100); return page === text; };
  await type('To /ad now'); ok(`${name}: a shortcut expands`, await shows('To 12 Lake Road, Dhaka now'), [page, said]);
  ok(`${name}: is known by name`, said.includes(`app\t${name}`), said);
  await empty(); await type('/multi'); ok(`${name}: lines are pasted`, await shows('Dear \n\nBest,\nMash'), page);
  await empty(); await type('/m'); await wait(300); ok(`${name}: the list opens`, said.some((l) => l.startsWith('offer')), said); await key('Return'); for (let i = 0; i < 40 && !page.startsWith('Dear'); i++) await wait(100); ok(`${name}: Enter picks`, page.startsWith('Dear'), page);
  b.kill(); await wait(1000);
}
site.close();
keys.stdin.end(); await wait(800); ok('stops when Snipo stops', keys.exitCode !== null, keys.exitCode);
box.kill(); if (look) look.kill(); if (WINE) execFileSync('wineserver', ['-k'], { env }); console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
