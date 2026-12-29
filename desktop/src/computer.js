// What the desktop app adds to the shared pages.
import { h } from '#ui';
import { ask } from './line.js';

// Above the list of snippets: a new version, a missing permission, or, once, that browsers are included
export function notice() {
  const box = h('div', { class: 'notice stack', hidden: true });
  const button = (text, onclick, main) => h('button', { class: main && 'main', onclick }, text);
  const draw = async () => {
    const d = await ask('desktop');
    const parts = d.update
      ? [h('p', {}, h('b', {}, `Snipo ${d.update} is ready. `), `You have ${d.version}.`), button('Download update', () => ask('getUpdate'), true)] : [];
    parts.push(...(!d.allowed
      ? [h('p', {}, 'Snipo needs your permission to type in other apps. ', d.addByHand
        ? 'Press + in the list that opens, add Snipo from Applications, and choose Override System Protections.' : 'Turn Snipo on in the list that opens.'), button('Open settings', () => ask('permission'), true)]
      : !d.asked
        ? [h('p', {}, h('b', {}, 'Snipo works in your browsers too. '), 'If the Snipo extension is in one, remove it there, or both will answer your shortcuts.'), h('div', { class: 'row' },
          button('OK', () => ask('setDesktop', { browsers: true }), true), button('Not in browsers', () => ask('setDesktop', { browsers: false })))]
        : []));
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
