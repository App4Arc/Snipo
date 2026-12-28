const { Builder, By, Key, until } = require('selenium-webdriver'); const firefox = require('selenium-webdriver/firefox');
const fs = require('fs'), { execFileSync } = require('child_process'); const [, , FF, GD] = process.argv;
const EXT = '/tmp/snipo-test-ff'; fs.rmSync(EXT, { recursive: true, force: true }); fs.cpSync(__dirname + '/../dist/firefox', EXT, { recursive: true });
fs.writeFileSync(EXT + '/config.js', `export const SUPABASE_URL='http://127.0.0.1:9000';export const SUPABASE_KEY='k';export const SITE='http://127.0.0.1:9100';`);
const man = JSON.parse(fs.readFileSync(EXT + '/manifest.json')); man.content_security_policy.extension_pages = man.content_security_policy.extension_pages.replace('https://*.supabase.co', 'http://127.0.0.1:9000'); man.content_scripts[1].matches = ['http://127.0.0.1/*']; fs.writeFileSync(EXT + '/manifest.json', JSON.stringify(man));
fs.rmSync('/tmp/snipo-ff.xpi', { force: true }); execFileSync('zip', ['-qr', '/tmp/snipo-ff.xpi', '.'], { cwd: EXT });
const U = '3b6b1c9e-1111-4222-8333-444455556666';
(async () => {
  const o = new firefox.Options().setBinary(FF).addArguments('-headless').setPreference('extensions.webextensions.uuids', JSON.stringify({ [man.browser_specific_settings.gecko.id]: U }));
  const d = await new Builder().forBrowser('firefox').setFirefoxOptions(o).setFirefoxService(new firefox.ServiceBuilder(GD)).build();
  let bad = 0; const ok = (n, v, x) => { console.log(v ? 'ok' : 'FAILED', n, v ? '' : JSON.stringify(x)); if (!v) bad++; }; const zz = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    const first = await d.getWindowHandle();
    await d.installAddon('/tmp/snipo-ff.xpi', true); await zz(1500);
    const tabs = await d.getAllWindowHandles(); ok('opens the website after install', tabs.length === 2); await d.switchTo().window(tabs[1]);
    const press = async (t) => (await d.wait(until.elementLocated(By.xpath(`//button[text()="${t}"]`)), 15000)).click();
    await press('Create account'); await d.findElement(By.css('input[type=email]')).sendKeys('f' + Date.now() + '@example.com'); for (const e of await d.findElements(By.css('input[type=password]'))) await e.sendKeys('correct horse battery'); await d.findElement(By.css('button[type=submit]')).click();
    await d.wait(until.elementLocated(By.css('.recovery')), 20000); ok('creates an account on the website', true); await d.findElement(By.css('input[type=checkbox]')).click(); await press('Continue'); 
    for (const [c, t] of [[';ty', 'Thank you for writing.\nTalk soon!'], [';home', '14 Lake Road'], ['/hi', 'Dear {cursor},\nBest, M']]) {
      await (await d.wait(until.elementLocated(By.css('[aria-label="New snippet"]')), 8000)).click(); const f = await d.findElement(By.css('#shortcut')); await f.clear(); await f.sendKeys(c); await d.findElement(By.css('main textarea')).sendKeys(t); await press('Save snippet'); await d.wait(until.elementLocated(By.xpath('//p[text()="Saved"]')), 8000); }
    ok('adds snippets on the website', (await d.findElements(By.css('ul .item'))).length === 3);
    await d.findElement(By.css('[aria-label="New snippet"]')).click(); await d.actions().sendKeys(Key.TAB, 'abc').perform(); ok('the / stays after Tab', await d.executeScript("return document.querySelector('#shortcut').value") === '/abc'); await d.findElement(By.css('.brand')).click(); await d.wait(until.alertIsPresent(), 5000); await d.switchTo().alert().accept();
    await d.findElement(By.css('[aria-label="New folder"]')).click(); await d.findElement(By.css('#work input')).sendKeys('Work'); await press('Create folder'); await d.wait(until.elementLocated(By.css('.fold')), 8000);
    const fold = await d.findElement(By.css('.fold')); await d.actions().move({ origin: await d.findElement(By.css('ul > li > .item')) }).press().move({ origin: fold, y: 4 }).pause(300).move({ origin: fold }).pause(300).perform(); const lit = await d.executeScript("return !!document.querySelector('.group.drop')");
    // Headless Firefox never sends the drop itself, so send that one event here
    await d.executeScript("arguments[0].dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true }))", fold); await d.actions().release().perform(); await zz(800); ok('a real drag starts and the folder accepts it', lit); ok('dropping moves the snippet', (await d.findElements(By.css('.group kbd'))).length === 1);
    await d.switchTo().window(first); await d.get('http://127.0.0.1:9001/'); await zz(600);
    const type = async (c, t) => { const e = await d.findElement(By.css(c)); await e.click(); await zz(150); for (const k of t) { await d.actions().sendKeys(k).perform(); } await zz(400); return e; };
    const val = (c) => d.executeScript('return document.querySelector(arguments[0]).value', c); const txt = (c) => d.executeScript("return document.querySelector(arguments[0]).innerText.replace(/\\u00a0/g,' ').replace(/\\n+/g,'\\n').trim()", c);
    await type('#text', 'x ;home!'); ok('text input', await val('#text') === 'x 14 Lake Road!', await val('#text'));
    await type('#area', ';ty'); ok('textarea', await val('#area') === 'Thank you for writing.\nTalk soon!', await val('#area'));
    const clearBox = () => d.executeScript("document.querySelector('#area').value=''"); await clearBox();
    await type('#area', 'to ;h'); await d.actions().sendKeys(Key.ENTER).perform(); await zz(400); ok('list, Enter', await val('#area') === 'to 14 Lake Road', await val('#area'));
    await clearBox(); await type('#ce', 'go ;ho'); await d.actions().sendKeys(Key.TAB).perform(); await zz(400); ok('list in an editor, Tab', (await txt('#ce')).endsWith('go 14 Lake Road'), await txt('#ce')); await d.executeScript("document.querySelector('#ce').textContent=''");
    await type('#pw', ';home'); ok('password untouched', await val('#pw') === ';home');
    await type('#email', ';home'); ok('email field', (await val('#email')).includes('14 Lake'), await val('#email'));
    for (const s of ['#ce', '#lexical', '#pm', '#quill']) { await type(s, 'A ;ty B'); const g = await txt(s); ok(s, g === 'A Thank you for writing.\nTalk soon! B', g); await d.actions().keyDown(Key.CONTROL).sendKeys('a').keyUp(Key.CONTROL).sendKeys(Key.DELETE).perform(); await type(s, '/hi'); for (const k of 'Ana') await d.actions().sendKeys(k).perform(); await zz(200); const g2 = await txt(s); ok(s + ' cursor', g2 === 'Dear Ana,\nBest, M', g2); }
  } catch (e) { console.error(e.message); bad++; }
  await d.quit(); console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0);
})();
