// npm run build: puts the app's code in out/. The pages are the website's
// (../site), with the few differences below; if one no longer fits, this stops.
import { cpSync, mkdirSync, readFileSync, rmSync, appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'esbuild';

const EDITS = {
  'account.js': [
    ["import { tryBox } from './try.js';", "import { tryBox } from './try.js';\nimport { computerSection, notice } from '#computer';"],
    ['        moveErr, listEl,', '        notice(), moveErr, listEl,'],
    ["    view.paused.length > 0 && h('div'", "    computerSection(),\n    view.paused.length > 0 && h('div'"],
    ['Turned off on these sites', 'Turned off in these apps'],
    ["h('div', { class: 'row' }, host,", "h('div', { class: 'row' }, view.pausedNames[host] ?? host,"],
    ["addEventListener('popstate', () => route());", "addEventListener('popstate', () => route());\naddEventListener('snipo-closed', () => { if (!dirty && document.getElementById('work')) go('#'); });"],
    ['Type one of your shortcuts on any page', 'Type one of your shortcuts in any app'],
  ],
  'signin.js': [
    ["import { ask } from './line.js';", "import { ask } from './line.js';\nimport { browserPage } from '#computer';"],
    ["{ done = then; signInPage('', note); }", "{ done = then; browserPage({ gate, link, note, done, here: () => signInPage('') }); }"],
    ["link('Forgot password', () => forgotPage(e.value))));\n  (email", "link('Forgot password', () => forgotPage(e.value)), link('Use your browser', () => signIn('', done))));\n  (email"],
    ["const box = h('input', { type: 'checkbox' });", "const box = h('input', { type: 'checkbox', checked: true });"],
    ['erase: erase.checked, password: p.value })', 'erase: erase.checked, password: p.value, remember: true })'],
  ],
};
const site = resolve('../site'); const shared = resolve('../src');
const test = process.env.SNIPO_TEST_SERVER; // the local servers of ../tests/server.sh
const pages = {
  name: 'pages',
  setup(b) {
    b.onResolve({ filter: /^\.\/line\.js$/ }, () => ({ path: resolve('src/line.js') }));
    b.onResolve({ filter: /^\.\/store\.js$/ }, (a) => (a.importer.startsWith(shared) ? { path: resolve('src/store.js') } : undefined));
    b.onLoad({ filter: /site[\\/](account|signin)\.js$/ }, ({ path }) => {
      let code = readFileSync(path, 'utf8');
      for (const [from, to] of EDITS[path.split(/[\\/]/).pop()]) {
        if (code.split(from).length !== 2) throw new Error(`${path} changed: "${from}" isn't there exactly once. Update EDITS in build.mjs.`);
        code = code.replace(from, () => to);
      }
      return { contents: code, resolveDir: site };
    });
    if (test) b.onLoad({ filter: /src[\\/]config\.js$/ }, () => ({ contents: `export const SUPABASE_URL = ${JSON.stringify(test)}; export const SUPABASE_KEY = 'k'; export const SITE = 'http://127.0.0.1:9100';` }));
  },
};
rmSync('out', { recursive: true, force: true });
mkdirSync('out/pages', { recursive: true });
const common = { bundle: true, format: 'esm', minify: false, plugins: [pages], legalComments: 'none' };
await build({ ...common, entryPoints: ['src/main.js'], outfile: 'out/main.js', platform: 'node', external: ['electron'] });
await build({
  ...common, entryPoints: { account: `${site}/account.js`, list: 'src/list-page.js' }, outdir: 'out/pages',
  alias: { '#ui': `${shared}/lib/ui.js`, '#engine': `${shared}/engine.js`, '#list': `${shared}/list.js`, '#render': `${shared}/lib/render.js`, '#computer': resolve('src/computer.js') },
});
cpSync('src/preload.cjs', 'out/preload.cjs');
for (const f of ['account.html', 'style.css', 'icon.svg']) cpSync(`${site}/${f}`, `out/pages/${f}`);
appendFileSync('out/pages/style.css', readFileSync('src/desktop.css'));
for (const f of ['list.html', 'list.css']) cpSync(`src/${f}`, `out/pages/${f}`);
for (const f of ['icon.png', 'tray.png', 'tray@2x.png', 'trayTemplate.png', 'trayTemplate@2x.png']) cpSync(`assets/${f}`, `out/pages/${f}`);
cpSync(`${shared}/fonts/next.woff2`, 'out/pages/next.woff2');
cpSync(`${shared}/fonts/LICENSE.txt`, 'out/pages/next-LICENSE.txt');

// One build number for the update check, Windows and Linux
const { buildNumber, version } = JSON.parse(readFileSync('package.json')); const builder = readFileSync('electron-builder.yml', 'utf8');
if (!builder.includes(`buildVersion: "${buildNumber}"`) || builder.split(`--iteration=${buildNumber}"`).length !== 3 || !readFileSync(`releases/${version}.md`, 'utf8').includes(`Build ${buildNumber}\n`)) throw new Error('buildNumber differs between package.json, electron-builder.yml and the release text.');
