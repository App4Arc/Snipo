// Signing in through the browser. The app waits on this computer only (127.0.0.1), opens the
// website's page (../site/connect.js), and that page sends back a one-time code and the vault
// key, sealed with a key made for this one sign-in.
import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { newPair, openFrom, toB64 } from '../../src/lib/crypto.js';
import { SITE } from '../../src/config.js';

const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const MINUTES = 10;
let stop = () => {};
export const cancel = () => stop();

// Resolves to false when it was given up or started again.
export async function browserSignIn(openPage, enter) {
  stop();
  const pair = await newPair(); const state = toB64(crypto.getRandomValues(new Uint8Array(32)));
  return new Promise((resolve, reject) => {
    let used = false;
    const server = createServer(async (req, res) => {
      const { port } = server.address(); let url;
      const answer = (status, headers = {}) => { res.writeHead(status, { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', Connection: 'close', ...headers }); res.end(); };
      try { url = new URL(req.url, 'http://127.0.0.1'); } catch { return answer(400); }
      const sealed = url.searchParams.get('sealed') ?? '';
      if (req.method !== 'GET' || url.pathname !== '/' || req.headers.host !== `127.0.0.1:${port}` || used || sealed.length > 4000 || !same(url.searchParams.get('state') ?? '', state)) return answer(404);
      let data;
      try { data = await openFrom(pair, state, sealed); } catch { return answer(404); }
      if (used) return answer(404);
      used = true;
      try { await enter(data); answer(302, { Location: `${SITE}/connect#done` }); end(true); }
      catch (e) { answer(302, { Location: `${SITE}/connect#failed` }); end(false, e); }
    });
    const end = (value, error) => { clearTimeout(timer); server.close(); if (stop === given) stop = () => {}; error ? reject(error) : resolve(value); };
    const given = () => end(false);
    const timer = setTimeout(given, MINUTES * 60_000);
    stop = given;
    server.on('error', (e) => end(false, e));
    server.listen(0, '127.0.0.1', () => openPage(`${SITE}/connect#${new URLSearchParams({ port: server.address().port, state, key: pair.open })}`));
  });
}
