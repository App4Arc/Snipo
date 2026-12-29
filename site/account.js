// The account page: snippets, folders, usage, trash and settings once signed in.
import { accountMenu, badge, h, icon, maker, preview, show, tree } from '#ui';
import { ask, extension } from './line.js';
import { download, field, form, input, message, newPassword } from './forms.js';
import { signIn } from './signin.js';
import { tryBox } from './try.js';
import { render } from '#render';

let view;
let draft = null;      // the snippet being edited
let dirty = false;
let listEl, searchEl, moveErr, copiedEl;

/* ---------- Snippets ---------- */

const leave = () => !dirty || confirm('Leave without saving your changes?');
const go = (hash) => { if (leave()) { dirty = false; if (location.hash !== hash) history.pushState(null, '', hash); route(); } };

function home() {
  listEl = h('ul', { ondragover: dragOver, ondragleave: () => mark(null), ondrop: drop });
  moveErr = message();
  copiedEl = h('p', { class: 'copied', role: 'status', hidden: true });
  searchEl = h('input', { type: 'search', placeholder: 'Search', 'aria-label': 'Search snippets', oninput: drawList });
  show(
    h('header', {}, h('a', { class: 'brand', href: '/account', onclick: (e) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); go('#'); } }, h('img', { src: '/icon.svg', alt: '' }), 'Snipo'),
      accountMenu(view.email, go, async () => { if (!leave()) return; await ask('signOut'); start(); })),
    h('div', { class: 'home' },
      h('nav', { 'aria-label': 'Snippets' },
        h('div', { class: 'find' }, searchEl,
          h('button', { class: 'main add', 'aria-label': 'New snippet', title: 'New snippet', onclick: () => go('#new') }, icon('plus')),
          h('button', { class: 'main add', 'aria-label': 'New folder', title: 'New folder', onclick: () => go('#folder') }, icon('newfolder'))),
        copiedEl,
        moveErr, listEl,
        extension !== 'on' && h('p', { class: 'hint' }, extension === 'old'
          ? 'The Snipo extension in this browser is an older version. Update it so that one sign-in works for both.'
          : 'To type these shortcuts on other websites, add the Snipo extension to this browser.'),
        maker()),
      h('main', { id: 'work' })));
  route();
}
function drawList() {
  listEl.replaceChildren(...tree(view, searchEl.value,
    // A link, because Firefox doesn't let buttons be dragged
    (s) => [h('a', {
      class: 'item', href: '#' + s.id, 'aria-current': String(s.id === draft?.id), ondragstart: (e) => dragStart(e, s), ondragend: dragEnd,
      onclick: (e) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); go('#' + s.id); },
    }, h('span', {}, preview(s)), badge(s.shortcut)),
    h('button', { class: 'plain copy', 'aria-label': `Copy ${s.shortcut}`, title: 'Copy', onclick: () => copy(s) }, icon('copy'))],
    (f) => h('button', { class: 'plain', 'data-folder': f.id, 'aria-label': `Edit folder ${f.name}`, title: 'Edit folder', onclick: () => go('#folder/' + f.id) }, icon('edit'))));
}

// Copying puts what the shortcut types on the clipboard. Pasting that back on this
// page, outside a text box, adds a second snippet with the same text.
let copied = null;
async function copy(s) {
  const { text } = render(s.text);
  moveErr.textContent = '';
  try { await navigator.clipboard.writeText(text); }
  catch { moveErr.textContent = 'This browser didn’t allow copying.'; return; }
  copied = { ...s, plain: text };
  copiedEl.replaceChildren(badge(s.shortcut), ' copied. Paste it anywhere, or ',
    h('button', { class: 'link', onclick: duplicate }, 'add a copy here'), '.');
  copiedEl.hidden = false;
}
// A free shortcut for the copy. The number goes in front, as in /2home: with
// /home2, /home would fire first.
function another(shortcut) {
  const [, mark, word] = shortcut.match(/^([^\p{L}\p{N}]*)(.*)$/su);
  for (let n = 2; ; n++) {
    const next = `${mark}${n}${word}`.slice(0, 32);
    if (!clash(next) && !view.snippets.some((s) => s.shortcut === next)) return next;
  }
}
let adding = false;
async function duplicate() {
  if (adding || !leave()) return;
  adding = true;
  moveErr.textContent = '';
  // Into the folder that is open on the right, or else next to the first one
  const page = location.hash.startsWith('#folder/') ? location.hash.slice(8) : draft?.folder ?? copied.folder;
  const { name, text, shortcut } = copied;
  try {
    const { id } = await ask('save', { shortcut: another(shortcut), name: name && `${name.slice(0, 93)} (copy)`, text, folder: page });
    view = await ask('view');
    copiedEl.hidden = true;
    dirty = false;
    go('#' + id);
    document.getElementById('shortcut')?.select();
  } catch (x) { moveErr.textContent = x.message; }
  adding = false;
}
const typing = (el) => el.closest?.('input, textarea, select');
addEventListener('copy', (e) => {
  if (!draft?.id || typing(e.target) || String(getSelection())) return;
  e.preventDefault();
  copy(draft);
});
addEventListener('paste', (e) => {
  if (!copied || typing(e.target) || !document.getElementById('work')) return;
  if (e.clipboardData.getData('text/plain').replace(/\r\n/g, '\n') !== copied.plain) return;
  e.preventDefault();
  duplicate();
});

