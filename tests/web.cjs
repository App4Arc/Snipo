// The website without the extension: it signs in and encrypts by itself.
process.env.SERVE = '1';
const { chromium } = require('/opt/node22/lib/node_modules/playwright'); const fs = require('fs');
const { launch, sql, sent, ok, SHOT } = require('./e2e.cjs');
const U = 'http://127.0.0.1:9100/account', PASS = 'correct horse battery staple', EMAIL = `w${Date.now()}@example.com`;
(async () => {
  const b = await chromium.launch({ channel: 'chromium' }); const errs = [];
  const watch = (p) => { p.setDefaultTimeout(8000); p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text())); p.on('dialog', (d) => d.accept()); return p; };
  let c = await b.newContext({ viewport: { width: 1200, height: 800 } }); let p = watch(await c.newPage());
  const signIn = async (pg, stay) => { await pg.fill('input[type=email]', EMAIL); await pg.fill('input[type=password]', PASS); if (stay) await pg.check('input[type=checkbox]'); await pg.click('button[type=submit]'); await pg.waitForSelector('#work'); };
  const add = async (pg, s, t) => { await pg.click('[aria-label="New snippet"]'); await pg.fill('#shortcut', s); await pg.fill('main textarea', t); await pg.click('text=Save snippet'); await pg.waitForSelector('.toast:text("Saved")'); };
  const menu = async (pg, t) => { await pg.click('header button.face'); await pg.click('.menu >> text=' + t); };
  await p.goto(U); await p.click('text=Create account'); await p.fill('input[type=email]', EMAIL); for (const i of [0, 1]) await p.locator('input[type=password]').nth(i).fill(PASS); await p.click('button[type=submit]');
  await p.waitForSelector('.recovery', { timeout: 15000 }); ok('creates an account without the extension', true); await p.check('input[type=checkbox]'); await p.click('text=Continue');
  await add(p, '/ad1', 'Hidden Lane 7'); await p.screenshot({ path: SHOT + '/web.png' });
  await p.click('[aria-label="New folder"]'); await p.fill('#work input', 'Private things'); await p.click('text=Create folder'); await p.waitForSelector('h1:text("Edit folder")'); ok('saves a snippet and a folder', await p.locator('.group').count() === 1);
  ok('server never sees the text, name or password', !/Hidden Lane|Private things|\/ad1|correct horse/.test(sent.join('\n')) && sql('select count(*) from public.snippets where ciphertext like \'v1.%\'') !== '0');
  await menu(p, 'Usage'); await p.waitForSelector('text=Each computer counts'); await menu(p, 'Manage your account'); ok('no extension settings', !(await p.textContent('main')).includes('When to replace'));
  await p.click('a.brand'); await p.waitForSelector('#try'); ok('the logo goes back to the dashboard', p.url().replace('#', '') === U);
  await p.click('#try'); await p.keyboard.type('To /ad1', { delay: 30 }); await p.waitForTimeout(300); ok('shortcuts can be tried without the extension', await p.inputValue('#try') === 'To Hidden Lane 7'); await p.screenshot({ path: SHOT + '/try.png' });
  await p.click('[aria-label="New snippet"]'); await p.keyboard.type('Tab test'); await p.keyboard.press('Tab'); await p.waitForTimeout(50); await p.keyboard.type('abc'); ok('Name comes first, and the / stays', await p.inputValue('#shortcut') === '/abc');
  // Dragging between folders
  await p.fill('nav input', ''); await p.click('[aria-label="New folder"]'); await p.fill('#work input', 'Bills'); await p.click('text=Create folder'); await p.waitForSelector('.fold:has-text("Bills")');
  const inside = (name) => p.locator(`.group:has(.fold:has-text("${name}")) kbd`).allTextContents().then((x) => x.join());
  await p.click('ul kbd >> text=/ad1'); await p.dragAndDrop('ul .item', '.fold:has-text("Bills")'); await p.waitForTimeout(500); ok('drag into a folder', await inside('Bills') === '/ad1' && await p.locator('select option:checked').textContent() === 'Bills');
  await p.click('.fold:has-text("Private")'); await p.dragAndDrop('ul .item', '.fold:has-text("Private")'); await p.waitForTimeout(500); ok('drag into a closed folder opens it', await inside('Private') === '/ad1' && await inside('Bills') === '' && await p.locator('.group kbd:visible').count() === 1);
  await p.hover('ul .item'); await p.mouse.down(); await p.mouse.move(120, 300, { steps: 5 }); await p.waitForSelector('.outside'); await p.locator('.fold:has-text("Bills")').hover(); await p.screenshot({ path: SHOT + '/drag.png' }); await p.locator('.outside').hover(); await p.locator('.outside').hover(); await p.mouse.up(); await p.waitForTimeout(500);
  ok('drag out of a folder', await p.locator('.group kbd').count() === 0 && await p.locator('ul .item').count() === 1 && await p.locator('.outside').count() === 0);
  await p.fill('main textarea', 'Hidden Lane 8'); await p.dragAndDrop('ul .item', '.fold:has-text("Bills")'); await p.waitForTimeout(500); ok('dragging keeps unsaved text', await p.inputValue('main textarea') === 'Hidden Lane 8'); await p.click('text=Save snippet'); await p.waitForSelector('.toast:text("Saved")'); ok('and saving keeps the new folder', await inside('Bills') === '/ad1');
  await p.fill('main textarea', 'Hidden Lane 7'); await p.click('text=Save snippet'); await p.waitForSelector('.toast:text("Saved")'); await p.reload(); await p.waitForSelector('ul .item'); ok('the move is saved', await inside('Bills') === '/ad1' && !/Bills/.test(sent.join()));
  // Copying
  await c.grantPermissions(['clipboard-read', 'clipboard-write']); const open = (x) => p.click(`ul .item:has(kbd:text-is("${x}"))`);
  await open('/ad1'); ok('Copy is only inside a snippet', await p.locator('nav button:has-text("Copy"), nav [aria-label^=Copy]').count() === 0 && await p.locator('main >> text="Copy"').count() === 1);
  await p.fill('main textarea', 'Hidden Lane 9'); await p.click('main >> text="Copy"'); ok('unsaved changes: save first', (await p.textContent('.toast')).includes('Save first') && p.url().endsWith(await p.getAttribute('.item[aria-current=true]', 'href'))); await p.screenshot({ path: SHOT + '/unsaved.png' });
  await p.fill('main textarea', 'Hidden Lane 7'); await p.click('text=Save snippet'); await p.waitForSelector('.toast:text("Saved")'); await p.screenshot({ path: SHOT + '/saved.png' });
  const under = await p.evaluate(() => [document.querySelector('header .face').getBoundingClientRect().bottom, document.querySelector('.toast').getBoundingClientRect().top, innerWidth - document.querySelector('.toast').getBoundingClientRect().right]); ok('messages are under the account button', under[1] >= under[0] && under[2] < 30);
  await p.click('main >> text="Copy"'); await p.waitForSelector('h1:text("Copy of /ad1")'); ok('Copy opens a copy without a folder', await p.locator('#work select option:checked').textContent() === 'Choose' && await p.inputValue('main textarea') === 'Hidden Lane 7' && (await p.textContent('.toast')).startsWith('Copied') && await p.evaluate(() => navigator.clipboard.readText()) === 'Hidden Lane 7'); await p.screenshot({ path: SHOT + '/copy.png' });
  await p.click('text=Save snippet'); await p.waitForSelector('#work .error:text("Choose a folder")'); ok('nothing is saved before one is chosen', await p.locator('ul .item').count() === 1);
  await p.click('main >> text="Discard"'); await p.waitForSelector('.toast:text("Copy discarded")'); ok('Discard goes back to the first one', await p.textContent('h1') === 'Edit snippet' && await p.inputValue('#shortcut') === '/ad1' && await p.locator('ul .item').count() === 1 && await p.locator('main >> text="Discard"').count() === 0); await p.screenshot({ path: SHOT + '/discarded.png' });
  await p.click('main >> text="Copy"'); await p.waitForSelector('h1:text("Copy of /ad1")'); await p.screenshot({ path: SHOT + '/copy.png' });
  await p.selectOption('#work select', { label: 'Private things' }); await p.click('text=Save snippet'); await p.waitForSelector('.toast:text("Saved")'); ok('then it is saved there', await inside('Private') === '/2ad1' && await inside('Bills') === '/ad1' && await p.textContent('h1') === 'Edit snippet');
  await p.click('main >> text="Copy"'); await p.selectOption('#work select', { label: 'None' }); await p.click('text=Save snippet'); await p.waitForSelector('.toast:text("Saved")'); ok('a copy can stay outside folders', await p.locator('.group kbd').count() === 2 && await p.locator('ul .item').count() === 3 && await p.locator('#work select option:checked').textContent() === 'None');
  await p.click('main >> text=Delete'); await p.waitForSelector('.toast:has-text("deleted")'); await p.screenshot({ path: SHOT + '/deleted.png' }); await p.click('.toast >> text=Undo'); await p.waitForSelector('.toast:text("Restored")'); ok('Undo in the message', await p.locator('ul .item').count() === 3);
  await p.click('main >> text=Delete'); await p.waitForSelector('.toast:has-text("deleted")'); await open('/2ad1'); await p.click('main >> text=Delete'); await p.waitForFunction(() => document.querySelectorAll('ul .item').length === 1);
  await p.route('**/rest/v1/snippets*', (r) => r.abort()); await p.dragAndDrop('ul .item', '.fold:has-text("Private")'); await p.waitForSelector('nav .error:not(:empty)'); ok('a move that fails goes back', await inside('Bills') === '/ad1'); await p.unroute('**/rest/v1/snippets*');
  await p.reload(); await p.waitForSelector('ul .item'); ok('stays signed in when reloaded', true);
  await p.goto(U.replace('account', 'link')); await p.click('a.brand'); await p.waitForSelector('ul .item'); ok('and so does the logo on the page for email links', p.url() === U);
  await p.close(); p = watch(await c.newPage()); await p.goto(U); await p.waitForSelector('h1:text("Sign in")'); ok('signed out once the tab closes, by default', true);
  await p.click('a.brand'); await p.waitForSelector('h1:text("Sign in")'); await p.goto(U.replace('account', 'link')); await p.click('a.brand'); await p.waitForSelector('h1:text("Sign in")'); ok('signed out, the logo leads to sign in', p.url() === U);
  await signIn(p, true); await p.close(); p = watch(await c.newPage()); await p.goto(U); await p.waitForSelector('ul .item'); ok('stays signed in when asked to', true);
  const q = watch(await c.newPage()); await q.goto(U); await q.waitForSelector('ul .item'); await add(q, '/two', 'Second'); await p.waitForSelector('ul kbd >> text=/two'); ok('another tab shows the change', true);
  // Both tabs find their token expired; it can be renewed only once
  await p.evaluate(() => new Promise((res) => { const r = indexedDB.open('snipo'); r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite').objectStore('kv'); const g = t.get('account'); g.onsuccess = () => { t.put({ ...g.result, expires: 0 }, 'account').onsuccess = () => { r.result.close(); res(); }; }; }; }));
  const n = sent.filter((x) => x.includes('grant_type=refresh')).length; await Promise.all([p.reload(), q.reload()]); await p.waitForSelector('ul .item'); await q.waitForSelector('ul .item'); await p.waitForTimeout(1500);
  ok('two tabs renew the sign-in once', sent.filter((x) => x.includes('grant_type=refresh')).length === n + 1 && await p.locator('ul .item').count() === 2 && await q.locator('ul .item').count() === 2);
  await menu(q, 'Sign out'); await q.waitForSelector('h1:text("Sign in")'); await p.waitForSelector('h1:text("Sign in")'); ok('signing out counts for every tab', true); await c.close();
  // A sign-in from the server Snipo used before
  c = await b.newContext(); p = watch(await c.newPage()); await p.goto(U); await signIn(p, true); await p.waitForSelector('ul .item');
  await p.evaluate(() => new Promise((res) => { const access = 'x.' + btoa(JSON.stringify({ iss: 'https://uigkdshyiwcyahiaktrd.supabase.co/auth/v1' })) + '.x'; const r = indexedDB.open('snipo'); r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite').objectStore('kv'); const g = t.get('account'); g.onsuccess = () => { t.put({ ...g.result, access }, 'account').onsuccess = () => { r.result.close(); res(); }; }; }; }));
  await p.reload(); await p.waitForSelector('h1:text("Sign in")'); await signIn(p, true); await p.waitForSelector('ul .item'); ok('a sign-in from the old server asks to sign in again', true); await c.close();
  // An extension too old for this page
  c = await b.newContext(); p = watch(await c.newPage()); await p.addInitScript(() => addEventListener('message', (e) => { const l = e.ports[0]; if (!l) return; l.onmessage = ({ data }) => l.postMessage({ n: data.n, ok: true, value: { snippets: null } }); l.postMessage('ready'); }));
  await p.goto(U); await signIn(p); ok('works beside an older extension', !/extension/i.test(await p.textContent('body'))); await c.close();
  c = await b.newContext(); p = watch(await c.newPage()); await p.addInitScript(() => addEventListener('message', (e) => { const l = e.ports[0]; if (!l) return; l.onmessage = ({ data }) => l.postMessage({ id: data.id, ok: false, error: 'x' }); l.postMessage('ready'); }));
  await p.goto(U); await signIn(p); ok('works beside version 2.1', true); await b.close();
  // The extension opens what the website saved
  const x = await launch(fs.mkdtempSync('/tmp/prof-')); const e = watch(await x.ctx.newPage()); await e.goto(U); await signIn(e); await e.waitForSelector('ul kbd >> text=/two'); ok('the extension opens the same snippets', true);
  const w = await x.ctx.newPage(); await w.goto('http://127.0.0.1:9001/'); await w.click('#area'); await w.keyboard.type('/ad1', { delay: 30 }); await w.waitForTimeout(400); ok('and they expand', await w.inputValue('#area') === 'Hidden Lane 7'); await x.ctx.close();
  const real = errs.filter((x) => !/ERR_FAILED/.test(x)); console.log('page errors:', real); ok('no page errors', real.length === 0); process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
