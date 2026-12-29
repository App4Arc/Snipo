const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const http = require('http'), fs = require('fs'), net = require('net'), assert = require('assert');
const { execFileSync } = require('child_process');
const root = __dirname + '/..'; const SHOT = process.env.SHOTS || '/tmp/shots'; fs.mkdirSync(SHOT, { recursive: true });
const sql = (q) => execFileSync('psql', ['-h', '/tmp', '-p', '5499', '-U', 'postgres', '-Atc', q]).toString().trim();
const sent = []; let mail = '';
http.createServer((q, s) => { // stands in for https://<project>.supabase.co
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization, apikey, content-type, prefer', 'access-control-allow-methods': '*' };
  if (q.method === 'OPTIONS') { s.writeHead(204, cors); return s.end(); }
  const auth = q.url.startsWith('/auth/v1'); let body = [];
  q.on('data', (d) => body.push(d)).on('end', () => {
    body = Buffer.concat(body); sent.push(q.method + ' ' + q.url + ' ' + body);
    const h = { ...q.headers }; delete h.origin;
    const r = http.request({ host: '127.0.0.1', port: auth ? 9998 : 9999, path: q.url.replace(/^\/(auth|rest)\/v1/, '') || '/', method: q.method, headers: h },
      (a) => { const hh = { ...a.headers }; for (const k in hh) if (k.startsWith('access-control')) delete hh[k]; s.writeHead(a.statusCode, { ...hh, ...cors }); a.pipe(s); });
    r.on('error', () => { s.writeHead(502, cors); s.end(); }); r.end(body);
  });
}).listen(9000, '127.0.0.1');
http.createServer((q, s) => { s.setHeader('content-type', q.url.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8');
  if (q.url.endsWith('.html')) return s.end(fs.readFileSync(root + '/supabase/email' + q.url)); s.end(q.url === '/frame' ? '<input id=f>' : fs.readFileSync(q.url === '/editors.js' ? '/tmp/editors.js' : __dirname + '/page.html')); }).listen(9001, '127.0.0.1');
net.createServer((c) => { let data = false; c.write('220 x ESMTP\r\n'); c.on('error', () => {}); c.on('data', (d) => { d = d.toString();
  if (data) { mail += d; if (d.includes('\r\n.\r\n')) { data = false; c.write('250 ok\r\n'); } return; }
  for (const l of d.split('\r\n').filter(Boolean)) { if (/^DATA/i.test(l)) { data = true; mail = ''; c.write('354 go\r\n'); } else if (/^QUIT/i.test(l)) { c.end('221 bye\r\n'); } else c.write('250 ok\r\n'); } }); }).listen(2525, '127.0.0.1');

const EXT = '/tmp/snipo-test-ext';
fs.rmSync(EXT, { recursive: true, force: true }); fs.cpSync(root + '/dist/chrome', EXT, { recursive: true });
fs.writeFileSync(EXT + '/config.js', `export const SUPABASE_URL='http://127.0.0.1:9000';export const SUPABASE_KEY='k';export const SITE='http://127.0.0.1:9100';`);
const man = JSON.parse(fs.readFileSync(EXT + '/manifest.json')); man.content_security_policy.extension_pages = man.content_security_policy.extension_pages.replace('https://*.supabase.co', 'http://127.0.0.1:9000');
man.content_scripts[1].matches = ['http://127.0.0.1:9100/*']; fs.writeFileSync(EXT + '/manifest.json', JSON.stringify(man));
require('./serve-site.cjs');

let passed = 0; const ok = (n, v) => { assert(v, 'FAILED: ' + n); passed++; console.log('ok', n); };
const launch = async (dir) => {
  const ctx = await chromium.launchPersistentContext(dir, { channel: 'chromium', headless: true, viewport: { width: 1200, height: 860 }, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  const sw = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent('serviceworker');
  return { ctx, id: new URL(sw.url()).host, sw };
};
const EMAIL = `t${Date.now()}@example.com`, PASS = 'correct horse battery staple', PASS2 = 'another long passphrase 22', PASS3 = 'third passphrase after reset';
module.exports = { launch, sql, sent, ok, SHOT };
if (!process.env.SERVE) (async () => {
  const dir = fs.mkdtempSync('/tmp/prof-'); let { ctx, id } = await launch(dir);
  ctx.setDefaultTimeout(8000); const app = await ctx.newPage(); globalThis.dbg = app; app.on('dialog', (d) => d.accept()); const errs = []; app.on('pageerror', (e) => errs.push(e.message)); app.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  const menu = async (t) => { await app.click('header button.face'); await app.click('.menu >> text=' + t); };
  const home = `chrome-extension://${id}/app.html`; await app.goto(home);
  await app.waitForSelector('h1'); ok('signing in happens on the website', app.url() === 'http://127.0.0.1:9100/account'); await app.screenshot({ path: SHOT + '/signin.png' });
  await app.click('text=Create account'); await app.fill('input[type=email]', '  ' + EMAIL.toUpperCase()); 
  const pw = app.locator('input[type=password]'); await pw.nth(0).fill(PASS); await pw.nth(1).fill(PASS); await app.click('button[type=submit]');
  // CONFIRM=code or CONFIRM=link, by what the server's emails carry
  const M = process.env.CONFIRM; const text = () => mail.replace(/=\r\n/g, '').replace(/=3D/g, '=');
  const fromMail = () => M === 'code' ? (text().match(/<strong>(\d{6,10})/) || console.log(mail.slice(0, 1500)), text()).match(/<strong>(\d{6,10})<\/strong>/)[1] : text().match(/href="([^"]+)"/)[1].replace(/&amp;/g, '&');
  if (M) {
    const code = async (v) => { await app.fill('input.code', v); await app.click('button[type=submit]'); };
    await app.waitForSelector('h1:text("Enter your code")', { timeout: 15000 }); await app.waitForTimeout(400); await app.screenshot({ path: SHOT + '/code.png' }); ok('email carries a ' + M, !!fromMail());
    if (M === 'code') ok('code email has no link', !text().includes('href'));
    await code('12'); await app.waitForSelector('text=isn’t a full code'); await code('000000'); await app.waitForSelector('text=wrong or has expired', { timeout: 15000 }); ok('wrong code refused', true);
    await app.click('text=Back to sign in'); await app.fill('input[type=password]', PASS); await app.waitForTimeout(1100); await app.click('button[type=submit]'); await app.waitForSelector('h1:text("Enter your code")', { timeout: 15000 }); ok('signing in unconfirmed leads to the code step', true);
    await app.waitForTimeout(1100); const old = fromMail(); await app.click('text=Send a new code'); await app.waitForSelector('text=We sent a new code'); await app.waitForTimeout(300); ok('new code arrives', fromMail() !== old);
    await code(fromMail()); await app.waitForSelector('.recovery', { timeout: 15000 }); const rk = await app.textContent('.recovery'); ok('right code opens the account', true);
    await app.click('input[type=checkbox]'); await app.click('text=Continue'); await app.fill('#shortcut', ';home'); await app.fill('main textarea >> nth=0', 'Lake'); await app.click('text=Save snippet'); await app.waitForSelector('.toast:text("Saved")');
    await menu('Manage your account'); await menu('Sign out'); await app.click('text=Forgot password'); await app.fill('input[type=email]', EMAIL); await app.waitForTimeout(1100); await app.click('button[type=submit]'); await app.waitForSelector('h1:text("Choose a new password")', { timeout: 15000 }); await app.waitForTimeout(400); await app.screenshot({ path: SHOT + '/reset.png' });
    await app.fill('input.code', fromMail()); await app.fill('form input >> nth=1', rk); await app.fill('input[type=password]', PASS2); await app.click('button[type=submit]'); await app.waitForSelector('ul .item', { timeout: 20000 }); ok('reset with ' + M + ' brings snippets back', await app.locator('ul .item').count() === 1);
    ok('no page errors', errs.filter((e) => !/status of (400|401|403)/.test(e)).length === 0); await ctx.close(); process.exit(0);
  }
  await app.waitForSelector('.recovery', { timeout: 20000 }); const recovery = await app.textContent('.recovery'); await app.screenshot({ path: SHOT + '/recovery.png' });
  ok('recovery key has 32 characters', recovery.replace(/-/g, '').length === 32);
  await app.click('input[type=checkbox]'); await app.click('text=Continue');
  const add = async (s, n, t) => { await app.click('[aria-label="New snippet"]'); await app.fill('#shortcut', s); await app.fill('.three input >> nth=0', n); await app.fill('main textarea >> nth=0', t); await app.click('text=Save snippet'); await app.waitForSelector('.toast:text("Saved")'); };
  await add(';ty', 'Thank you', 'Thank you for writing.\nTalk soon!'); await add(';home', 'Home address', '14 Lake Road, Block C'); await add('/hi', '', 'Dear {cursor},\nBest, M'); await add(';day', 'Date', 'On {date}'); await add(';bn', 'Bangla', 'ধন্যবাদ 😀');
  await app.click('ul kbd >> text=;home'); await app.click('main textarea'); await app.keyboard.press('Control+End'); await app.keyboard.type(' /hi', { delay: 15 }); await app.waitForTimeout(250);
  ok('nothing expands while editing a snippet', await app.inputValue('main textarea') === '14 Lake Road, Block C /hi'); await app.keyboard.press('Control+A'); await app.keyboard.type('14 Lake Road, Block C'); await app.screenshot({ path: SHOT + '/editor.png' });
  await app.click('[aria-label="New snippet"]'); await app.fill('#shortcut', ';ho'); ok('clash warning', (await app.textContent('main')).includes('before you finish typing ;home')); await app.fill('#shortcut', ';ty'); await app.fill('main textarea >> nth=0', 'x'); await app.click('text=Save snippet'); await app.waitForSelector('text=already used');  ok('duplicate refused', true);

  await app.click('[aria-label="New snippet"]'); ok('new shortcut starts with /', await app.inputValue('#shortcut') === '/'); await app.screenshot({ path: SHOT + '/new.png' });
  // What the server saw
  const seen = sent.join('\n'), dump = execFileSync('pg_dump', ['-h', '/tmp', '-p', '5499', '-U', 'postgres', '--data-only', 'postgres']).toString();
  for (const s of [PASS, 'Lake Road', 'Thank you', ';home', 'Home address', recovery, recovery.replace(/-/g, '')]) ok(`server never sees "${s.slice(0, 14)}"`, !seen.includes(s) && !dump.includes(s));

  const before = Number(sql('select count(*) from public.snippets'));
  const p = await ctx.newPage(); await p.goto('http://127.0.0.1:9001/'); await p.waitForTimeout(400);
  const type = async (sel, t) => { await p.click(sel); await p.keyboard.type(t, { delay: 20 }); await p.waitForTimeout(350); };
  await type('#text', 'x ;home!'); ok('text input, later typing kept', await p.inputValue('#text') === 'x 14 Lake Road, Block C!');
  { const u = []; for (let i = 0; i < 3; i++) { await p.keyboard.press('Control+z'); await p.waitForTimeout(60); u.push(await p.inputValue('#text')); } console.log('undo steps', JSON.stringify(u)); ok('undo works', u.some((x) => x.includes(';home'))); }
  await type('#area', ';ty'); ok('textarea keeps lines', await p.inputValue('#area') === 'Thank you for writing.\nTalk soon!');
  await p.fill('#area', ''); await type('#area', '/hi'); await p.keyboard.type('Ana'); ok('cursor position', await p.inputValue('#area') === 'Dear Ana,\nBest, M');
  await p.fill('#area', ''); await type('#area', ';day'); ok('date filled', /^On .*20\d\d/.test(await p.inputValue('#area')));
  await p.fill('#area', ''); await type('#area', ';bn'); ok('Bangla and emoji', await p.inputValue('#area') === 'ধন্যবাদ 😀');
  await p.fill('#area', ''); await p.click('#area'); await p.keyboard.type(';home and more text', { delay: 0 }); await p.waitForTimeout(300); ok('fast typing', await p.inputValue('#area') === '14 Lake Road, Block C and more text');
  await p.fill('#area', ''); await type('#area', ';hox'); await p.keyboard.press('Backspace'); await p.keyboard.type('me'); await p.waitForTimeout(200); ok('works after backspace', await p.inputValue('#area') === '14 Lake Road, Block C');
  for (const u of ['example.com/hi', 'https://hi/hi', 'and/hi', 'x//hi']) { await p.fill('#area', ''); await type('#area', u); ok('address stays: ' + u, await p.inputValue('#area') === u); }
  await p.fill('#area', 'example.com'); await p.click('#area'); await p.keyboard.press('End'); await type('#area', ''); await p.keyboard.press('End'); await p.keyboard.type('/hi', { delay: 20 }); await p.waitForTimeout(250); ok('address stays when finished later', await p.inputValue('#area') === 'example.com/hi');
  await p.fill('#area', ''); await type('#area', 'so (/hi'); ok('works after a bracket', await p.inputValue('#area') === 'so (Dear ,\nBest, M');
  await type('#pw', ';home'); ok('password field untouched', await p.inputValue('#pw') === ';home');
  await type('#cc', ';home'); ok('card field untouched', await p.inputValue('#cc') === ';home');
  await type('#controlled', ';home'); ok('page notices the change', await p.evaluate(() => window.state) === '14 Lake Road, Block C');
  await type('#email', ';home'); ok('email field', (await p.inputValue('#email')).includes('14 Lake Road'));
  const lines = (s) => p.evaluate((x) => document.querySelector(x).innerText.replace(/\u00a0/g, ' ').replace(/\n+/g, '\n').trim(), s);
  for (const s of ['#ce', '#lexical', '#pm', '#quill']) { await type(s, 'A ;ty B'); const g = await lines(s); console.log(s, JSON.stringify(g)); (globalThis.soft ??= []).push([s + ' editor', g === 'A Thank you for writing.\nTalk soon! B']); await p.keyboard.press('Control+a'); await p.keyboard.press('Delete'); await type(s, '/hi'); await p.keyboard.type('Ana', { delay: 20 }); const g2 = await lines(s); console.log(s, JSON.stringify(g2)); soft.push([s + ' cursor position', g2 === 'Dear Ana,\nBest, M']); } console.log(soft.filter((x) => !x[1])); for (const x of soft) ok(...x);
  await p.click('#shadow >> input'); await p.keyboard.type(';home', { delay: 20 }); await p.waitForTimeout(200); ok('shadow DOM', (await p.locator('#shadow input').inputValue()) === '14 Lake Road, Block C');
  const f = p.frameLocator('#frame').locator('#f'); await f.click(); await p.waitForTimeout(100); await p.keyboard.type(';home', { delay: 20 }); await p.waitForTimeout(250); ok('inside a frame', await f.inputValue() === '14 Lake Road, Block C');
  await p.evaluate(() => forge()); await p.waitForTimeout(300); ok('a page can’t fake typing to get a snippet', await p.inputValue('#text') === ';ty');
  const leaked = await p.evaluate(async () => { try { return await window.chrome?.runtime?.sendMessage?.('x', { type: 'view' }); } catch (e) { return null; } }); ok('page has no extension access', !leaked);

  // Popup, pausing
  const pop = await ctx.newPage(); await pop.setViewportSize({ width: 360, height: 520 }); await pop.goto(`chrome-extension://${id}/popup.html`); await pop.waitForSelector('ul .item'); await pop.screenshot({ path: SHOT + '/popup.png' });
  await pop.evaluate(() => chrome.runtime.sendMessage({ type: 'setPaused', host: '127.0.0.1', paused: true })); await p.bringToFront(); await p.fill('#area', ''); await p.waitForTimeout(200); await type('#area', ';home'); ok('paused site', await p.inputValue('#area') === ';home');
  await pop.evaluate(async () => { await chrome.runtime.sendMessage({ type: 'setPaused', host: '127.0.0.1', paused: false }); await chrome.runtime.sendMessage({ type: 'saveMode', mode: 'space' }); }); await p.waitForTimeout(200);
  await p.fill('#area', ''); await type('#area', ';home'); const a1 = await p.inputValue('#area'); await p.keyboard.type(' '); await p.waitForTimeout(250); ok('space mode', a1 === ';home' && await p.inputValue('#area') === '14 Lake Road, Block C ');
  await type('#ce', ' x ;home '); ok('space mode in editor', (await lines('#ce')).includes('x 14 Lake Road, Block C'));
  await pop.evaluate(() => chrome.runtime.sendMessage({ type: 'saveMode', mode: 'instant' })); await pop.close();

  // What the website may ask the extension
  const w = await ctx.newPage(); await w.goto('http://127.0.0.1:9100/account'); await w.waitForSelector('ul .item'); ok('website stays signed in and shows the snippets', w.url().startsWith('http://127.0.0.1:9100/account'));
  await w.close();
  await p.bringToFront(); ok('other sites can’t reach the sign-in', await p.evaluate(() => new Promise((res) => { const c = new MessageChannel(); c.port1.onmessage = () => res(false); postMessage('snipo:connect', location.origin, [c.port2]); setTimeout(() => res(true), 500); })));

  // The list that opens while typing. It sits in a closed shadow root, so look at the host and at what lands in the field.
  await p.bringToFront(); const open = () => p.evaluate(() => [...document.documentElement.children].some((e) => e.getAttribute('popover') === 'manual'));
  const say = async (sel, t) => { await p.click(sel); await p.fill(sel, ''); await p.click(sel); await p.keyboard.type(t, { delay: 30 }); await p.waitForTimeout(300); };
  await say('#area', 'to ;h'); ok('list opens while typing', await open()); await p.screenshot({ path: SHOT + '/list.png' });
  await p.keyboard.press('Enter'); await p.waitForTimeout(300); ok('Enter inserts the marked one', await p.inputValue('#area') === 'to 14 Lake Road, Block C' && !await open());
  await say('#area', 'a ;'); ok('list opens at the first character', await open()); await p.keyboard.press('Enter'); await p.waitForTimeout(150); ok('Enter alone stays Enter', await p.inputValue('#area') === 'a ;\n');
  await say('#area', ';'); await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowUp'); await p.keyboard.press('Tab'); await p.waitForTimeout(300); const got = await p.inputValue('#area'); ok('arrows and Tab choose', got.length > 1 && !got.startsWith(';'));
  await say('#area', ';h'); await p.keyboard.press('Escape'); await p.waitForTimeout(100); ok('Esc closes', !await open()); await p.keyboard.type('o'); await p.waitForTimeout(200); ok('and stays closed for that word', !await open());
  await say('#area', 'x;h'); ok('no list inside a word', !await open());
  await say('#area', ';zz'); ok('no list without a match', !await open());
  await say('#area', ';ho'); const spot = await p.evaluate(() => { const r = [...document.documentElement.children].find((e) => e.getAttribute('popover') === 'manual').getBoundingClientRect(); return { x: r.x + 60, y: r.y + 24 }; }); await p.mouse.move(spot.x, spot.y); await p.mouse.click(spot.x, spot.y); await p.waitForTimeout(300); ok('a click inserts', await p.inputValue('#area') === '14 Lake Road, Block C');
  await p.click('#ce'); await p.keyboard.press('Control+A'); await p.keyboard.press('Delete'); await p.keyboard.type('go ;ho', { delay: 30 }); await p.waitForTimeout(300); ok('list in an editor', await open()); await p.keyboard.press('Enter'); await p.waitForTimeout(350); ok('inserts in an editor', (await lines('#ce')).includes('go 14 Lake Road, Block C'));
  // An editor that gives "/" an element of its own, as slash menus do
  await p.evaluate(() => { const c = document.createElement('div'); c.id = 'split'; c.contentEditable = 'true'; document.body.prepend(c);
    c.addEventListener('input', () => { const g = getSelection(), n = g.anchorNode, at = n?.nodeType === 3 ? n.data.lastIndexOf('/') : -1; if (at < 0 || n.data.length < at + 2 || n.parentNode.className === 'q') return;
      const rest = n.data.slice(at + 1); n.data = n.data.slice(0, at); const m = document.createElement('b'); m.className = 'q'; m.textContent = '/'; const q = document.createElement('span'); q.textContent = rest; n.after(m, q); g.collapse(q.firstChild, rest.length); }); });
  await p.click('#split'); await p.keyboard.type('and/hi', { delay: 30 }); await p.waitForTimeout(250); ok('split editor: address stays', await lines('#split') === 'and/hi');
  await p.evaluate(() => { document.querySelector('#split').innerHTML = ''; }); await p.click('#area'); await p.click('#split'); await p.keyboard.type('so /hi', { delay: 30 }); await p.waitForTimeout(350); ok('split editor: shortcut works', await lines('#split') === 'so Dear ,\nBest, M'); await p.evaluate(() => document.querySelector('#split').remove());
  await say('#area', ';h'); await p.evaluate(() => { const a = document.querySelector('#area'); a.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); }); await p.waitForTimeout(200); ok('a page cannot choose for you', await p.inputValue('#area') === ';h'); await p.keyboard.press('Escape');
  const icon = async (f) => (await ctx.serviceWorkers()[0].evaluate(async (u) => { const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); return chrome.action.getTitle({ tabId: t.id }); }, f));
  ok('icon is on here', await icon('http://127.0.0.1:9001/*') === 'Snipo'); ok('icon is faded on other pages', (await ctx.serviceWorkers()[0].evaluate(() => chrome.action.getTitle({}))).includes('doesn’t work'));
  const ext = await ctx.newPage(); await ext.goto(`chrome-extension://${id}/popup.html`); await p.bringToFront(); const pause = (v) => ext.evaluate((v) => chrome.runtime.sendMessage({ type: 'setPaused', host: '127.0.0.1', paused: v }), v); await pause(true); await p.waitForTimeout(300); ok('icon fades on a paused site', (await icon('http://127.0.0.1:9001/*')).includes('turned off')); await pause(false); await p.waitForTimeout(300); ok('and comes back', await icon('http://127.0.0.1:9001/*') === 'Snipo');

  // Folders, trash, usage and the account menu
  await app.bringToFront(); await app.click('[aria-label="New folder"]'); await app.fill('#work input', 'Secret letters'); await app.click('text=Create folder'); await app.waitForSelector('h1:text("Edit folder")');
  await app.click('ul kbd >> text=;ty'); await app.selectOption('select', { label: 'Secret letters' }); await app.click('text=Save snippet'); await app.waitForSelector('.toast:text("Saved")'); ok('snippet moves into a folder', await app.locator('.group kbd').allTextContents().then((x) => x.join() === ';ty'));
  await app.click('[aria-label="Edit folder Secret letters"]'); await app.click('text=New snippet in this folder'); await app.fill('#shortcut', '/tmp1'); await app.fill('main textarea', 'temporary'); await app.click('text=Save snippet'); await app.waitForSelector('.toast:text("Saved")'); ok('new snippet starts in its folder', await app.locator('.group kbd').count() === 2); await app.screenshot({ path: SHOT + '/folders.png' });
  ok('server never sees the folder name', !sent.join().includes('Secret letters'));
  await app.click('.fold'); ok('folder closes', await app.locator('.group kbd:visible').count() === 0); await app.fill('nav input', 'tempor'); ok('search opens it', await app.locator('.group kbd:visible').count() === 1); await app.fill('nav input', ''); await app.click('.fold');
  await app.click('ul kbd >> text=/tmp1'); await app.click('main >> text="Delete"'); await app.waitForSelector('.toast:has-text("/tmp1 was deleted")'); await app.screenshot({ path: SHOT + '/deleted.png' }); await p.bringToFront(); await p.waitForTimeout(150); await p.fill('#area', ''); await type('#area', '/tmp1'); ok('a deleted shortcut stops working', await p.inputValue('#area') === '/tmp1');
  await app.bringToFront(); await app.click('text=Undo'); await app.waitForSelector('.group kbd:text("/tmp1")'); ok('undo brings it back to its folder', true);
  await app.click('main >> text="Delete"'); await app.waitForSelector('.toast:has-text("/tmp1 was deleted")'); await menu('Trash'); await app.waitForSelector('.rows kbd'); await app.screenshot({ path: SHOT + '/trash.png' }); await app.click('.rows >> text=Restore'); await app.waitForSelector('text=The trash is empty'); ok('restore from the trash', await app.locator('.group kbd').count() === 2);
  await app.click('ul kbd >> text=/tmp1'); await app.click('main >> text="Delete"'); await app.waitForSelector('text=Undo'); await menu('Trash'); await app.click('.rows >> text=Delete for good'); await app.waitForSelector('text=The trash is empty'); ok('deleting for good empties the row', sql('select count(*) from public.snippets') === String(before + 1));
  await menu('Usage'); await app.waitForSelector('h1:text("Usage")'); await app.waitForSelector('.rows'); await app.click('header button.face'); await app.screenshot({ path: SHOT + '/usage.png' }); await app.keyboard.press('Escape'); ok('usage counts', /used your shortcuts \d+ times/.test(await app.textContent('main')) && !sent.join().includes('usage'));
  await app.click('[aria-label="Edit folder Secret letters"]'); await app.fill('#work input', 'Letters'); await app.click('text=Save folder'); await app.waitForSelector('.fold:has-text("Letters")'); await app.click('text=Delete folder'); await app.waitForSelector('.group', { state: 'detached' }); ok('deleting a folder keeps its snippets', await app.locator('ul .item').count() === 5);
  await app.click('[aria-label="New folder"]'); await app.fill('#work input', 'Work'); await app.click('text=Create folder'); await app.click('text=New snippet in this folder'); await app.waitForSelector('#shortcut'); await app.click('ul kbd >> text=;ty'); await app.selectOption('select', { label: 'Work' }); await app.click('text=Save snippet'); await app.waitForSelector('.toast:text("Saved")');
  await menu('Manage your account'); const [dl] = await Promise.all([app.waitForEvent('download'), app.click('text=Export snippets')]); const exp = JSON.parse(fs.readFileSync(await dl.path())); ok('export carries the folder', exp.snippets.find((x) => x.shortcut === ';ty').folder === 'Work');
  { const pop = await ctx.newPage(); await pop.setViewportSize({ width: 320, height: 420 }); await pop.goto(`chrome-extension://${id}/popup.html`); await pop.waitForSelector('.group kbd'); await pop.screenshot({ path: SHOT + '/popup.png' }); await pop.click('header button.face'); await pop.screenshot({ path: SHOT + '/popup-menu.png' }); await pop.close(); }

  // Second device: sync, conflicts, isolation
  const dirB = fs.mkdtempSync('/tmp/prof-'); let two = await launch(dirB); let b = await two.ctx.newPage(); b.on('dialog', (d) => d.accept());
  const signIn = async (pg, e, w, stay) => { await pg.fill('input[type=email]', e); await pg.fill('input[type=password]', w); if (stay) await pg.check('input[type=checkbox]'); await pg.click('button[type=submit]'); };
  await b.goto(`chrome-extension://${two.id}/app.html`); await b.waitForSelector('h1'); await signIn(b, EMAIL, 'wrong password 123'); await b.waitForSelector('text=don’t match'); ok('wrong password refused', true);
  await signIn(b, EMAIL, PASS, true); await b.waitForSelector('ul .item', { timeout: 20000 }); ok('second device gets all snippets', await b.locator('ul .item').count() === 5);
  await b.click('ul kbd >> text=;home'); await b.fill('main textarea >> nth=0', '99 New Street'); await b.click('text=Save snippet'); await b.waitForSelector('.toast:text("Saved")');
  await app.bringToFront(); await app.click('ul kbd >> text=;home'); await app.fill('main textarea >> nth=0', 'stale edit'); await app.click('text=Save snippet'); await app.waitForSelector('text=was changed on another device'); ok('conflict is caught', true);
  await app.click('ul kbd >> text=;ty'); await app.click('ul kbd >> text=;home'); ok('newer version arrives', await app.inputValue('main textarea >> nth=0') === '99 New Street');
  // Stay signed in across restart; not for the first profile
  await two.ctx.close(); two = await launch(dirB); b = await two.ctx.newPage(); await b.goto(`chrome-extension://${two.id}/app.html`); await b.waitForSelector('ul .item', { timeout: 8000 }); ok('stays signed in after a restart when asked to', await b.locator('ul .item').count() === 5);
  // Updating the extension must not leave open tabs dead
  const old = await two.ctx.newPage(); await old.goto('http://127.0.0.1:9001/'); const cx = await two.ctx.newPage(); await cx.goto('chrome://extensions');
  await cx.evaluate(async (id) => { await chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }); await chrome.developerPrivate.reload(id, { failQuietly: true }); }, two.id); await old.waitForTimeout(2500);
  await old.bringToFront(); await old.click('#area'); await old.keyboard.type(';home', { delay: 30 }); await old.waitForTimeout(400); ok('open tabs keep working after an update', await old.inputValue('#area') === '99 New Street');
  await old.close(); await cx.close(); b = await two.ctx.newPage();
  const j = JSON.stringify; const other = sql(`select s.id from public.snippets s join auth.users u on u.id=s.user_id where u.email='${EMAIL}' limit 1`);
  const anon = await fetch('http://127.0.0.1:9000/rest/v1/snippets?select=*'); ok('anonymous reads refused', anon.status === 401);
  const u2 = await (await fetch('http://127.0.0.1:9000/auth/v1/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: j({ email: 'o' + EMAIL, password: 'xxxxxxxxxxxx' }) })).json();
  const H = { authorization: 'Bearer ' + u2.access_token, 'content-type': 'application/json', prefer: 'return=representation' };
  ok('another user sees nothing', (await (await fetch('http://127.0.0.1:9000/rest/v1/snippets?select=*', { headers: H })).json()).length === 0 && (await (await fetch('http://127.0.0.1:9000/rest/v1/vaults?select=*', { headers: H })).json()).length === 0);
  ok('another user can’t change or delete', (await (await fetch('http://127.0.0.1:9000/rest/v1/snippets?id=eq.' + other, { method: 'DELETE', headers: H })).json()).length === 0);
  const owner = sql(`select id from auth.users where email='${EMAIL}'`); ok('can’t write into someone else’s account', (await fetch('http://127.0.0.1:9000/rest/v1/snippets', { method: 'POST', headers: H, body: j({ id: crypto.randomUUID(), user_id: owner, ciphertext: 'v1.a.b' }) })).status === 403);

  // Password change signs others out; old password dies
  await menu('Manage your account'); await app.waitForSelector('text=Change password'); await app.screenshot({ path: SHOT + '/settings.png' });
  const cp = app.locator('form', { hasText: 'New password' }); await cp.locator('input').nth(0).fill(PASS); await cp.locator('input').nth(1).fill(PASS2); await cp.locator('button').click(); await app.waitForSelector('text=Password changed', { timeout: 20000 });
  ok('pending slot cleared', sql(`select count(*) from public.vaults where wrapped_key_pending is not null`) === '0');
  await menu('Sign out'); await app.waitForSelector('h1:text("Sign in")'); await p.bringToFront(); await p.fill('#area', ''); await p.waitForTimeout(200); await type('#area', ';home'); ok('nothing expands when signed out', await p.inputValue('#area') === ';home');
  await app.bringToFront(); await signIn(app, EMAIL, PASS); await app.waitForSelector('text=don’t match'); ok('old password refused', true);
  // Forgot password with real email
  await app.click('text=Forgot password'); await app.fill('input[type=email]', EMAIL); await app.click('button[type=submit]'); await app.waitForSelector('h1:text("Choose a new password")', { timeout: 15000 }); await app.waitForTimeout(500);
  const url = mail.replace(/=\r\n/g, '').replace(/=3D/g, '=').match(/href="([^"]+)"/)[1].replace(/&amp;/g, '&'); console.log('mail link', url.replace(/token=[^&]+/, 'token=…'));
  const fill = async (rk) => { const i = app.locator('form input:not([type=checkbox])'); await i.nth(0).fill(url); await i.nth(1).fill(rk); await i.nth(2).fill(PASS3); await app.click('button[type=submit]'); };
  await app.screenshot({ path: SHOT + '/reset.png' });
  await fill('A'.repeat(32)); await app.waitForSelector('text=doesn’t match this account', { timeout: 15000 }); ok('wrong recovery key refused, link not used up', true);
  await fill(recovery.toLowerCase().replace(/-/g, ' ')); await app.waitForSelector('ul .item', { timeout: 20000 }); ok('recovery brings snippets back', await app.locator('ul .item').count() === 5);
  // Offline and expired refresh on device two
  await b.bringToFront();
  // token still valid up to an hour, so force expiry
  await b.goto(`chrome-extension://${two.id}/popup.html`);
  await b.evaluate(() => new Promise((res) => { const r = indexedDB.open('snipo'); r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite').objectStore('kv'); const g = t.get('account'); g.onsuccess = () => { if (!g.result) return res(); t.put({ ...g.result, expires: 0 }, 'account').onsuccess = res; }; }; }));
  const exported = await b.evaluate(() => new Promise((res) => { const r = indexedDB.open('snipo'); r.onsuccess = () => { const g = r.result.transaction('kv').objectStore('kv').get('key'); g.onsuccess = () => crypto.subtle.exportKey('raw', g.result).then(() => res('exported'), () => res('blocked')); }; })); ok('stored key can’t be exported', exported === 'blocked');
  await two.ctx.close(); two = await launch(dirB); b = await two.ctx.newPage(); await b.goto(`chrome-extension://${two.id}/app.html`); await b.waitForSelector('text=You were signed out', { timeout: 8000 }).catch(() => b.waitForSelector('h1:text("Sign in")')); ok('other device is signed out after a password change', await b.locator('ul .item').count() === 0);
  await two.ctx.close();
  // Delete account
  await app.bringToFront(); await menu('Manage your account'); await app.locator('form', { hasText: 'Delete my account' }).locator('input').fill(PASS3); await app.click('text=Delete my account'); await app.waitForSelector('h1:text("Sign in")', { timeout: 20000 });
  ok('account deletion erases everything', sql(`select (select count(*) from public.snippets where user_id='${owner}') + (select count(*) from public.vaults where user_id='${owner}') + (select count(*) from auth.users where id='${owner}')`) === '0');
  await ctx.close(); ({ ctx, id } = await launch(dir)); const z = await ctx.newPage(); await z.goto(`chrome-extension://${id}/app.html`); await z.waitForSelector('h1:text("Sign in")'); 
  const E3 = 'c' + EMAIL; await z.click('text=Create account'); await z.fill('input[type=email]', E3); for (const i of [0, 1]) await z.locator('input[type=password]').nth(i).fill(PASS); await z.click('button[type=submit]'); await z.waitForSelector('.recovery', { timeout: 15000 });
  await ctx.close(); ({ ctx, id } = await launch(dir)); const y = await ctx.newPage(); await y.goto(`chrome-extension://${id}/app.html`); await y.waitForSelector('h1'); ok('asks to sign in after a restart by default', await y.textContent('h1') === 'Sign in');
  const real = errs.filter((e) => !/status of (400|401|403)/.test(e)); console.log('page errors:', real); ok('no page errors', real.length === 0);
  await ctx.close(); console.log(passed + ' checks passed'); process.exit(0);
})().catch(async (e) => { console.error(e.message); await globalThis.dbg?.screenshot({ path: SHOT + '/fail.png' }).catch(() => {}); console.log(await globalThis.dbg?.evaluate(() => [...document.querySelectorAll('.error,.done')].map((x) => x.textContent))); console.log(sent.slice(-3).map((s) => s.slice(0, 300))); process.exit(1); });
