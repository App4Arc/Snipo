const panel = document.getElementById('panel');
const box = (cls, text) => { const d = document.createElement('div'); d.className = cls; d.textContent = text; return d; };
window.snipoApp.onList((turn, items, chosen) => {
  panel.replaceChildren(...items.map(({ shortcut, label }, i) => {
    const row = box(i === chosen ? 'row on' : 'row', '');
    row.append(box('code', shortcut), box('label', label));
    row.addEventListener('mousedown', (e) => { e.preventDefault(); window.snipoApp.pick(i); });
    return row;
  }), box('hint', '↑ ↓ to choose, Enter to insert'));
  const r = document.body.getBoundingClientRect();
  window.snipoApp.size(turn, r.width, r.height);
});
