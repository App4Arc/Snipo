// A box that runs the extension's own code on the person's snippets, so it works
// here with and without the extension.
import '#engine';
import '#list';
import { h, preview } from '#ui';
import { render } from '#render';

let getView;
const list = globalThis.SnipoList({ onPick: (code) => engine.pick(code) });
addEventListener('keydown', (e) => { if (e.isTrusted) list.key(e, () => engine.dismiss()); }, true);
for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'pointermove']) {
  addEventListener(type, (e) => { if (e.isTrusted) list.pointer(e); }, true);
}
for (const type of ['scroll', 'resize', 'blur']) addEventListener(type, () => list.close(), true);
const find = (code) => getView().snippets.find((s) => s.shortcut === code);
const engine = globalThis.SnipoEngine({
  root: window,
  skip: (el) => el.id !== 'try',
  getShortcuts: () => ({ shortcuts: getView().snippets.map((s) => s.shortcut), mode: getView().mode }),
  expand: async (code) => render(find(code).text),
  onOffer: (o) => (o ? list.show(o, o.shortcuts.slice(0, 6).map((shortcut) => ({ shortcut, label: preview(find(shortcut)) }))) : list.close()),
});

export function tryBox(view) {
  getView = view;
  return h('textarea', { id: 'try', spellcheck: false, 'aria-label': 'Try your shortcuts here' });
}
