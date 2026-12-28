// npm run build: builds dist/chrome, dist/firefox, dist/safari and zips
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { SITE } from './src/config.js';

const base = {
  manifest_version: 3,
  name: 'Snipo: text shortcuts',
  short_name: 'Snipo',
  version: '3.1.1',
  description: 'Type a short code on any page and it becomes your full text. Snippets are encrypted before they leave your computer.',
  icons: { 16: 'icons/16.png', 32: 'icons/32.png', 48: 'icons/48.png', 128: 'icons/128.png' },
  action: { default_popup: 'popup.html', default_title: 'Snipo doesn’t work on this page. If it should, reload the page.', default_icon: { 16: 'icons/off-16.png', 32: 'icons/off-32.png' } },
  options_ui: { page: 'app.html', open_in_tab: true },
  permissions: ['storage', 'alarms', 'activeTab', 'scripting'],
  host_permissions: ['http://*/*', 'https://*/*'],
  content_scripts: [{
    matches: ['http://*/*', 'https://*/*'], js: ['engine.js', 'list.js', 'content.js'],
    run_at: 'document_start', all_frames: true, match_about_blank: true,
  }, {
    matches: [`${SITE}/*`], js: ['bridge.js'], run_at: 'document_start',
  }],
  content_security_policy: {
    extension_pages: "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src https://*.supabase.co; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  },
};
const targets = {
  // Chrome, Edge, Brave, Opera, Vivaldi, Arc
  chrome: { ...base, minimum_chrome_version: '114', background: { service_worker: 'background.js', type: 'module' } },
  firefox: {
    ...base, background: { scripts: ['background.js'], type: 'module' },
    browser_specific_settings: {
      gecko: {
        id: 'snipo@app4arc.mahmudulmashrafe.com', strict_min_version: '140.0',
        data_collection_permissions: { required: ['authenticationInfo', 'personallyIdentifyingInfo', 'personalCommunications'] },
      },
      gecko_android: { strict_min_version: '142.0' },
    },
  },
  safari: { ...base, background: { scripts: ['background.js'], type: 'module', persistent: false } },
};
rmSync('dist', { recursive: true, force: true });
for (const [name, manifest] of Object.entries(targets)) {
  const dir = `dist/${name}`;
  mkdirSync(dir, { recursive: true });
  cpSync('src', dir, { recursive: true });
  writeFileSync(`${dir}/manifest.json`, JSON.stringify(manifest, null, 2));
  execFileSync('zip', ['-qrX', `../snipo-${name}-${manifest.version}.zip`, '.'], { cwd: dir });
}
if (!existsSync('src/icons/128.png')) console.warn('icons are missing');
