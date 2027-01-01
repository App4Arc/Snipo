import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { build } from 'esbuild';

// Some code is shared with the extension. In the project it sits in ../src;
// an upload to Vercel carries copies in lib/.
const from = (path) => (existsSync('lib') ? `./lib/${path.split('/').pop()}` : `../src/${path}`);
rmSync('dist', { recursive: true, force: true });
mkdirSync('dist', { recursive: true });
for (const f of ['link.html', 'account.html', 'connect.html', 'style.css', 'icon.svg', 'robots.txt', 'sitemap.xml']) cpSync(f, `dist/${f}`);
cpSync('node_modules/@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-wght-normal.woff2', 'dist/next.woff2');
await build({
  entryPoints: ['link.js', 'account.js', 'connect.js'], outdir: 'dist', bundle: true, format: 'esm', minify: true,
  alias: { '#config': from('config.js'), '#ui': from('lib/ui.js'), '#engine': from('engine.js'), '#list': from('list.js'), '#vault': from('lib/vault.js'), '#render': from('lib/render.js') },
});
