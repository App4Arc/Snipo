export const api = globalThis.browser ?? globalThis.chrome;

export async function ask(type, data = {}) {
  const res = await api.runtime.sendMessage({ ...data, type });
  if (!res) throw new Error('Something went wrong. Reload this page.');
  if (!res.ok) throw new Error(res.error);
  return res.value;
}

// h('button', { class: 'main', onclick }, 'Save'). Text is always inserted as text.
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
    if (k === 'class') el.className = v;
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}
// Line icons on a 24-pixel grid
const ICONS = {
  person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.500 20.500c.8-3.600 3.800-5.500 7.500-5.500s6.700 1.900 7.500 5.500',
  usage: 'M4 17l5.500-6 4 4L20 8M15.500 7.500H20V12',
  trash: 'M4.500 7h15M9.500 7V4.500h5V7M6.500 7l.8 12.500h9.400L17.500 7M10.200 10.500v5.500M13.800 10.500v5.500',
  out: 'M10 4.500H5v15h5M9.500 12H20M16 8l4 4-4 4',
  folder: 'M3.500 6h6l2 2.500h9v10h-17z',
  newfolder: 'M3.500 6h6l2 2.500h9v10h-17zM12 11v5M9.500 13.500h5',
  plus: 'M12 5v14M5 12h14',
  arrow: 'M9 6l6 6-6 6',
  edit: 'M5 19l.8-3.600L16 5.200l2.800 2.800L8.600 18.200z',
};
export function icon(name) {
  const make = (tag, props) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(props)) el.setAttribute(k, v);
    return el;
  };
  const svg = make('svg', { viewBox: '0 0 24 24', class: `icon ${name}`, 'aria-hidden': 'true' });
  svg.append(make('path', { d: ICONS[name] }));
  return svg;
}
// The round button and the menu it opens. `go` receives where to go.
export function accountMenu(email, go, signOut) {
  const row = (name, text, onclick) => h('button', { onclick: () => { menu.hidePopover(); onclick(); } }, icon(name), text);
  const menu = h('div', { id: 'account-menu', class: 'menu', popover: 'auto' },
    h('div', { class: 'who' }, h('span', { class: 'face' }, icon('person')),
      h('div', {}, h('p', {}, email), h('button', { class: 'link', onclick: () => { menu.hidePopover(); go('#settings'); } }, 'Manage your account'))),
    row('usage', 'Usage', () => go('#usage')), row('trash', 'Trash', () => go('#trash')), row('out', 'Sign out', signOut));
  return [h('button', { class: 'face', popovertarget: 'account-menu', 'aria-label': 'Your account' }, icon('person')), menu];
}
// Snippets under their folders, the rest below. `item` draws one snippet,
// `extra` adds something to a folder's line.
export function tree({ snippets, folders }, query, item, extra) {
  const closed = new Set(JSON.parse(localStorage.getItem('closed') ?? '[]'));
  const found = snippets.filter((s) => matches(s, query));
  const searching = query.trim() !== '';
  const li = (s) => h('li', {}, item(s));
  const groups = folders.map((f) => {
    const inside = found.filter((s) => s.folder === f.id);
    if (searching && !inside.length) return null;
    const list = h('ul', { hidden: !searching && closed.has(f.id) }, inside.length ? inside.map(li) : h('li', { class: 'none' }, 'Empty'));
    const toggle = h('button', {
      class: 'fold', 'aria-expanded': String(!list.hidden),
      onclick: () => {
        list.hidden = !list.hidden;
        toggle.setAttribute('aria-expanded', String(!list.hidden));
        list.hidden ? closed.add(f.id) : closed.delete(f.id);
        localStorage.setItem('closed', JSON.stringify([...closed]));
      },
    }, icon('arrow'), icon('folder'), h('span', {}, f.name));
    return h('li', { class: 'group' }, h('div', {}, toggle, extra?.(f)), list);
  });
  const loose = found.filter((s) => !s.folder).map(li);
  const nothing = !found.length && (searching || !folders.length) && h('li', { class: 'none' }, snippets.length ? 'No match.' : 'No snippets yet.');
  return [...groups, ...loose, nothing].filter(Boolean);
}
export const badge = (shortcut) => h('kbd', {}, shortcut);
export const show = (...nodes) => document.getElementById('app').replaceChildren(...nodes);
// App4Arc's four arcs, as on app4arc.com
const ARCS = [[24.5, '#e8391f'], [18.5, '#ff9db8'], [12.5, '#fff3dc'], [6.5, '#1857f5']];
export function maker() {
  const make = (tag, props, ...inside) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(props)) el.setAttribute(k, v);
    el.append(...inside);
    return el;
  };
  const mark = make('svg', { viewBox: '0 0 64 64', 'aria-hidden': 'true' }, make('rect', { width: 64, height: 64, rx: 15, fill: '#0b1440' }),
    ...ARCS.map(([r, stroke]) => make('path', { d: `M${32 - r} 53V38.5a${r} ${r} 0 0 1 ${2 * r} 0V53`, stroke, fill: 'none', 'stroke-width': 4.4 })));
  return h('div', { class: 'maker' }, mark, h('div', {}, h('p', {}, 'Developed by ', h('b', {}, 'App4Arc')),
    h('p', {}, h('a', { href: 'https://app4arc.com', target: '_blank', rel: 'noopener' }, 'app4arc.com'), h('a', { href: 'mailto:mail@app4arc.com' }, 'mail@app4arc.com'))));
}
export const preview = (s) => s.name || s.text.replace(/\s+/g, ' ').slice(0, 90);
export const matches = (s, q) => `${s.shortcut} ${s.name} ${s.text}`.toLowerCase().includes(q.trim().toLowerCase());
