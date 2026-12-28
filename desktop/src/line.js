// Takes the place of ../site/line.js: the window's line to the app.
const app = globalThis.snipoApp;
export const extension = 'on';
export async function ask(type, data = {}) {
  const r = await app.ask(type, data);
  if (!r.ok) throw new Error(r.error);
  return r.value;
}
app.onChanged(() => dispatchEvent(new Event('snipo-changed')));
app.onGo((hash) => { if (document.getElementById('work')) location.hash = hash; });
