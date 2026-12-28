// Draws src/icons from site/icon.svg. Run with Playwright installed: node icons.cjs
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright'); const fs = require('fs');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage(); const svg = fs.readFileSync(__dirname + '/site/icon.svg', 'utf8');
  for (const n of [16, 32, 48, 128]) for (const off of [false, true]) {
    await p.setViewportSize({ width: n, height: n });
    await p.setContent(`<style>body{margin:0}svg{display:block;width:${n}px;height:${n}px;opacity:${off ? 0.3 : 1}}</style>${svg}`);
    await p.screenshot({ path: `${__dirname}/src/icons/${off ? 'off-' : ''}${n}.png`, omitBackground: true });
  }
  await b.close();
})();
