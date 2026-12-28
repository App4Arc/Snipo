(() => {
  const api = globalThis.browser ?? globalThis.chrome;
  // Tabs that were open before an update get this script a second time. A copy
  // whose extension is gone has no runtime id any more, and is replaced.
  if (globalThis.snipoAlive?.()) return;
  globalThis.snipoAlive = () => { try { return !!api.runtime?.id; } catch { return false; } };
  let known = {};
  let fresh = false;
  let asking = null;
  let turn = 0;
  const hosts = [location.hostname, ...Array.from(location.ancestorOrigins ?? [], (o) => { try { return new URL(o).hostname; } catch { return ''; } })]
    .filter(Boolean);
  // Google Docs and Slides draw their own text, and a picture or PDF has no text box.
  const works = !(location.hostname === 'docs.google.com' && /^\/(document|presentation)\//.test(location.pathname))
    && /html/.test(document.contentType);

  const ask = async (msg) => {
    try { return (await api.runtime.sendMessage({ ...msg, hosts }))?.value; }
    catch { return undefined; } // the extension was updated or removed
  };
  const here = () => { if (window === window.top) ask({ type: 'here', works }); };
  const ready = () => {
    if (fresh || asking) return;
    asking = ask({ type: 'shortcuts' }).then((v) => {
      asking = null;
      if (v) { known = v; fresh = true; engine.check(); engine.offer(); }
    });
  };

  const list = globalThis.SnipoList({ onPick: (shortcut) => engine.pick(shortcut) });
  // These run before the page's own handlers, so an open list gets the keys.
  addEventListener('keydown', (e) => { if (e.isTrusted) list.key(e, () => engine.dismiss()); }, true);
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'pointermove']) {
    addEventListener(type, (e) => { if (e.isTrusted) list.pointer(e); }, true);
  }
  addEventListener('scroll', () => list.close(), { capture: true, passive: true });
  addEventListener('resize', () => list.close());
  addEventListener('blur', () => list.close());

  const engine = globalThis.SnipoEngine({
    root: window,
    skip: (el) => el.closest?.('[data-snipo-off]'), // Snipo's own pages, where you edit the snippets
    ready,
    getShortcuts: () => known,
    expand: (shortcut) => ask({ type: 'expand', shortcut }),
    onOffer: async (offer) => {
      const mine = ++turn;
      if (!offer) { list.close(); return; }
      const items = await ask({ type: 'labels', shortcuts: offer.shortcuts.slice(0, 6) });
      if (mine === turn) list.show(offer, items ?? []);
    },
  });
  api.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.rev) { fresh = false; here(); if (document.hasFocus()) ready(); }
  });
  addEventListener('pageshow', (e) => { if (e.persisted) here(); });
  here();
})();
