// The list of matching shortcuts that opens under the caret. It lives in a
// closed shadow root, so the page can't read what is in it. Styles are set one
// by one because some sites' security rules block style sheets.
globalThis.SnipoList = ({ onPick }) => {
  let host = null; let root = null; let rows = []; let at = -1;
  const css = (el, s) => { for (const [k, v] of Object.entries(s)) el.style.setProperty(k, v, 'important'); return el; };
  const box = (s, text) => { const d = css(document.createElement('div'), { 'box-sizing': 'border-box', ...s }); if (text) d.textContent = text; return d; };

  // Where the caret is on screen
  const caretRect = (el, b) => {
    if (b.node) {
      const r = document.createRange();
      r.setStart(b.node, Math.max(0, b.caret - 1)); r.setEnd(b.node, b.caret);
      const q = r.getClientRects(); const last = q[q.length - 1];
      if (last) return { x: last.right, top: last.top, bottom: last.bottom };
    } else {
      // Fields don't tell, so measure the same text in a hidden copy
      const cs = getComputedStyle(el); const f = el.getBoundingClientRect(); const one = el.tagName === 'INPUT';
      const m = box({ position: 'fixed', visibility: 'hidden', left: '0', top: '0', overflow: 'hidden', 'white-space': one ? 'pre' : 'pre-wrap', 'overflow-wrap': 'break-word', width: one ? 'auto' : `${el.clientWidth + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth)}px` });
      for (const p of ['font-family', 'font-size', 'font-weight', 'font-style', 'letter-spacing', 'word-spacing', 'line-height', 'text-transform', 'text-indent', 'tab-size', 'padding-left', 'padding-right', 'padding-top', 'border-left-width', 'border-right-width', 'border-top-width', 'direction']) css(m, { [p]: cs.getPropertyValue(p) });
      css(m, { 'border-style': 'solid' });
      m.textContent = b.text;
      const mark = document.createElement('span'); mark.textContent = '\u200b'; m.append(mark);
      root.append(m);
      const s = mark.getBoundingClientRect(); m.remove();
      const x = f.left + s.left - el.scrollLeft; const h = s.height || parseFloat(cs.fontSize) * 1.3;
      const top = one ? f.top + (f.height - h) / 2 : f.top + s.top - el.scrollTop;
      if (x >= f.left && x <= f.right && top >= f.top - h && top <= f.bottom) return { x, top, bottom: top + h };
    }
    const f = el.getBoundingClientRect();
    return { x: f.left, top: f.top, bottom: f.bottom };
  };

  const mark = () => rows.forEach((r, i) => css(r.el, { background: i === at ? '#111' : 'transparent', color: i === at ? '#fff' : '#111' }));
  const close = () => { host?.remove(); host = root = null; rows = []; at = -1; };
  const show = (offer, items) => {
    const keep = rows[at]?.shortcut;
    close();
    if (!items.length) return;
    host = css(document.createElement('div'), { all: 'initial', position: 'fixed', inset: 'auto', margin: '0', padding: '0', border: '0', background: 'transparent', overflow: 'visible', 'z-index': '2147483647', 'color-scheme': 'light' });
    host.setAttribute('popover', 'manual');
    root = host.attachShadow({ mode: 'closed' });
    const panel = box({ width: 'max-content', 'min-width': '200px', 'max-width': `${Math.min(380, innerWidth - 16)}px`, padding: '4px', 'border-radius': '8px', background: '#fff', border: '1px solid #111', 'box-shadow': '0 6px 20px #0003', font: '400 14px/1.35 system-ui, sans-serif', color: '#111', 'text-align': 'left' });
    rows = items.map(({ shortcut, label }) => {
      const el = box({ display: 'flex', gap: '12px', padding: '6px 9px', 'border-radius': '5px', cursor: 'pointer' });
      el.append(box({ flex: 'none', 'font-weight': '650' }, shortcut),
        box({ flex: '1', 'min-width': '0', overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' }, label));
      panel.append(el);
      return { el, shortcut };
    });
    panel.append(box({ padding: '5px 9px 4px', 'font-size': '12px', color: '#666' }, '↑ ↓ to choose, Enter to insert'));
    root.append(panel);
    document.documentElement.append(host);
    try { host.showPopover(); } catch { /* older browser: the z-index has to do */ }
    // A lone "/" may just be a slash, so Enter keeps its normal meaning there
    at = Math.max(rows.findIndex((r) => r.shortcut === keep), offer.part.length > 1 ? 0 : -1);
    mark();
    const c = caretRect(offer.el, offer.before); const p = panel.getBoundingClientRect();
    const y = c.bottom + 6 + p.height > innerHeight && c.top - 6 - p.height > 0 ? c.top - 6 - p.height : c.bottom + 6;
    css(host, { left: `${Math.max(8, Math.min(c.x - 16, innerWidth - p.width - 8))}px`, top: `${y}px` });
  };

  const eat = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
  // Both return true when the event was for the list
  const key = (e, dismiss) => {
    if (!host || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { eat(e); at = (at + (e.key === 'ArrowDown' ? 1 : at < 0 ? 0 : -1) + rows.length) % rows.length; mark(); }
    else if ((e.key === 'Enter' || e.key === 'Tab') && at >= 0 && !e.shiftKey) { eat(e); onPick(rows[at].shortcut); }
    else if (e.key === 'Escape') { eat(e); dismiss(); }
  };
  const pointer = (e) => {
    if (!host || e.target !== host) return;
    eat(e);
    const i = rows.findIndex((r) => { const q = r.el.getBoundingClientRect(); return e.clientY >= q.top && e.clientY < q.bottom; });
    if (i < 0) return;
    if (e.type === 'pointermove') { at = i; mark(); } else if (e.type === 'click') onPick(rows[i].shortcut);
  };
  return { show, close, key, pointer };
};
