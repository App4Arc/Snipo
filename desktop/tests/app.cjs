// The app itself, against the local servers of ../../tests/server.sh.
// SNIPO_TEST_SERVER=http://127.0.0.1:9000 node build.mjs && xvfb-run -a node tests/app.cjs
process.env.SERVE = '1';
const { _electron } = require('/opt/node22/lib/node_modules/playwright'); const fs = require('fs');
const http = require('http');
const { execFileSync } = require('child_process');
const root = __dirname + '/..'; const SHOT = process.env.SHOTS || '/tmp/shots'; fs.mkdirSync(SHOT, { recursive: true });
const sent = [];
http.createServer((q, s) => { if (q.url === '/latest') return s.end(JSON.stringify({ tag_name: 'v1.0.0', body: 'New.\n\nBuild 999', assets: ['Snipo-1.0.0.dmg', 'Snipo-Setup-1.0.0.exe', 'Snipo-1.0.0.deb', 'Snipo-1.0.0.rpm'].map((name) => ({ name, browser_download_url: 'https://github.com/App4Arc/snipo/releases/download/v1.0.0/' + name })) })); let b = []; q.on('data', (d) => b.push(d)).on('end', () => { b = Buffer.concat(b); sent.push(q.method + ' ' + q.url + ' ' + b); const auth = q.url.startsWith('/auth/v1');
  const r = http.request({ host: '127.0.0.1', port: auth ? 9998 : 9999, path: q.url.replace(/^\/(auth|rest)\/v1/, ''), method: q.method, headers: q.headers }, (a) => { s.writeHead(a.statusCode, a.headers); a.pipe(s); }); r.on('error', () => { s.writeHead(502); s.end(); }); r.end(b); }); }).listen(9000, '127.0.0.1');
