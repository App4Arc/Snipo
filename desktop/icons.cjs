// Draws assets/ from ../site/icon.svg. Run with Playwright installed: PLAYWRIGHT=<path> node icons.cjs
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright'); const fs = require('fs');
const S = (fill) => `<path d="M19.500 7h4L12.500 25h-4z" fill="${fill}"/>`;
const svg = (body, n, box = '0 0 32 32') => `<style>body{margin:0}svg{display:block}</style><svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" width="${n}" height="${n}">${body}</svg>`;
const tile = `<rect x="1" y="1" width="30" height="30" rx="7" fill="#111" stroke="#fff" stroke-width="1.5"/>${S('#fff')}`;
// Apple's icons leave a margin around the tile
const mac = `<rect x="0" y="0" width="32" height="32" rx="7.2" fill="#111"/>${S('#fff')}`;
// Only the outline shows in a Mac's menu bar, in black or white as it needs
const line = `<rect x="4.200" y="4.200" width="23.600" height="23.600" rx="6" fill="none" stroke="#000" stroke-width="2.400"/><path d="M18.300 9.800h3.400L13.700 22.200h-3.400z"/>`;
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  const draw = async (file, html, n) => { await p.setViewportSize({ width: n, height: n }); await p.setContent(html); await p.screenshot({ path: `${__dirname}/assets/${file}`, omitBackground: true }); };
  fs.mkdirSync(`${__dirname}/assets`, { recursive: true });
  await draw('icon.png', svg(tile, 512), 512);
  await draw('icon-mac.png', svg(mac, 1024, '-3.900 -3.900 39.800 39.800'), 1024);
  await draw('icon-mac-128.png', svg(mac, 128, '-3.900 -3.900 39.800 39.800'), 128);
  await draw('icon-mac-256.png', svg(mac, 256, '-3.900 -3.900 39.800 39.800'), 256);
  await draw('icon-mac-512.png', svg(mac, 512, '-3.900 -3.900 39.800 39.800'), 512);
  await draw('tray.png', svg(tile, 16), 16); await draw('tray@2x.png', svg(tile, 32), 32);
  await draw('trayTemplate.png', svg(line, 18), 18); await draw('trayTemplate@2x.png', svg(line, 36), 36);
  await b.close();
})();
