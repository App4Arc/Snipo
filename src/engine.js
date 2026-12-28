// Watches typing and swaps a shortcut for its text. Shared by the content
// script and by the box to try it in on the website.
//
// Two things must both be true before anything expands: the person really typed
// the shortcut (browser-verified events, not ones a page made up), and it is
// what stands in front of the caret.
globalThis.SnipoEngine = ({ root, ready, getShortcuts, expand, onOffer, skip }) => {
  let typed = '';
  let pending = null;    // { hit, after }: a finished shortcut and what was typed since
  let field = null;
  let busy = false;
  let own = false;
  let offered = null;    // the open suggestion list, if any
  let quiet = false;     // closed with Esc, until the next word
  let held = null;       // keys typed during the moment a shortcut is being swapped
  const MAX = 64;
  const TEXT_INPUTS = new Set(['text', 'search', 'url', 'tel', 'email', '']);

  const deepActive = () => {
    let el = document.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    return el;
  };
  const isField = (el) => el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement;
  const allowed = (el) => {
    if (!el || el.readOnly || el.disabled || skip?.(el)) return false;
    if (/password|cc-|one-time-code/.test(el.getAttribute?.('autocomplete') ?? '')) return false;
    if (el instanceof HTMLInputElement) return TEXT_INPUTS.has(el.type);
    return el instanceof HTMLTextAreaElement || el.isContentEditable;
  };
  const selectionFor = (el) => {
    const r = el.getRootNode();
    return (r instanceof ShadowRoot && r.getSelection) ? r.getSelection() : document.getSelection();
  };
  const plain = (s) => s.replace(/\u00a0/g, ' ');

  // Text before the caret, and a way to select back to a point in it.
  const before = (el) => {
    if (isField(el)) {
      // Email fields don't say where the caret is, so only their end counts.
      const caret = el.selectionStart ?? el.value.length;
      if (el.selectionStart !== null && el.selectionEnd !== caret) return null;
      return { text: el.value.slice(0, caret), caret };
    }
    const sel = selectionFor(el);
    if (!sel?.isCollapsed || sel.anchorNode?.nodeType !== Node.TEXT_NODE) return null;
    const node = sel.anchorNode;
    // Editors with a "/" menu often put the "/" in an element of its own, so
    // read back through the line's earlier pieces of text too.
    const parts = [{ node, text: node.data.slice(0, sel.anchorOffset) }];
    let caret = sel.anchorOffset;
    for (let n = earlier(node, el); n && caret <= MAX; n = earlier(n, el)) {
      parts.unshift({ node: n, text: n.data });
      caret += n.data.length;
    }
    // Turns a place in the joined text into a place in the page.
    const at = (i) => {
      for (const p of parts) { if (i < p.text.length) return [p.node, i]; i -= p.text.length; }
      return [node, sel.anchorOffset];
    };
    return { text: plain(parts.map((p) => p.text).join('')), caret, node, at };
  };
  // The text node just before this one on the same line, if any.
  const earlier = (node, el) => {
    for (let n = node; n && n !== el;) {
      if (!n.previousSibling) {
        n = n.parentNode;
        if (n === el || !(n instanceof Element) || !inline(n)) return null;
        continue;
      }
      n = n.previousSibling;
      while (n.nodeType !== Node.TEXT_NODE) {
        if (n.nodeType === Node.COMMENT_NODE) break;
        if (!(n instanceof Element) || n.localName === 'br' || n.contentEditable === 'false' || !inline(n)) return null;
        if (!n.lastChild) break;
        n = n.lastChild;
      }
      if (n.nodeType === Node.TEXT_NODE) return n;
    }
    return null;
  };
  const inline = (n) => /^(inline$|contents$)/.test(getComputedStyle(n).display);

  // "/home" needs a space or a bracket before it, so web addresses and "and/or"
  // stay as typed. "sig" mustn't fire inside "design". ";sig" may follow anything.
  const mayFollow = (shortcut, prev) => {
    if (!prev) return true;
    if (shortcut[0] === '/') return /[\s\p{Ps}\p{Pi}"']/u.test(prev);
    return !(/^[\p{L}\p{N}]/u.test(shortcut) && /[\p{L}\p{N}]/u.test(prev));
  };
  const find = (tail) => {
    const { shortcuts = [], mode } = getShortcuts();
    const spaced = mode === 'space';
    if (spaced && !tail.endsWith(' ')) return null;
    const text = spaced ? tail.slice(0, -1) : tail;
    let best = null;
    for (const s of shortcuts) {
      if (!text.endsWith(s) || (best && best.length >= s.length)) continue;
      if (!mayFollow(s, text.at(-s.length - 1))) continue;
      best = s;
    }
    return best;
  };

  // Firefox reports our own insertions as typing, so mark them.
  const write = (text) => {
    own = true;
    try { return document.execCommand('insertText', false, text); } finally { own = false; }
  };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  const insertInField = (el, start, end, text, back) => {
    if (el.selectionStart === null) {
      text = el.value.slice(0, start) + text + el.value.slice(end);
      el.select();
    } else el.setSelectionRange(start, end);
    const want = el.selectionStart === null ? text : el.value.slice(0, start) + text + el.value.slice(end);
    if (el instanceof HTMLInputElement) text = text.replace(/\n+/g, ' ');
    // insertText keeps the page's undo and tells the page about the change.
    if (!write(text)) {
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
      Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, want);
      if (el.selectionStart !== null) el.setSelectionRange(start + text.length, start + text.length);
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
    }
    if (back && el.selectionStart !== null) {
      const at = Math.max(start, el.selectionStart - back);
      el.setSelectionRange(at, at);
    }
  };

  const insertInEditor = async (el, from, to, text, after) => {
    const sel = selectionFor(el);
    sel.setBaseAndExtent(...from, ...to);
    const old = sel.toString();
    await wait(20); // editors read the selection a moment later
    if (deepActive() !== el) return;
    // Editors such as Lexical and ProseMirror take a paste properly, line
    // breaks included. Plain editable areas ignore it and get insertText.
    let taken = false;
    try {
      const data = new DataTransfer();
      data.setData('text/plain', text);
      const paste = new ClipboardEvent('paste', { bubbles: true, cancelable: true, composed: true, clipboardData: data });
      if (paste.clipboardData?.getData('text/plain') === text) taken = !el.dispatchEvent(paste);
    } catch { /* not supported here */ }
    if (taken) {
      await wait(60);
      const now = selectionFor(el);
      // Still selected and unchanged means the page ignored the paste.
      if (now && !now.isCollapsed && now.toString() === old) taken = false;
    }
    if (!taken) write(text);
    if (after) {
      await wait(20);
      const s = selectionFor(el);
      const steps = [...new Intl.Segmenter().segment(after)].length;
      for (let i = 0; i < Math.min(steps, 2000); i++) s.modify('move', 'backward', 'character');
    }
  };

  const check = async () => {
    if (busy) return;
    const el = deepActive();
    if (el !== field || !allowed(el)) return;
    if (!pending) {
      const found = find(typed);
      if (found) pending = { hit: found, after: '' };
    }
    if (!pending) return;
    const { hit } = pending;
    const spaced = getShortcuts().mode === 'space';
    const full = hit + (spaced ? ' ' : '');
    const b = before(el);
    const start = b ? b.text.lastIndexOf(full) : -1;
    // Only what was typed since may stand between the shortcut and the caret.
    if (start < 0 || !mayFollow(hit, b.text[start - 1]) || !pending.after.startsWith(b.text.slice(start + full.length))) { pending = null; return; }
    await swap(el, hit, full, start, b);
  };

  // Replaces `full`, which starts at `start`, with the text of `hit`.
  const swap = async (el, hit, full, start, b, whole = false) => {
    busy = true;
    try {
      const out = await expand(hit);
      if (!out || deepActive() !== el) return;
      // Keys typed while waiting stay, after the new text.
      const now = before(el);
      if (!now || (b.node && now.node !== b.node)) return;
      if (now.text.slice(start, start + full.length) !== full) return;
      const extra = now.text.slice(start + (whole ? full : hit).length);
      const caretInside = out.after && extra.trim() === '';
      const text = out.text + (caretInside ? '' : extra);
      clear();
      if (isField(el)) insertInField(el, start, now.caret, text, caretInside ? out.after.length : 0);
      else {
        held = '';
        await insertInEditor(el, now.at(start), now.at(now.caret), text, caretInside ? out.after : '');
        const keys = held;
        held = null;
        if (keys && deepActive() === el) write(keys);
      }
    } finally { busy = false; held = null; pending = null; }
  };

  // The unfinished shortcut in front of the caret, and the ones it could become.
  const offer = () => {
    if (!onOffer) return;
    const el = deepActive();
    let best = null;
    if (!busy && !quiet && typed && el === field && allowed(el)) {
      const { shortcuts = [], mode } = getShortcuts();
      const b = before(el);
      for (const s of b ? shortcuts : []) {
        if (/^[\p{L}\p{N}]/u.test(s)) continue;
        for (let k = Math.min(s.length - (mode === 'space' ? 0 : 1), typed.length); k > 0; k--) {
          const part = s.slice(0, k);
          if (!typed.endsWith(part) || !b.text.endsWith(part)) continue;
          if (/\S/.test(b.text.at(-k - 1) ?? ' ') && !mayFollow('/', b.text.at(-k - 1))) continue;
          if (!best || k > best.part.length) best = { part, shortcuts: [], el, before: b };
          if (k === best.part.length) best.shortcuts.push(s);
          break;
        }
      }
    }
    offered = best;
    onOffer(best);
  };
  // Called when one of the offered shortcuts is chosen.
  const pick = async (shortcut) => {
    const o = offered;
    const el = deepActive();
    if (!o || busy || el !== o.el) return;
    const b = before(el);
    if (!b?.text.endsWith(o.part)) return;
    offered = null; onOffer?.(null);
    await swap(el, shortcut, o.part, b.caret - o.part.length, b, true);
  };
  const dismiss = () => { quiet = true; offer(); };

  const add = (s) => {
    for (const c of plain(s)) {
      typed = (typed + c).slice(-MAX);
      if (pending) pending.after += c;
      else {
        const hit = find(typed);
        if (hit) pending = { hit, after: '' };
      }
    }
    if (/\s/.test(s)) quiet = false;
    setTimeout(() => { check(); offer(); }, 0);
  };
  const clear = () => { typed = ''; pending = null; quiet = false; if (offered) { offered = null; onOffer?.(null); } };
  const follow = () => {
    const el = deepActive();
    if (el !== field) { field = el; clear(); }
    return allowed(el);
  };

  root.addEventListener('beforeinput', (e) => {
    if (own) return;
    if (held !== null && e.isTrusted && e.inputType === 'insertText' && !e.isComposing && deepActive() === field) {
      held += e.data ?? '';
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (!e.isTrusted || !follow() || (busy && e.inputType !== 'insertText')) return;
    if (e.inputType === 'insertText' && !e.isComposing) { ready?.(); add(e.data ?? ''); }
    else if (e.inputType === 'deleteContentBackward') { typed = [...typed].slice(0, -1).join(''); pending = null; setTimeout(offer, 0); }
    else if (e.inputType !== 'insertCompositionText') clear();
  }, true);
  root.addEventListener('compositionend', (e) => { if (e.isTrusted && follow()) { ready?.(); add(e.data ?? ''); } }, true);
  root.addEventListener('focusin', (e) => { if (e.isTrusted && follow()) ready?.(); }, true);
  root.addEventListener('pointerdown', (e) => { if (e.isTrusted) clear(); }, true);
  root.addEventListener('keydown', (e) => {
    if (e.isTrusted && /^(Arrow|Home$|End$|Page)/.test(e.key)) clear();
  }, true);
  root.addEventListener('focusout', () => { if (offered && deepActive() !== field) clear(); }, true);
  return { check, offer, pick, dismiss };
};
