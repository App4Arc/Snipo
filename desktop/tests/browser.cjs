// Signing in through the browser, and updating: the app, the website and the local servers together.
// bash ../tests/server.sh; (cd ../site && node build.mjs); SNIPO_TEST_SERVER=http://127.0.0.1:9000 node build.mjs && xvfb-run -a node tests/browser.cjs
const { _electron, chromium } = require('/opt/node22/lib/node_modules/playwright'); const fs = require('fs'), http = require('http'), crypto = require('crypto');
process.env.APP4ARC ??= 'http://127.0.0.1:3000'; require('../../tests/serve-site.cjs');
const root = __dirname + '/..', SHOT = process.env.SHOTS || '/tmp/shots'; fs.mkdirSync(SHOT, { recursive: true });
let bad = 0; const ok = (n, v, got) => { if (!v) bad++; console.log(v ? 'ok  ' : 'FAIL', n, v ? '' : JSON.stringify(got)); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms)); const until = async (f, ms = 8000) => { for (let t = 0; t < ms; t += 100) { const v = await f(); if (v) return v; await wait(100); } return false; };
// The edge function itself, with the server's secret key
const b64 = (x) => Buffer.from(x).toString('base64url'); const head = `${b64('{"alg":"HS256","typ":"JWT"}')}.${b64(JSON.stringify({ role: 'service_role', exp: 4e9 }))}`;
const SECRET = `${head}.${crypto.createHmac('sha256', 'local-test-secret-at-least-32-characters-long').update(head).digest('base64url')}`;
let connect; globalThis.Deno = { env: { get: (k) => ({ SUPABASE_URL: 'http://127.0.0.1:9000', SUPABASE_SERVICE_ROLE_KEY: SECRET })[k] }, serve: (f) => { connect = f; } };
const sent = []; const PACKAGE = crypto.randomBytes(300_000); let digest = 'sha256:' + crypto.createHash('sha256').update(PACKAGE).digest('hex'); let build = 999;
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
http.createServer((q, s) => { const b = []; q.on('data', (d) => b.push(d)).on('end', async () => { const body = Buffer.concat(b); sent.push(`${q.method} ${q.url} ${body}`);
  if (q.url === '/latest') return s.end(JSON.stringify({ tag_name: 'v9.0.0', body: `New.\n\nBuild ${build}`, assets: ['.dmg', '.exe', '.deb', '.rpm'].map((e) => ({ name: 'Snipo-9.0.0' + e, size: PACKAGE.length, digest, browser_download_url: 'http://127.0.0.1:9000/package' })) }));
  if (q.url === '/package') return s.end(PACKAGE);
  if (q.method === 'OPTIONS') { s.writeHead(204, CORS); return s.end(); }
  if (q.url === '/functions/v1/connect') { const r = await connect(new Request('http://x/', { method: q.method, headers: { ...q.headers, origin: 'https://snipo.app4arc.com' }, body })); s.writeHead(r.status, { ...Object.fromEntries(r.headers), ...CORS }); return s.end(await r.text()); }
  const auth = q.url.startsWith('/auth/v1'); const r = http.request({ host: '127.0.0.1', port: auth ? 9998 : 9999, path: q.url.replace(/^\/(auth|rest)\/v1/, ''), method: q.method, headers: q.headers }, (a) => { s.writeHead(a.statusCode, { ...a.headers, ...CORS }); a.pipe(s); }); r.on('error', () => { s.writeHead(502); s.end(); }); r.end(body); }); }).listen(9000, '127.0.0.1');
