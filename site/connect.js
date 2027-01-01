// Signs in the desktop app (desktop/src/browser.js), which opens this page with
// #port=…&state=…&key=…. The answer goes only to this computer, sealed for that app.
import { h } from '#ui';
import { ask } from './line.js';
import { field, form, input, link } from './forms.js';
import { gate, signIn } from './signin.js';

const given = new URLSearchParams(location.hash.slice(1));
const port = Number(given.get('port')); const state = given.get('state') ?? ''; const key = given.get('key') ?? '';
const fits = Number.isInteger(port) && port > 1023 && port < 65536 && /^[\w-]{43}$/.test(state) && /^[\w-]{87}$/.test(key);

const end = (title, text) => gate(h('h1', {}, title), h('p', {}, text));

async function start(note) {
  const { email, snippets } = await ask('view');
  if (!snippets) return signIn(note ?? 'Then your computer’s Snipo app is signed in too.', () => start());
  allow(email);
}
function allow(email, password) {
  const allowing = form('Allow', async () => {
    let r;
    try { r = await ask('connect', { key, state, password: password?.value }); }
    catch (x) { if (!(await ask('view')).snippets) return start(x.message); throw x; }
    if (r.password) return allow(email, input({ type: 'password', autocomplete: 'current-password' }));
    location.replace(`http://127.0.0.1:${port}/?${new URLSearchParams({ state, sealed: r.sealed })}`);
  }, password && field('Password', password, 'This browser needs it once.'));
  gate(h('h1', {}, 'Sign in to the Snipo app?'), h('p', {}, h('b', {}, email)),
    h('p', { class: 'hint' }, 'Allow this only if you just opened Snipo on this computer.'),
    allowing, link('Use another account', async () => { await ask('signOut'); start(); }));
  (password ?? allowing.querySelector('button')).focus();
}

if (location.hash === '#done') end('You’re signed in', 'Go back to Snipo. You can close this tab.');
else if (location.hash === '#failed') end('That didn’t work', 'Go back to Snipo and try again.');
else if (!fits) end('Open Snipo first', 'Choose “Sign in with your browser” in the Snipo app on your computer.');
else start();
addEventListener('hashchange', () => location.reload());
