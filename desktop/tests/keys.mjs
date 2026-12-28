// Types into a real text box and checks what comes out. Runs on Windows, on a Mac
// that lets the terminal control it, and on Linux under Wine: xvfb-run -a node tests/keys.mjs
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = (f) => fileURLToPath(new URL(f, import.meta.url));
const MAC = process.platform === 'darwin'; const WINE = process.platform === 'linux';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const window_ = join(mkdtempSync(join(tmpdir(), 'keys-')), MAC ? 'window' : 'window.exe');
if (MAC) execFileSync('clang', ['-fobjc-arc', '-O1', '-o', window_, here('window.m'), '-framework', 'AppKit', '-framework', 'Carbon'], { stdio: 'inherit' });
else execFileSync('x86_64-w64-mingw32-gcc', ['-O1', '-static', '-o', window_, here('window.c'), '-lgdi32'], { stdio: 'inherit' });
const env = { ...process.env, WINEDEBUG: '-all' };
const start = (file, on) => { const p = WINE ? spawn('wine', [file], { env, stdio: ['pipe', 'pipe', 'ignore'] }) : spawn(file, [], { stdio: ['pipe', 'pipe', 'inherit'] }); let b = ''; p.stdout.on('data', (d) => { b += d; const l = b.split(/\r?\n/); b = l.pop(); l.forEach(on); }); return p; };
let spaced = false; let text = '', secret = ''; const said = []; let bad = 0;
const TEXTS = [['/ad', '12 Lake Road, Dhaka', 0], ['/multi', 'Dear \\n\\nBest,\\nMash', 12], [';sig', 'Mash é 😀', 0], ['/admin', 'x', 0], ['/slow', null]];
let done = () => {};
const box = start(window_, (l) => { if (l === 'done') done(); if (l.startsWith('text ')) text = l.slice(5); if (l.startsWith('secret ')) secret = l.slice(7); });
const order = (s) => new Promise((r) => { done = r; box.stdin.write(s + '\n'); setTimeout(r, 8000); });
const keys = start(here(MAC ? '../bin/snipo-keys' : '../bin/snipo-keys.exe'), (l) => {
  said.push(l); const [c, n, i] = l.split('\t');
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
await clear(); await type('/m'); const o = said.filter((l) => l.startsWith('offer')).at(-1)?.split('\t'); ok('the list opens at the caret', o && +o[1] > 40 && +o[4] === 1 && +o[5] === 0 && o[6] === '/multi', o);
await key('Return'); await wait(500); await type('Rahim,'); ok('Enter picks, lines are pasted, caret goes back', text === 'Dear Rahim,\\n\\nBest,\\nMash', text);
await clear(); await type('/'); await key('Return'); ok('a lone / keeps Enter', text === '/\\n', text);
await clear(); await type('/m'); await key('Escape'); await key('Return'); ok('Esc closes the list', text === '/m\\n', text);
await clear(); await type('/m'); await key('BackSpace', 'BackSpace'); ok('erasing closes it', said.at(-1) === 'none' && text === '', said);
await clear(); await type('/'); await key('Down', 'Down', 'Tab'); await wait(400); ok('arrows choose', text.startsWith('Dear'), text);
await clear(); await type('/slow'); await wait(2300); ok('no answer: the key is given back', text === '/slow', text);
await clear(); await type('/zz /a'); await order('click box'); await wait(300); ok('a click is reported', said.at(-1) === 'away', said); keys.stdin.write('close\n');
await type('d'); ok('and ends the word', text === '/zz /ad', text);
await order('click secret'); await wait(300); await type('/ad/m'); ok('password boxes are left alone', secret === '/ad/m', secret);
await order('click box'); await wait(300);
await clear(); spaced = true; codes('space', ['omw', '/ad']); await type('tomw omw'); await type(' x'); ok('after Space', false || text === 'tomw 12 Lake Road, Dhaka x' , text);
spaced = false; codes('instant'); keys.stdin.write('off\twindow\n'); await clear(); await type('/ad'); ok('turned off here', text === '/ad', text);
keys.stdin.write('off\n'); await clear();
// The clipboard comes back
await type('copied'); await key('ctrl+Home', 'ctrl+shift+End', 'ctrl+c'); await key('BackSpace'); await type('/multi'); await wait(700); await clear(); await key('ctrl+v'); ok('the clipboard is given back', text === 'copied', text);
keys.stdin.end(); await wait(800); ok('stops when Snipo stops', keys.exitCode !== null, keys.exitCode);
box.kill(); if (WINE) execFileSync('wineserver', ['-k'], { env }); console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
