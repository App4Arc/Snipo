// Runs only on Snipo's own website. Connects its account page to the extension,
// over a private port so that no other script in the page can listen in.
addEventListener('message', (e) => {
  if (e.source !== window || e.origin !== location.origin || e.data !== 'snipo:connect' || !e.ports[0]) return;
  const port = e.ports[0];
  const api = globalThis.browser ?? globalThis.chrome;
  port.onmessage = async ({ data }) => {
    let res;
    try { res = await api.runtime.sendMessage({ ...data.msg, site: true }); } catch { /* updated or removed */ }
    port.postMessage({ n: data.n, ...(res ?? { ok: false, error: 'Snipo was updated or turned off. Reload this page.' }) });
  };
  api.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.rev) port.postMessage('changed'); });
  port.postMessage('ready');
});