let bad = 0; const ok = (n, v, got) => { if (!v) bad++; console.log(v ? 'ok  ' : 'FAIL', n, v ? '' : JSON.stringify(got)); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const EMAIL = `d${Date.now()}@example.com`, PASS = 'correct horse battery staple';
const D = fs.mkdtempSync('/tmp/snipo-app-'); const got = () => fs.readFileSync(D + '/in', 'utf8'); const says = (l) => fs.appendFileSync(D + '/out', l + '\n');
const launch = async () => {
  const app = await _electron.launch({ executablePath: root + '/node_modules/electron/dist/electron', args: ['--no-sandbox', '--password-store=basic', `--user-data-dir=${D}/data`, root], env: { ...process.env, NODE_OPTIONS: '', SNIPO_FAKE: D, SNIPO_TEST_LATEST: 'http://127.0.0.1:9000/latest', SNIPO_TEST_KEYS: __dirname + '/fake-keys.cjs' } });
  app.process().stderr.on('data', (d) => { if (!/ERROR:|dbus|NODE_OPTION|libva|Gtk|WARNING/.test(d)) console.log('stderr', String(d).slice(0, 600)); });
  let p; for (let i = 0; i < 80 && !p; i++) { p = app.windows().find((w) => /account/.test(w.url())); await wait(100); }
  p.setDefaultTimeout(8000); p.on('pageerror', (e) => ok('page error ' + e.message, false)); p.on('dialog', (d) => d.accept());
  return { app, p, list: () => app.windows().find((w) => /list\.html/.test(w.url())) };
};
let first;
(async () => {
  let { app, p, list } = await launch(); first = app;
  await p.waitForSelector('h1:text("Sign in to Snipo")'); ok('opens at sign in', true); await p.click('text=Sign in here instead'); await p.screenshot({ path: SHOT + '/d-signin.png' });
  await p.click('text=Create account'); await p.fill('input[type=email]', EMAIL); for (const i of [0, 1]) await p.locator('input[type=password]').nth(i).fill(PASS);
  ok('staying signed in is on', await p.isChecked('input[type=checkbox]')); await p.click('button[type=submit]');
  await p.waitForSelector('.recovery', { timeout: 15000 }); await p.check('input[type=checkbox]'); await p.click('text=Continue'); await p.waitForSelector('#work'); ok('creates an account', true);
  await p.screenshot({ path: SHOT + '/d-first.png' }); ok('browsers are included from the start', got().includes('off\t') && !/off\t.*chrome/.test(got()), got()); ok('nothing about an extension', !/extension/i.test(await p.textContent('body')));
  await p.click('header button.face'); await p.click('.menu >> text=Manage your account'); await p.click('text=In web browsers too'); await wait(300); ok('and can be left out', /off\t.*chrome/.test(got()), got()); await p.click('text=In web browsers too');
  const add = async (s, name, t) => { await p.click('[aria-label="New snippet"]'); await p.fill('#shortcut', s); await p.fill('main input >> nth=0', name); await p.fill('main textarea', t); await p.click('text=Save snippet'); await p.waitForSelector('.toast:text("Saved")'); };
  await add('/address', 'Home address', '12 Lake Road\nDhaka'); await add('/hi', '', 'Dear {cursor},\nThanks'); await add('/admin', 'Admin mail', 'admin@example.com'); await wait(200);
  ok('the helper learns the shortcuts, not the texts', got().includes('codes\tinstant\t/address\t/hi\t/admin') && !/Lake Road|Thanks/.test(got()), got());
  ok('the server sees none of it', !/Lake Road|address|correct horse/.test(sent.join('\n')));
  await p.screenshot({ path: SHOT + '/d-main.png' });
  says('app\tnotepad'); says('fire\t7\t/address'); await wait(300); ok('gives the text when typed', got().includes('insert\t7\t0\t12 Lake Road\\nDhaka\n'), got());
  says('fire\t8\t/hi'); await wait(300); ok('and where the cursor goes', got().includes('insert\t8\t8\tDear ,\\nThanks\n'), got());
  says('fire\t9\t/none'); await wait(200); ok('refuses what it doesn’t know', got().includes('cancel\t9'));
  says('offer\t300\t200\t18\t1\t0\t/address\t/admin'); await wait(600); const l = list();
  const b = await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows().find((x) => /list\.html/.test(x.webContents.getURL())); return { ...w.getBounds(), v: w.isVisible(), f: w.isFocusable() }; });
  ok('the list opens under the caret', b.v && b.y === 222 && b.x === 276 && b.width < 420, b); ok('with names', (await l.textContent('#panel')).includes('/adminAdmin mail'), await l.textContent('#panel')); await l.screenshot({ path: SHOT + '/d-list.png' });
  await l.locator('.row').nth(1).dispatchEvent('mousedown'); await wait(200); ok('a click picks', got().includes('pick\t1'), got());
  says('none'); await wait(200); ok('the list closes', !(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((x) => /list\.html/.test(x.webContents.getURL())).isVisible())));
  const visible = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((x) => /list\.html/.test(x.webContents.getURL()))?.isVisible());
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((x) => /list\.html/.test(x.webContents.getURL())).webContents.forcefullyCrashRenderer()); await wait(1500);
  says('offer\t300\t200\t18\t1\t0\t/address'); await wait(700); ok('the list comes back after its page crashed', await visible()); says('none'); await wait(200);
  says('offer\t300\t99999\t18\t1\t0\t/address'); await wait(600); ok('and never opens outside the screen', await app.evaluate(({ BrowserWindow, screen }) => { const b = BrowserWindow.getAllWindows().find((x) => /list\.html/.test(x.webContents.getURL())).getBounds(), a = screen.getPrimaryDisplay().workArea; return b.y + b.height <= a.y + a.height; })); says('none');
  ok('the list is on from the start', got().includes('list\ton') && !got().includes('list\toff'));
  await p.click('header button.face'); await p.click('.menu >> text=Manage your account'); await p.click('text=Show suggestions while typing'); await wait(300); ok('and can be turned off', got().trim().includes('list\toff'), got().slice(-300)); await p.click('text=Show suggestions while typing'); await wait(200);
  await p.click('ul .item:has(kbd:text-is("/address"))'); await p.click('main >> text="Copy"'); await p.waitForSelector('h1:text("Copy of /address")'); await wait(200); ok('copies', (await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r/g, '') === '12 Lake Road\nDhaka');
  await p.click('text=Save snippet'); await p.waitForSelector('ul kbd >> text=/2address'); ok('the copy can be saved', await p.locator('ul .item').count() === 4); await p.click('main >> text=Delete'); await p.waitForSelector('.toast:has-text("deleted")'); await wait(200);
  await p.waitForSelector('.notice:has-text("A new version of Snipo is ready")'); ok('says there is a new version', true); await p.screenshot({ path: SHOT + '/d-update.png' });
  const menu = async (t) => { await p.click('header button.face'); await p.click('.menu >> text=' + t); };
  await menu('Usage'); await p.waitForSelector('text=2 times'); ok('counts use', true);
  await menu('Manage your account'); await p.waitForSelector('text=On this computer'); await p.click('text=After pressing Space'); await wait(200); ok('after Space', got().trim().split('\n').at(-1).startsWith('codes\tspace\t/address'), got());
  await p.screenshot({ path: SHOT + '/d-settings.png' });
  says('fire\t10\t/address'); await wait(300); ok('keeps the space', got().includes('Dhaka \n'), got());
  await p.click('text=Replace shortcuts in all apps'); await wait(300); ok('off means off', got().trim().split('\n').at(-1) === 'codes\tspace', got());
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((x) => /account/.test(x.webContents.getURL())).close()); await wait(200);
  ok('closing the window keeps it running', !(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((x) => /account/.test(x.webContents.getURL())).isVisible())));
  const files = execFileSync('grep', ['-rlE', 'Lake Road|correct horse|Home address', D + '/data'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] , ...{} }).toString?.() ?? ''; ok('nothing readable on disk', !files, files);
})().catch((e) => { if (e.status === 1) return ok('nothing readable on disk', true); bad++; console.log('FAIL', e.message.slice(0, 900)); }).then(async () => {
  const gone = new Promise((r) => first.process().on('exit', r)); await first.evaluate(({ app }) => { setTimeout(() => app.quit()); }); ok('quits', await Promise.race([gone.then(() => true), wait(5000)])); await wait(300);
  const { p, app } = await launch(); await p.waitForSelector('kbd:text("/address")'); ok('still signed in after a restart', true); ok('and still off', /codes\tspace\n/.test(got()), got());
  const n = await p.evaluate(async () => { try { return (await fetch('https://example.com')).status; } catch { return 'blocked'; } }); ok('the window can’t reach the internet', n === 'blocked', n);
  await p.click('header button.face'); await p.click('.menu >> text=Sign out'); await p.waitForSelector('h1:text("Sign in")'); ok('signs out', !fs.existsSync(D + '/data/account') && !fs.existsSync(D + '/data/snippets'));
  console.log(bad ? bad + ' failed' : 'all passed'); app.process().kill(); process.exit(bad ? 1 : 0);
}).catch((e) => { console.log('FAIL', e.message.slice(0, 900)); process.exit(1); });
