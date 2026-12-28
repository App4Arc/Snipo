// What the desktop app adds to the shared pages.
import { h } from '#ui';
import { ask } from './line.js';

// Above the list of snippets: a missing permission, or the one question on first use
export function notice() {
  const box = h('div', { class: 'notice stack', hidden: true });
  const button = (text, onclick, main) => h('button', { class: main && 'main', onclick }, text);
  const draw = async () => {
    const d = await ask('desktop');
    const parts = !d.allowed
      ? [h('p', {}, 'Snipo needs your permission to type in other apps. ', d.addByHand
        ? 'Press + in the list that opens, add Snipo from Applications, and choose Override System Protections.' : 'Turn Snipo on in the list that opens.'), button('Open settings', () => ask('permission'), true)]
      : !d.asked
        ? [h('p', {}, 'Do you use the Snipo extension in your browser?'), h('div', { class: 'row' },
          button('Yes', () => ask('setDesktop', { browsers: false })), button('No', () => ask('setDesktop', { browsers: true })))]
        : [];
    box.replaceChildren(...parts); box.hidden = !parts.length;
  };
  draw();
  const again = () => { if (box.isConnected) draw(); else removeEventListener('snipo-changed', again); };
  setTimeout(() => addEventListener('snipo-changed', again));
  return box;
}
export function computerSection() {
  const box = h('div', { class: 'section' });
  ask('desktop').then((d) => {
    const check = (key, text, hint) => h('label', { class: 'check' },
      h('input', { type: 'checkbox', checked: d[key], onchange: (e) => ask('setDesktop', { [key]: e.target.checked }) }),
      h('span', {}, text, hint && h('small', {}, hint)));
    box.append(h('fieldset', {}, h('legend', {}, 'On this computer'),
      check('on', 'Replace shortcuts in all apps'),
      check('browsers', 'In web browsers too', 'Turn this off if you use the Snipo extension.'),
      check('atLogin', d.mac ? 'Open at login' : 'Start with Windows')),
    h('p', { class: 'hint' }, `Version ${d.version}`));
  });
  return box;
}
