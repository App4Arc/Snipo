import { accountMenu, api, ask, badge, h, maker, preview, show, tree } from './lib/ui.js';
import { render } from './lib/render.js';
import { SITE } from './config.js';

const openTab = (url) => { api.tabs.create({ url }); window.close(); };
const account = (hash = '') => openTab(`${SITE}/account${hash}`);

const [view, [tab]] = await Promise.all([ask('view'), api.tabs.query({ active: true, currentWindow: true })]);
let host = '';
try { const u = new URL(tab.url); if (/^https?:$/.test(u.protocol)) host = u.hostname; } catch { /* no page here */ }

// The toolbar icon's title says why Snipo can't work here, if it can't
const title = tab ? await api.action.getTitle({ tabId: tab.id }) : '';
const paused = host && view.paused.includes(host);
const note = view.snippets && !paused && title && title !== 'Snipo' && h('p', { class: 'note' }, `${title}. Click a snippet to copy it.`.replace('..', '.'));

if (!view.snippets) {
  show(h('header', {}, h('b', {}, 'Snipo')),
    h('p', {}, 'Type a short code on any page and Snipo writes the full text.'),
    h('button', { class: 'main', onclick: () => account() }, 'Sign in or create account'),
    h('footer', {}, maker()));
} else {
  const list = h('ul');
  const search = h('input', { type: 'search', placeholder: 'Search', 'aria-label': 'Search snippets', oninput: draw });
  function draw() {
    list.replaceChildren(...tree(view, search.value, (s) => {
      const label = h('span', { role: 'status' }, preview(s));
      return h('button', {
        class: 'item', title: 'Copy',
        onclick: async () => {
          await navigator.clipboard.writeText(render(s.text).text);
          label.textContent = 'Copied';
          setTimeout(() => { label.textContent = preview(s); }, 1500);
        },
      }, label, badge(s.shortcut));
    }));
  }
  show(h('header', {}, h('b', {}, 'Snipo'),
    h('button', { class: 'push', onclick: () => account('#new') }, 'New'), h('button', { onclick: () => account() }, 'Edit'),
    accountMenu(view.email, account, async () => { await ask('signOut'); location.reload(); })),
  note, search, list,
  h('footer', {}, host && h('label', { class: 'check' },
    h('input', { type: 'checkbox', checked: !paused, onchange: (e) => ask('setPaused', { host, paused: !e.target.checked }) }), `On for ${host}`), maker()));
  draw();
  search.focus();
  ask('sync').catch(() => {});
}