// Dragging a snippet onto a folder, or out of one
let dragged = null;
const outside = h('li', { class: 'outside' }, 'Move out of the folder');
const mark = (el) => { for (const x of listEl.querySelectorAll('.drop')) if (x !== el) x.classList.remove('drop'); el?.classList.add('drop'); };
function dragStart(e, s) {
  dragged = s;
  e.dataTransfer.clearData(); // no web address, should it land in a text box
  e.dataTransfer.setData('application/x-snipo', s.id);
  e.dataTransfer.effectAllowed = 'move';
  // Changing the list right away would end the drag
  if (s.folder) setTimeout(() => { if (dragged) listEl.append(outside); });
}
function dragEnd() { dragged = null; mark(null); outside.remove(); }
// Where a drop here would put the snippet: a folder's id, '' for none, null if it is there already
function place(e) {
  const group = e.target.closest('.group');
  const id = group?.querySelector('[data-folder]').dataset.folder ?? '';
  return !dragged || id === dragged.folder ? null : { id, el: group ?? outside };
}
function dragOver(e) {
  const to = place(e);
  mark(to?.el);
  if (to) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }
}
async function drop(e) {
  const to = place(e);
  if (!to) return;
  e.preventDefault();
  const { id, shortcut, name, text, folder: from } = dragged;
  dragEnd();
  const put = (folder) => {
    const s = view.snippets.find((x) => x.id === id);
    if (s) s.folder = folder;
    if (draft?.id === id) { draft.folder = folder; document.querySelector('#work select').value = folder; }
    drawList();
  };
  // Open the folder, so that the snippet can be seen in it
  localStorage.setItem('closed', JSON.stringify(JSON.parse(localStorage.getItem('closed') ?? '[]').filter((x) => x !== to.id)));
  moveErr.textContent = '';
  put(to.id);
  try { await ask('save', { id, shortcut, name, text, folder: to.id }); view = await ask('view'); drawList(); }
  catch (x) { put(from); moveErr.textContent = x.message; }
}
function route(note) {
  if (!document.getElementById('work')) return;
  const [id, more] = location.hash.slice(1).split('/');
  draft = null;
  if (id === 'settings') settingsPage();
  else if (id === 'usage') usagePage();
  else if (id === 'trash') trashPage();
  else if (id === 'folder') folderPage(view.folders.find((f) => f.id === more) ?? { name: '' });
  else {
    const s = view.snippets.find((x) => x.id === id) ;
    if (!s && id !== 'new' && view.snippets.length) homePage(note);
    else editor(s ?? { shortcut: '/', name: '', text: '', folder: view.folders.some((f) => f.id === more) ? more : '' }, note);
  }
  drawList();
}
const work = (...nodes) => { const w = document.getElementById('work'); w.replaceChildren(...nodes.filter(Boolean)); w.scrollTop = 0; };

// What the logo opens
function homePage(note) {
  dirty = false;
  const some = view.snippets.slice(0, 3).flatMap((s, i) => [i > 0 && ' or ', badge(s.shortcut)]);
  work(h('div', { class: 'stack' }, note, h('h1', {}, 'Try your shortcuts'),
    h('p', {}, 'Type ', some, ' in the box.'),
    tryBox(() => view)));
}

