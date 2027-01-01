import { SUPABASE_URL } from '#config';

// Where the page gets its work done. With the extension there, over a private line
// opened by its bridge.js, so that one sign-in serves both. Without it, or with a
// version too old for this page or on another server, in the page itself (web.js).
const line = await new Promise((resolve) => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => resolve(port1);
  // The page that signs in the desktop app works without the extension
  if (location.pathname !== '/connect') postMessage('snipo:connect', location.origin, [port2]);
  setTimeout(resolve, location.pathname === '/connect' ? 0 : 500); // no answer: the extension isn't here
});
const waiting = new Map();
if (line) line.onmessage = ({ data }) => {
  if (data === 'changed') { if (extension === 'on') dispatchEvent(new Event('snipo-changed')); return; }
  // Version 2.1 of the extension answers without a number, and only to refuse
  const w = waiting.get(data.n) ?? [...waiting.values()][0];
  waiting.delete(data.n);
  if (!w) return;
  data.ok ? w.resolve(data.value) : w.reject(new Error(data.error));
};
let count = 0;
const askExtension = (type, data = {}) => new Promise((resolve, reject) => {
  waiting.set(++count, { resolve, reject });
  line.postMessage({ n: count, msg: { ...data, type } });
});

// 'on', 'old' or 'none'
export let extension = 'none';
if (line) {
  extension = 'old';
  try { if ((await askExtension('view')).server === SUPABASE_URL) extension = 'on'; } catch { /* version 2.1 */ }
}
if (extension === 'on') { // a sign-in left from before the extension was added
  indexedDB.deleteDatabase('snipo');
  for (const k of Object.keys(sessionStorage)) if (k.startsWith('snipo:')) sessionStorage.removeItem(k);
}
export const ask = extension === 'on' ? askExtension : (await import('./web.js')).ask;
