// The few Supabase calls the extension needs, with no outside library.
import { SUPABASE_URL, SUPABASE_KEY } from '../config.js';
import { UserError } from './crypto.js';

const MESSAGES = {
  invalid_credentials: 'That email and password don’t match an account.',
  email_not_confirmed: 'Confirm your email first.',
  user_already_exists: 'This email already has an account. Sign in instead.',
  email_exists: 'This email already has an account. Sign in instead.',
  email_address_invalid: 'That email address isn’t accepted. Check it for typos.',
  email_address_not_authorized: 'The server can’t send email to this address yet. Its email sending has to be set up in Supabase.',
  signup_disabled: 'New accounts are turned off on this server.',
  otp_expired: 'That code is wrong or has expired. Check the digits or ask for a new one.',
  over_email_send_rate_limit: 'Too many emails were sent. Wait an hour, then try again.',
  over_request_rate_limit: 'Too many tries. Wait a few minutes, then try again.',
};

export class HttpError extends UserError {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
export class OfflineError extends UserError {
  constructor() { super('Can’t reach the server. Check your internet connection and try again.'); }
}

export async function call(path, { method = 'GET', body, token, headers = {} } = {}) {
  let res;
  try {
    res = await fetch(SUPABASE_URL + path, {
      method, cache: 'no-store', credentials: 'omit',
      headers: {
        apikey: SUPABASE_KEY,
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
  } catch { throw new OfflineError(); }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (res.ok) return data;
  const code = data?.error_code ?? data?.code ?? '';
  const missing = code === 'PGRST205' || code === '42P01';
  throw new HttpError(res.status, code,
    MESSAGES[code]
    ?? (missing ? 'The database isn’t set up yet. Run schema.sql in Supabase.' : null)
    ?? (String(data?.message ?? '').includes('snippet limit') ? 'You have reached the limit of 5,000 snippets.' : null)
    ?? `The server refused this (${res.status}${data?.msg || data?.message ? ': ' + (data.msg ?? data.message) : ''}).`);
}

export const toSession = (d) => ({
  uid: d.user.id, email: d.user.email,
  access: d.access_token, refresh: d.refresh_token,
  expires: Date.now() + d.expires_in * 1000,
});
export const signUp = (email, password) => call('/auth/v1/signup', { method: 'POST', body: { email, password } });
export const signIn = async (email, password) =>
  toSession(await call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } }));
export const refresh = async (refresh_token) =>
  toSession(await call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token } }));
export const sendReset = (email) => call('/auth/v1/recover', { method: 'POST', body: { email } });
export const setPassword = (token, password, current) =>
  call('/auth/v1/user', { method: 'PUT', token, body: { password, ...(current && { current_password: current }) } });
export const signOut = (token, scope) => call(`/auth/v1/logout?scope=${scope}`, { method: 'POST', token });

export const resendCode = (email) => call('/auth/v1/resend', { method: 'POST', body: { type: 'signup', email } });

export const verifyCode = async (token_hash) => toSession(await call('/auth/v1/verify', { method: 'POST', body: { type: 'magiclink', token_hash } }));
// Takes the code from an email. Supabase's standard emails carry only a link,
// so a pasted link works too. type is 'signup' or 'recovery'.
export async function verifyEmail(type, email, pasted) {
  const text = pasted.trim();
  const code = text.replace(/[\s-]/g, '');
  if (/^\d{6,10}$/.test(code)) {
    return toSession(await call('/auth/v1/verify', { method: 'POST', body: { type, email, token: code } }));
  }
  let hash;
  try { const q = new URL(text).searchParams; hash = q.get('token_hash') ?? q.get('token'); } catch { /* not a link */ }
  if (!hash) throw new UserError('That isn’t a full code. Copy all the digits from the email.');
  return toSession(await call('/auth/v1/verify', { method: 'POST', body: { type, token_hash: hash } }));
}

export async function allRows(path, token) {
  const out = [];
  for (let last = null; ;) {
    const page = await call(`${path}&order=id.asc&limit=500${last ? `&id=gt.${last}` : ''}`, { token });
    out.push(...page);
    if (page.length < 500) return out;
    last = page.at(-1).id;
  }
}