function clash(shortcut, id) {
  if (view.mode === 'space' || shortcut.length < 2) return '';
  for (const s of view.snippets) {
    if (s.id === id || s.shortcut.length < 2) continue;
    if (shortcut.slice(0, -1).includes(s.shortcut)) return `${s.shortcut} will fire before you finish typing this. Pick a different start.`;
    if (s.shortcut.slice(0, -1).includes(shortcut)) return `This will fire before you finish typing ${s.shortcut}. Pick a different start.`;
  }
  return '';
}

function editor(s, note) {
  draft = { ...s };
  dirty = false;
  const warn = h('p', { class: 'hint', role: 'status' });
  const change = (k) => (e) => { draft[k] = e.target.value; dirty = true; status.textContent = ''; warn.textContent = clash(draft.shortcut.trim(), s.id); };
  const sc = h('input', { id: 'shortcut', value: s.shortcut, maxLength: 32, spellcheck: false, autocomplete: 'off', oninput: change('shortcut'),
    // Tab selects the /, and typing a letter would then replace it
    onkeydown: (e) => { if (sc.value === '/' && /^[\p{L}\p{N}]$/u.test(e.key) && !e.ctrlKey && !e.metaKey) sc.setSelectionRange(1, 1); } });
  const name = h('input', { value: s.name, maxLength: 100, oninput: change('name') });
  const folder = h('select', { onchange: change('folder') }, h('option', { value: '' }, 'None'),
    view.folders.map((f) => h('option', { value: f.id, selected: f.id === s.folder }, f.name)));
  const text = h('textarea', { value: s.text, maxLength: 20000, oninput: change('text') });
  const put = (code, label) => h('button', {
    type: 'button',
    onclick: () => { text.focus(); text.setRangeText(code, text.selectionStart, text.selectionEnd, 'end'); text.dispatchEvent(new Event('input')); },
  }, label);
  const err = message();
  const status = h('p', { class: 'done', role: 'status' });
  const save = h('button', {
    class: 'main', type: 'button',
    onclick: async () => {
      err.textContent = ''; save.disabled = true;
      try {
        const { id } = await ask('save', { ...draft, id: s.id });
        view = await ask('view');
        dirty = false;
        history.replaceState(null, '', '#' + id);
        if (s.id !== id) { s = view.snippets.find((x) => x.id === id); draft = { ...s }; del.hidden = dup.hidden = false; title.textContent = 'Edit snippet'; }
        drawList();
        status.textContent = 'Saved';
      } catch (x) { err.textContent = x.message; view = await ask('view').catch(() => view); drawList(); }
      save.disabled = false;
    },
  }, 'Save snippet');
  const dup = h('button', { type: 'button', hidden: !s.id, onclick: () => copy({ ...draft }) }, 'Copy');
  const del = h('button', {
    class: 'push', type: 'button', hidden: !s.id,
    onclick: async () => {
      try {
        const { id, shortcut } = s;
        await ask('trash', { id });
        view = await ask('view'); dirty = false; history.replaceState(null, '', '#');
        route(h('p', { class: 'note', role: 'status' }, `${shortcut} is in the trash. `,
          h('button', { class: 'link', onclick: async (e) => {
            try { await ask('restore', { id }); view = await ask('view'); go('#' + id); } catch (x) { e.target.parentNode.textContent = x.message; }
          } }, 'Undo')));
      }
      catch (x) { err.textContent = x.message; }
    },
  }, 'Delete');
  const title = h('h1', {}, s.id ? 'Edit snippet' : view.snippets.length ? 'New snippet' : 'Add your first snippet');
  work(h('div', { class: 'stack' }, note, title,
    view.damaged > 0 && h('p', { class: 'error' }, `${view.damaged} of your snippets could not be opened. They were changed or damaged on the server.`),
    h('div', { class: 'three' },
      field('Name (optional)', name),
      field('Shortcut', sc),
      field('Folder', folder)),
    warn,
    h('div', {}, field('Text', text),
      h('div', { class: 'row inserts' }, put('{date}', 'Today’s date'), put('{time}', 'Current time'), put('{cursor}', 'Cursor position'))),
    err,
    h('div', { class: 'row' }, save, dup, status, del)));
  if (!s.id) name.focus();
}

/* ---------- Folders, usage, trash ---------- */