const launch = async (env = {}, D = fs.mkdtempSync('/tmp/snipo-b-')) => {
  const app = await _electron.launch({ executablePath: root + '/node_modules/electron/dist/electron', args: ['--no-sandbox', '--password-store=basic', `--user-data-dir=${D}/data`, root], env: { ...process.env, NODE_OPTIONS: '', SNIPO_FAKE: D, SNIPO_TEST_KEYS: __dirname + '/fake-keys.cjs', ...env } });
  let p; await until(() => (p = app.windows().find((w) => /account/.test(w.url())))); p.setDefaultTimeout(8000); p.on('pageerror', (e) => ok('page error ' + e.message, false)); p.on('dialog', (d) => d.accept());
  await app.evaluate(({ shell }) => { globalThis.opened = []; shell.openExternal = async (u) => { globalThis.opened.push(u); }; });
  return { app, p, D, opened: () => app.evaluate(() => globalThis.opened) };
};
(async () => {
  await import('data:text/javascript,' + encodeURIComponent(fs.readFileSync(root + '/../supabase/functions/connect/index.ts', 'utf8')));
  const EMAIL = `b${Date.now()}@example.com`, PASS = 'correct horse battery staple';
  const b = await chromium.launch({ channel: 'chromium' }); const c = await b.newContext({ viewport: { width: 1100, height: 760 } }); const errs = [];
  const tab = async (u) => { const p = await c.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text())); p.on('dialog', (d) => d.accept()); await p.goto(u); return p; };
  const a = await launch(); const { p } = a;
  await p.waitForSelector('h1:text("Sign in to Snipo")'); await p.screenshot({ path: SHOT + '/b-first.png' });
  await p.click('text=Sign in with your browser'); const url = (await until(async () => (await a.opened())[0])); ok('the app opens the website', /^http:\/\/127\.0\.0\.1:9100\/connect#port=\d+&state=/.test(url), url); await p.screenshot({ path: SHOT + '/b-waiting.png' });
  const q = new URLSearchParams(url.split('#')[1]), at = `http://127.0.0.1:${q.get('port')}/`;
  ok('strangers get nothing', (await fetch(at)).status === 404 && (await fetch(`${at}?state=${q.get('state')}&sealed=x.v1.a.b`)).status === 404);
  // Not signed in there yet: a new account, kept in the browser
  let w = await tab(url); await w.click('text=Create account'); await w.fill('input[type=email]', EMAIL); for (const i of [0, 1]) await w.locator('input[type=password]').nth(i).fill(PASS); await w.check('input[type=checkbox]'); await w.click('button[type=submit]');
  await w.waitForSelector('.recovery', { timeout: 15000 }); await w.check('input[type=checkbox]'); await w.click('text=Continue'); await w.waitForSelector('h1:text("Sign in to the Snipo app?")'); ok('asks before it signs in the app', (await w.textContent('main')).includes(EMAIL) && !fs.existsSync(a.D + '/data/account')); await w.screenshot({ path: SHOT + '/b-allow.png' });
  await w.click('button:text-is("Allow")'); await w.waitForSelector('h1:text("You’re signed in")'); ok('the browser says it worked', true); await w.screenshot({ path: SHOT + '/b-done.png' });
  await p.waitForSelector('#work'); ok('the app is signed in', true);
  const secrets = sent.filter((x) => /functions/.test(x)).join(); ok('the server never gets the key', !/raw|sealed/.test(sent.join('\n')), secrets);
  // Both keep working, each with a sign-in of its own
  await p.click('[aria-label="New snippet"]'); await p.fill('#shortcut', '/one'); await p.fill('main textarea', 'From the app'); await p.click('text=Save snippet'); await p.waitForSelector('.toast:text("Saved")');
  w = await tab('http://127.0.0.1:9100/account'); await w.waitForSelector('kbd:text("/one")'); await w.click('kbd:text("/one")'); ok('the browser opens what the app saved', await w.inputValue('main textarea') === 'From the app');
  // Closing the window on the settings: next time it starts at the snippets
  await p.click('header button.face'); await p.click('.menu >> text=Manage your account'); await p.waitForSelector('text=On this computer');
  const win = (f) => a.app.evaluate(({ BrowserWindow, app }, x) => { const y = BrowserWindow.getAllWindows().find((z) => /account/.test(z.webContents.getURL())); if (x === 'close') y.close(); else app.emit('activate'); }, f);
  await win('close'); await wait(300); await win('open'); await wait(200); ok('opens at the snippets after closing on the settings', !(await p.textContent('main')).includes('On this computer'));
  await p.click('kbd:text("/one")'); await p.fill('main textarea', 'Not saved yet'); await win('close'); await wait(300); await win('open'); ok('but keeps unsaved text', await p.inputValue('main textarea') === 'Not saved yet'); await p.click('text=Save snippet'); await p.waitForSelector('.toast:text("Saved")');
  // Signed in there already: one click
  await p.click('header button.face'); await p.click('.menu >> text=Sign out'); await p.waitForSelector('h1:text("Sign in to Snipo")'); await p.click('text=Sign in with your browser'); const again = await until(async () => (await a.opened())[1]);
  w = await tab(again); await w.click('button:text-is("Allow")'); await w.waitForSelector('h1:text("You’re signed in")'); await p.waitForSelector('kbd:text("/one")'); ok('already signed in there: one click', true);
  // A browser signed in before this version can't give out its key: it asks for the password once
  await w.evaluate(async () => { const d = await new Promise((r) => { const q = indexedDB.open('snipo', 1); q.onsuccess = () => r(q.result); }); const s = () => d.transaction('kv', 'readwrite').objectStore('kv'); const k = await new Promise((r) => { const q = s().get('key'); q.onsuccess = () => r(q.result); }); const old = await crypto.subtle.importKey('raw', await crypto.subtle.exportKey('raw', k), 'AES-GCM', false, ['encrypt', 'decrypt']); await new Promise((r) => { s().put(old, 'key').onsuccess = r; }); });
  await p.click('header button.face'); await p.click('.menu >> text=Sign out'); await p.click('text=Sign in with your browser'); const third = await until(async () => (await a.opened())[2]);
  w = await tab(third); await w.click('button:text-is("Allow")'); await w.fill('input[type=password]', PASS); await w.click('button:text-is("Allow")'); await w.waitForSelector('h1:text("You’re signed in")'); await p.waitForSelector('kbd:text("/one")'); ok('an older sign-in there asks for the password once', true);
  w = await tab('http://127.0.0.1:9100/connect'); await w.waitForSelector('h1:text("Open Snipo first")'); ok('the page alone does nothing', true);
  ok('no errors in the browser', !errs.length, errs); await p.click('header button.face'); await p.click('.menu >> text=Sign out'); await p.click('text=Sign in here instead'); await p.waitForSelector('input[type=email]'); await p.click('text=Use your browser'); await p.waitForSelector('text=Sign in with your browser'); ok('signing in inside the app is still there', true);
  a.app.process().kill(); await b.close();
  // Updates
  const L = { SNIPO_TEST_LATEST: 'http://127.0.0.1:9000/latest' }; const placed = (x) => until(() => fs.existsSync(x.D + '/data/installed') && fs.readFileSync(x.D + '/data/installed', 'utf8'), 6000);
  let u = await launch({ ...L, SNIPO_TEST_QUIET: '1' }); ok('downloads a new version by itself', await until(() => fs.existsSync(u.D + '/data/updates') && fs.readdirSync(u.D + '/data/updates').some((f) => fs.statSync(`${u.D}/data/updates/${f}`).size === PACKAGE.length)));
  await wait(1500); ok('but not while the window is open', !fs.existsSync(u.D + '/data/installed'));
  await u.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((z) => /account/.test(z.webContents.getURL())).close()); ok('installs it once the window is closed', fs.readFileSync(await placed(u)).equals(PACKAGE));
  u = await launch({ ...L, SNIPO_TEST_QUIET: '0' }); await until(() => fs.existsSync(u.D + '/data/updates')); await u.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((z) => /account/.test(z.webContents.getURL())).close()); await wait(1500); ok('asks first on Mac and Linux', !fs.existsSync(u.D + '/data/installed'));
  await u.p.evaluate(() => { globalThis.snipoApp.ask('getUpdate'); }); ok('“Update now” installs', !!(await placed(u)));
  digest = 'sha256:' + '0'.repeat(64); u = await launch({ ...L, SNIPO_TEST_QUIET: '1' }); await u.p.evaluate(() => { globalThis.snipoApp.ask('getUpdate'); }); ok('refuses a changed file and opens the download page', !!(await until(async () => (await u.opened()).length)) && !fs.readdirSync(u.D + '/data/updates').length && !fs.existsSync(u.D + '/data/installed')); u.app.process().kill();
  digest = 'sha256:' + crypto.createHash('sha256').update(PACKAGE).digest('hex'); const D = fs.mkdtempSync('/tmp/snipo-b-'); fs.mkdirSync(D + '/data'); fs.writeFileSync(D + '/data/settings', JSON.stringify({ autoUpdate: false })); u = await launch({ ...L, SNIPO_TEST_QUIET: '1' }, D); await wait(2500); ok('turned off: it downloads nothing', !fs.existsSync(D + '/data/updates')); u.app.process().kill();
  console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL', e.message.slice(0, 1200)); process.exit(1); });
