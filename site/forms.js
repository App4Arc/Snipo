// Form pieces for the account pages.
import { h } from '#ui';

export const message = () => h('p', { class: 'error', role: 'alert' });

// A form that shows its own errors and can't be sent twice.
export function form(button, onsubmit, ...fields) {
  const err = message();
  const go = h('button', { class: 'main', type: 'submit' }, button);
  return h('form', {
    class: 'stack',
    onsubmit: async (e) => {
      e.preventDefault();
      if (go.disabled) return;
      err.textContent = ''; go.disabled = true; go.textContent = 'Working…';
      try { await onsubmit(); } catch (x) { err.textContent = x.message; }
      go.disabled = false; go.textContent = button;
    },
  }, ...fields, err, h('div', { class: 'row' }, go));
}
export const input = (props) => h('input', { required: true, spellcheck: false, ...props });
export const field = (text, el, hint) => h('label', {}, text, hint && h('small', {}, hint), el);
export const link = (text, onclick) => h('button', { type: 'button', class: 'link', onclick }, text);
export const newPassword = () => input({ type: 'password', autocomplete: 'new-password', minLength: 12 });
export function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