function folderPage(f) {
  dirty = false;
  const name = input({ value: f.name, maxLength: 60, oninput: () => { dirty = true; } });
  const err = message();
  const inside = view.snippets.filter((s) => s.folder === f.id).length;
  work(h('div', { class: 'stack' }, h('h1', {}, f.id ? 'Edit folder' : 'New folder'),
    form(f.id ? 'Save folder' : 'Create folder', async () => {
      const { id } = await ask('saveFolder', { id: f.id, name: name.value });
      view = await ask('view'); dirty = false;
      history.replaceState(null, '', '#folder/' + id); route();
    }, field('Name', name)),
    f.id && h('p', {}, inside === 0 ? 'This folder is empty.' : inside === 1 ? 'It has 1 snippet.' : `It has ${inside} snippets.`),
    f.id && h('div', { class: 'row' }, h('button', { onclick: () => go('#new/' + f.id) }, 'New snippet in this folder'),
      h('button', { class: 'push', onclick: async () => {
        if (inside && !confirm(`Delete the folder ${f.name}? Its snippets stay, outside any folder.`)) return;
        try { await ask('removeFolder', { id: f.id }); view = await ask('view'); dirty = false; history.replaceState(null, '', '#'); route(); }
        catch (x) { err.textContent = x.message; }
      } }, 'Delete folder')), err));
  if (!f.id) name.focus();
}

async function usagePage() {
  const u = await ask('usage');
  if (location.hash !== '#usage') return;
  const top = [...view.snippets].map((s) => [s, u.by[s.id] ?? 0]).filter(([, n]) => n).sort((a, b) => b[1] - a[1]).slice(0, 20);
  const n = (x, one, many) => `${x.toLocaleString()} ${x === 1 ? one : many}`;
  work(h('div', { class: 'stack' }, h('h1', {}, 'Usage'),
    u.count
      ? h('p', {}, `You used your shortcuts ${n(u.count, 'time', 'times')} and saved typing ${n(u.characters, 'character', 'characters')}.`)
      : h('p', {}, extension === 'on' ? 'Nothing yet. Type one of your shortcuts on any page and it is counted here.' : 'The Snipo extension counts how often you use each shortcut. Add it to this browser to see that here.'),
    top.length > 0 && h('h2', {}, 'Most used'),
    top.length > 0 && h('ul', { class: 'rows' }, top.map(([s, c]) => h('li', {}, h('span', {}, preview(s)), badge(s.shortcut), h('b', {}, c.toLocaleString())))),
    extension === 'on' && h('p', { class: 'hint' }, `Counted on this computer only${u.since ? `, since ${new Date(u.since).toLocaleDateString(undefined, { dateStyle: 'long' })}` : ''}. The numbers are never sent anywhere.`)));
}

function trashPage() {
  const err = message();
  const act = (type, data) => async () => {
    err.textContent = '';
    try { await ask(type, data); view = await ask('view'); route(); } catch (x) { err.textContent = x.message; }
  };
  work(h('div', { class: 'stack' }, h('div', { class: 'row' }, h('h1', {}, 'Trash'),
    view.trash.length > 0 && h('button', { class: 'push', onclick: () => confirm(`Delete everything in the trash for good? This can’t be undone.`) && act('emptyTrash')() }, 'Empty trash')),
  err,
  view.trash.length
    ? h('ul', { class: 'rows' }, view.trash.map((s) => h('li', {}, h('span', {}, preview(s)), badge(s.shortcut),
      h('button', { onclick: act('restore', { id: s.id }) }, 'Restore'),
      h('button', { onclick: () => confirm(`Delete ${s.shortcut} for good? This can’t be undone.`) && act('remove', { id: s.id })() }, 'Delete for good'))))
    : h('p', {}, 'The trash is empty. Snippets you delete wait here until you delete them for good.')));
}

/* ---------- Your account ---------- */

