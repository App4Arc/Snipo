const { chromium } = require('/opt/node22/lib/node_modules/playwright'); const assert = require('assert');
require('./serve-site.cjs');
(async () => {
  const b = await chromium.launch({ channel: 'chromium' }); const errs = []; const U = 'http://127.0.0.1:9100/';
  const open = async (h, w = 1440, ht = 860, no3d) => { const p = await b.newPage({ viewport: { width: w, height: ht } }); p.on('console', (m) => m.type() === 'error' && !/WebGL/.test(m.text()) && errs.push(m.text())); p.on('pageerror', (e) => errs.push(e.message)); if (no3d) await p.addInitScript(() => { HTMLCanvasElement.prototype.getContext = () => null; }); await p.goto(U + h); return p; };
  const shot = (p, f, o) => p.screenshot({ path: '/tmp/shots/' + f + '.png', timeout: 60000, ...o });
  let p = await open(''); await p.waitForSelector('text=Download for Windows'); await p.fill('textarea, input[type=text]', ''); await p.locator('textarea, input[type=text]').first().pressSequentially('/home', { delay: 30 }); await p.keyboard.press('Enter'); await p.waitForTimeout(300); assert.match(await p.locator('textarea, input[type=text]').first().inputValue(), /Lake Road/); await shot(p, 'site'); await p.close();
  for (const [h, re] of [['#access_token=SECRET&expires_in=3600&refresh_token=R&token_type=bearer&type=signup', /^Your email is confirmed$/], ['?error=access_denied#error=access_denied&error_code=otp_expired&error_description=x', /expired/], ['#access_token=S&type=recovery', /Copy it/]]) {
    p = await open(h); await p.waitForURL('**/link'); await p.waitForTimeout(200); assert.match(await p.textContent('h1:visible'), re); assert.equal(p.url(), U + 'link'); await p.close(); }
  p = await open('account'); await p.waitForSelector('h1:text("Sign in")'); await p.close(); // no extension
  p = await open('', 375, 700); assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await shot(p, 'site-m'); await p.close();
  assert.deepEqual(errs, []); console.log('site checks passed'); process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
