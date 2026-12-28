import '#engine';
import '#list';

// Email links from Snipo land here. The address then carries sign-in details
// after the #, so take them out before anything else.
const landed = new URLSearchParams(location.hash.slice(1));
const failed = landed.get('error_code') || landed.get('error') || new URLSearchParams(location.search).get('error');
const type = landed.get('type');
if (landed.has('access_token') || failed) history.replaceState(null, '', '/');

let notice;
if (failed) {
  notice = ['This link has expired or was already used', 'If you were confirming your email, try signing in: it may already be confirmed. Otherwise ask for a new email there.'];
} else if (type === 'recovery') {
  notice = ['Don’t open this link. Copy it.', 'Opening it used it up. Choose Forgot password again. In the new email, right-click the link, copy it, and paste it into the code box.'];
} else if (landed.has('access_token')) {
  notice = ['Your email is confirmed', 'Now sign in with your email and password.'];
}
if (notice) {
  document.getElementById('notice-title').textContent = notice[0];
  document.getElementById('notice-text').textContent = notice[1];
  document.getElementById('notice').hidden = false;
  document.getElementById('hero').hidden = true;
  document.title = `${notice[0]} | Snipo`;
}

// The box runs the extension's own code, with three made-up snippets
const texts = {
  '/home': ['Home address', () => '14 Lake Road, Block C, second floor'],
  '/date': ['Today’s date', () => new Date().toLocaleDateString('en-GB', { dateStyle: 'long' })],
  '/thanks': ['Thank-you reply', () => 'Thank you for reaching out. I’ll reply by tomorrow.'],
};
const list = globalThis.SnipoList({ onPick: (code) => engine.pick(code) });
addEventListener('keydown', (e) => { if (e.isTrusted) list.key(e, () => engine.dismiss()); }, true);
for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'pointermove']) {
  addEventListener(type, (e) => { if (e.isTrusted) list.pointer(e); }, true);
}
for (const type of ['scroll', 'resize', 'blur']) addEventListener(type, () => list.close());
const engine = globalThis.SnipoEngine({
  root: window,
  getShortcuts: () => ({ shortcuts: Object.keys(texts) }),
  expand: async (code) => ({ text: texts[code][1](), after: '' }),
  onOffer: (o) => (o ? list.show(o, o.shortcuts.map((shortcut) => ({ shortcut, label: texts[shortcut][0] }))) : list.close()),
});
