// Sign in, create account and reset.
import { h, maker, show } from '#ui';
import { ask } from './line.js';
import { download, field, form, input, link, newPassword } from './forms.js';

let done; // what to do once signed in
export const gate = (...panel) => show(h('main', { class: 'gate stack' },
  h('a', { class: 'brand', href: '/account' }, h('img', { src: '/icon.svg', alt: '' }), 'Snipo'), ...panel, maker()));

const rememberBox = () => {
  const box = h('input', { type: 'checkbox' });
  return [box, h('label', { class: 'check' }, box, h('span', {}, 'Stay signed in on this computer',
    h('small', {}, 'Leave this off on a shared computer.')))];
};
const emailInput = (value) => input({ type: 'email', autocomplete: 'username', value: value ?? '' });

function signInPage(email, note) {
  const e = emailInput(email); const p = input({ type: 'password', autocomplete: 'current-password' });
  const [box, boxLabel] = rememberBox();
  gate(h('h1', {}, 'Sign in'), note && h('p', { role: 'status' }, note),
    form('Sign in', async () => {
      const r = await ask('signIn', { email: e.value, password: p.value, remember: box.checked });
      if (r.confirm) codePage(e.value, p.value, box.checked); else entered(r, e.value);
    },
      field('Email', e), field('Password', p), boxLabel),
    h('div', { class: 'row' }, link('Create account', () => signUpPage(e.value)), link('Forgot password', () => forgotPage(e.value))));
  (email ? p : e).focus();
}
function signUpPage(email) {
  const e = emailInput(email); const p = newPassword(); const p2 = newPassword();
  const [box, boxLabel] = rememberBox();
  gate(h('h1', {}, 'Create account'),
    form('Create account', async () => {
      if (p.value !== p2.value) throw new Error('The two passwords are different.');
      const r = await ask('signUp', { email: e.value, password: p.value, remember: box.checked });
      if (r.confirm) codePage(e.value, p.value, box.checked);
      else entered(r, e.value);
    },
    field('Email', e),
    field('Password', p, 'At least 12 characters. Nobody can look it up for you.'),
    field('Password again', p2), boxLabel),
    h('div', { class: 'row' }, 'Have an account?', link('Sign in', () => signInPage(e.value))));
  e.focus();
}
const codeInput = () => input({ class: 'mono code', autocomplete: 'one-time-code', inputMode: 'numeric' });
const LINK_HINT = 'If your email has a link and no code, copy the link without opening it and paste it here.';
function codePage(email, password, remember) {
  const c = codeInput();
  const sent = h('p', { class: 'hint', role: 'status' }, 'Nothing there? Look in spam. If you already have an account, sign in instead.');
  const again = link('Send a new code', async () => {
    again.disabled = true;
    try { await ask('resendCode', { email }); sent.textContent = 'We sent a new code. Use the newest one.'; } catch (x) { sent.textContent = x.message; }
    again.disabled = false;
  });
  gate(h('h1', {}, 'Enter your code'), h('p', {}, `We sent a code to ${email.trim()}.`),
    form('Confirm email', async () => entered(await ask('confirmEmail', { email, password, code: c.value, remember }), email),
      field('Code', c, LINK_HINT)),
    sent, h('div', { class: 'row' }, again, link('Back to sign in', () => signInPage(email))));
  c.focus();
}
function forgotPage(email) {
  const e = emailInput(email);
  gate(h('h1', {}, 'Reset your password'),
    h('p', {}, 'You need two things: the code we email you, and the recovery key you saved when you created your account.'),
    form('Send code', async () => { await ask('sendReset', { email: e.value }); resetPage(e.value); }, field('Email', e)),
    link('Back to sign in', () => signInPage(e.value)));
  e.focus();
}
function resetPage(email) {
  const l = codeInput(); const k = input({ class: 'mono', autocomplete: 'off' });
  const p = newPassword();
  const erase = h('input', { type: 'checkbox', onchange: () => { k.disabled = erase.checked; k.required = !erase.checked; } });
  gate(h('h1', {}, 'Choose a new password'),
    h('p', {}, `If ${email} has an account, a code is on its way.`),
    form('Set password', async () => {
      if (erase.checked && !confirm('This deletes every snippet in this account. Continue?')) return;
      entered(await ask('reset', { email, code: l.value, recoveryKey: k.value, erase: erase.checked, password: p.value }), email);
    },
    field('Code from the email', l, LINK_HINT),
    field('Recovery key', k),
    h('label', { class: 'check' }, erase, h('span', {}, 'I don’t have my recovery key', h('small', {}, 'Your old snippets can’t be opened without it. They will be erased and you start empty.'))),
    field('New password', p, 'At least 12 characters.')),
    link('Back to sign in', () => signInPage(email)));
  l.focus();
}
function recoveryPage(key, email) {
  const saved = input({ type: 'checkbox' });
  const copy = h('button', { type: 'button', onclick: async () => { await navigator.clipboard.writeText(key); copy.textContent = 'Copied'; } }, 'Copy key');
  const file = h('button', {
    type: 'button',
    onclick: () => download('snipo-recovery-key.txt', `Snipo recovery key for ${email}\n\n${key}\n\nKeep this private. With it and your email you can get back in if you forget your password.\n`),
  }, 'Save as file');
  gate(h('h1', {}, 'Save your recovery key'),
    h('p', {}, 'If you forget your password, only this key can open your snippets. It is shown once.'),
    h('p', { class: 'recovery mono' }, key),
    h('div', { class: 'row' }, copy, file),
    form('Continue', async () => done(), h('label', { class: 'check' }, saved, 'I saved it somewhere safe')));
}

function entered({ recoveryKey } = {}, email) {
  if (recoveryKey) recoveryPage(recoveryKey, email); else done();
}

export function signIn(note, then) { done = then; signInPage('', note); }