function settingsPage() {
  const radio = (value, text, hint) => h('label', { class: 'check' },
    h('input', { type: 'radio', name: 'mode', checked: view.mode === value, onchange: async () => { await ask('saveMode', { mode: value }); view.mode = value; } }),
    h('span', {}, text, hint && h('small', {}, hint)));
  const cur = () => input({ type: 'password', autocomplete: 'current-password' });
  const a = cur(); const b = newPassword(); const c = cur(); const d = cur();
  const changed = h('p', { role: 'status', class: 'done' }); const imported = h('p', { role: 'status', class: 'done' });
  const keyBox = h('div');
  const file = h('input', {
    type: 'file', accept: '.json,application/json', hidden: true,
    onchange: async () => {
      try {
        const data = JSON.parse(await file.files[0].text());
        const r = await ask('importAll', { items: data.snippets ?? data });
        view = await ask('view'); drawList();
        imported.textContent = `Added ${r.added}.${r.skipped ? ` Skipped ${r.skipped} that you already have or that were incomplete.` : ''}`;
      } catch (x) { imported.textContent = x instanceof SyntaxError ? 'That file isn’t a snippets export.' : x.message; }
      file.value = '';
    },
  });
  work(h('h1', {}, 'Your account'), h('p', { class: 'hint' }, view.email),
    extension === 'on' && h('div', { class: 'section' }, h('fieldset', {}, h('legend', {}, 'When to replace a shortcut'),
      radio('instant', 'As soon as it’s typed', ''),
      radio('space', 'After pressing Space', 'Lets you use plain words as shortcuts.'))),
    view.paused.length > 0 && h('div', { class: 'section stack' }, h('h2', {}, 'Turned off on these sites'),
      ...view.paused.map((host) => h('div', { class: 'row' }, host,
        h('button', { class: 'push', onclick: async () => { await ask('setPaused', { host, paused: false }); view = await ask('view'); settingsPage(); } }, 'Turn on')))),
    h('div', { class: 'section stack' }, h('h2', {}, 'Back up'),
      h('p', { class: 'hint' }, 'The exported file is not encrypted. Anyone who opens it can read your snippets.'),
      h('div', { class: 'row' },
        h('button', { onclick: () => download('snipo-snippets.json', JSON.stringify({ snippets: view.snippets.map(({ shortcut, name, text, folder }) => ({ shortcut, name, text, folder: view.folders.find((f) => f.id === folder)?.name })) }, null, 2)) }, 'Export snippets'),
        h('button', { onclick: () => file.click() }, 'Import snippets'), file), imported),
    h('div', { class: 'section stack' }, h('h2', {}, 'Change password'),
      form('Change password', async () => {
        changed.textContent = '';
        await ask('changePassword', { current: a.value, password: b.value });
        a.value = b.value = ''; changed.textContent = 'Password changed. Your other devices were signed out.';
      }, field('Current password', a), field('New password', b, 'At least 12 characters.')), changed),
    h('div', { class: 'section stack' }, h('h2', {}, 'New recovery key'),
      h('p', { class: 'hint' }, 'The old key stops working.'),
      form('Make a new key', async () => {
        const { recoveryKey } = await ask('renewRecovery', { current: c.value });
        c.value = '';
        keyBox.replaceChildren(h('p', { class: 'recovery mono' }, recoveryKey), h('p', { class: 'hint' }, 'Save it now. It won’t be shown again.'));
      }, field('Current password', c)), keyBox),
    h('div', { class: 'section stack' }, h('h2', {}, 'Delete account'),
      h('p', { class: 'hint' }, 'Erases your account and every snippet from the server. This can’t be undone.'),
      form('Delete my account', async () => {
        if (!confirm('Delete your account and all snippets for good?')) return;
        await ask('deleteAccount', { current: d.value }); start();
      }, field('Current password', d))));
}

/* ---------- Start ---------- */

async function start(note) {
  dirty = false;
  copied = null;
  view = await ask('view');
  if (!view.snippets) return signIn(note, () => start());
  home();
  try { await ask('sync'); } catch { if (!(await ask('view')).snippets) start('You were signed out. Sign in again.'); }
}
addEventListener('popstate', () => route());
addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });
// Something changed in the extension: another tab, another device, or a sign-out
addEventListener('snipo-changed', async () => {
  if (!document.getElementById('work')) return;
  view = await ask('view');
  if (!view.snippets) return start();
  const open = draft?.id && view.snippets.find((s) => s.id === draft.id);
  // Show a newer version from another device unless there is unsaved typing.
  if (draft && !dirty && ((open && open.text + open.name + open.shortcut + open.folder !== draft.text + draft.name + draft.shortcut + draft.folder) || (draft.id && !open) || (!draft.id && !location.hash.startsWith('#new') && view.snippets.length))) route();
  else if (location.hash === '#trash') route();
  else drawList();
});
start(location.hash === '#out' ? 'You were signed out. Sign in again.' : '');
