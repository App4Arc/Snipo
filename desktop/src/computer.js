// What the desktop app adds to the shared pages.
import { h } from '#ui';
import { ask } from './line.js';

// Above the list of snippets: a new version or a missing permission
export function notice() {
  const box = h('div', { class: 'notice stack', hidden: true });
  const button = (text, onclick, main) => h('button', { class: main && 'main', onclick }, text);
  const draw = async () => {
    const d = await ask('desktop');
    const parts = d.update
      ? [h('p', {}, h('b', {}, 'A new version of Snipo is ready.'), ' Your snippets and settings stay.'), h('button', { class: 'main', disabled: d.updating, onclick: () => ask('getUpdate') }, d.updating ? 'Updating…' : 'Update now')] : [];
    parts.push(...(!d.allowed
      ? [h('p', {}, 'Snipo needs your permission to type in other apps. ', d.addByHand
        ? 'Press + in the list that opens, add Snipo from Applications, and choose Override System Protections.' : 'Turn Snipo on in the list that opens.'), button('Open settings', () => ask('permission'), true)]
      : d.denied ? [h('p', {}, 'Snipo can’t read the keyboard yet. Restart the computer once. If this stays, install Snipo again from its .deb or .rpm file.')] : []));
    box.replaceChildren(...parts); box.hidden = !parts.length;
  };
  draw();
  const again = () => { if (box.isConnected) draw(); else removeEventListener('snipo-changed', again); };
  setTimeout(() => addEventListener('snipo-changed', again));
  return box;
}
// The first page: signing in happens in the browser, where most people already are
export function browserPage({ gate, link, note, here, done }) {
  const status = h('p', { class: 'hint', role: 'status' }, 'If you’re signed in there, you only have to allow it.');
  let turn = 0;
  const go = h('button', { class: 'main', onclick: async () => {
    const mine = ++turn;
    status.className = 'hint'; status.textContent = 'Waiting for your browser…'; go.textContent = 'Open the browser again';
    try { if (await ask('browserSignIn')) done(); } catch (x) {
      if (mine === turn) { status.className = 'error'; status.textContent = x.message; go.textContent = 'Sign in with your browser'; }
    }
  } }, 'Sign in with your browser');
  gate(h('h1', {}, 'Sign in to Snipo'), note && h('p', { role: 'status' }, note), h('p', {}, 'Your browser opens. Sign in or create an account there.'),
    go, status, link('Sign in here instead', () => { turn++; ask('cancelBrowser'); here(); }));
  go.focus();
}
export function computerSection() {
  const box = h('div', { class: 'section' });
  ask('desktop').then((d) => {
    const check = (key, text, hint) => h('label', { class: 'check' },
      h('input', { type: 'checkbox', checked: d[key], onchange: (e) => ask('setDesktop', { [key]: e.target.checked }) }),
      h('span', {}, text, hint && h('small', {}, hint)));
    box.append(h('fieldset', {}, h('legend', {}, 'On this computer'),
      check('on', 'Replace shortcuts in all apps'),
      check('browsers', 'In web browsers too'),
      check('suggest', 'Show suggestions while typing', 'The list of matching shortcuts. Your shortcuts work without it too.'),
      d.store ? h('p', {}, h('button', { type: 'button', onclick: () => ask('startupSettings') }, `${d.startLabel}…`)) : check('atLogin', d.startLabel),
      d.updates && check('autoUpdate', 'Update Snipo automatically', d.quiet ? 'New versions install while you’re away from the computer.' : 'New versions download by themselves. You choose when to install.')),
    h('p', { class: 'hint' }, `Version ${d.version} (${d.build}). ${d.store ? 'The Microsoft Store updates Snipo.' : 'Snipo tells you about new versions.'}`));
  });
  return box;
}
