// Runs Snipo's vault inside this page, for people without the extension. The
// same code as in the extension encrypts here, before anything goes to Supabase.
//
// "Stay signed in" keeps the sign-in in IndexedDB; without it, it lives in this
// tab's session storage and is gone when the tab closes.
const area = (store) => {
  const name = (k) => `snipo:${k}`;
  return {
    async get(keys) {
      return Object.fromEntries([keys].flat().map((k) => [k, store.getItem(name(k))]).filter(([, v]) => v !== null).map(([k, v]) => [k, JSON.parse(v)]));
    },
    async set(values) {
      for (const [k, v] of Object.entries(values)) store.setItem(name(k), JSON.stringify(v));
      if ('rev' in values) dispatchEvent(new Event('snipo-changed'));
    },
    async remove(k) { store.removeItem(name(k)); },
    async clear() { for (const k of Object.keys(store)) if (k.startsWith('snipo:')) store.removeItem(k); },
  };
};
globalThis.snipoApi = { storage: { session: area(sessionStorage), local: area(localStorage) } };

const V = await import('#vault');
export async function ask(type, data = {}) {
  try { return await V[type === 'sync' ? 'pull' : type](data); }
  catch (e) {
    if (e instanceof V.UserError) throw e;
    console.error(e);
    throw new Error('Something went wrong. Try again.');
  }
}
// Changes made in another tab that shares this sign-in
addEventListener('storage', (e) => {
  if (e.key !== 'snipo:rev' || sessionStorage.getItem('snipo:account')) return;
  V.reread();
  dispatchEvent(new Event('snipo-changed'));
});
