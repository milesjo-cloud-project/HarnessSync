// Talks to the HarnessSync server's JSON API for the phone app
// (harnesssync/app_api_routes.py, under /api/v1). Sign-in gives a bearer token
// that lasts 90 days and can be turned off from the web app.
//
// A device link from More > Phone App (the offline page's link) still works:
// its token is accepted by /api/v1 too.

import type { Account, QueuedChange, SignIn, SyncResult } from './types.ts';

export type Connection = { server: string; token: string };

/** The live server. A different one can be typed on the sign-in screen (local testing). */
export const DEFAULT_SERVER = 'https://harnesssync.onrender.com';

/** Thrown when sign-in details are wrong, or the token expired or was revoked. */
export class AuthError extends Error {}
/** Thrown when the server refused the batch (a change it can't accept). */
export class RejectedError extends Error {}
/** Thrown when the server can't be reached or is waking up. */
export class OfflineError extends Error {}

const TOKEN = /^[A-Za-z0-9_-]{20,100}$/;
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+)$/;

/** https, or plain http only for a server on this computer or local network. Returns the origin or null. */
export function serverOrigin(text: string): string | null {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  const secure = url.protocol === 'https:' || (url.protocol === 'http:' && LOCAL_HOST.test(url.hostname));
  return secure ? url.origin : null;
}

/**
 * Read a device link such as https://harnesssync.onrender.com/offline/?lang=en#device=TOKEN.
 * Returns null for anything else.
 */
export function parseDeviceLink(text: string): Connection | null {
  const server = serverOrigin(text);
  if (!server) return null;
  const fragment = new URLSearchParams(new URL(text.trim()).hash.replace(/^#/, ''));
  const token = fragment.get('device') ?? '';
  if (!TOKEN.test(token)) return null;
  return { server, token };
}

/** Sign-in codes are 8 letters and numbers, shown as ABCD-2345. Spaces, dashes and case don't matter. */
export function cleanCode(text: string): string | null {
  const code = text.toUpperCase().replace(/[\s-]/g, '');
  return /^[A-Z0-9]{8}$/.test(code) ? code : null;
}

export const MAX_BATCH = 100; // the server takes at most 100 changes per request

type Options = { timeoutMs?: number; fetchImpl?: typeof fetch };

async function call(url: string, init: RequestInit, options: Options): Promise<{ status: number; ok: boolean; body: any }> {
  const doFetch = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  // Render's free plan can take about a minute to wake a sleeping app.
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 90_000);
  let response: Response;
  try {
    response = await doFetch(url, { ...init, signal: controller.signal });
  } catch {
    throw new OfflineError("Couldn't reach HarnessSync. Your climbs are saved on this phone.");
  } finally {
    clearTimeout(timer);
  }
  let body: any = {};
  try {
    body = await response.json();
  } catch {
    // fall through to the status checks
  }
  return { status: response.status, ok: response.ok, body: body ?? {} };
}

function post(url: string, payload: unknown, options: Options) {
  return call(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  }, options);
}

/** Read any sign-in answer. Every sign-in route returns the same shape. */
function toSignIn({ status, ok, body }: { status: number; ok: boolean; body: any }, refused: string): SignIn {
  if (status === 401) throw new AuthError(body.error ?? refused);
  if (status === 400 || status === 404 || status === 429) throw new RejectedError(body.error ?? 'That didn’t work. Try again in a few minutes.');
  const needsProfile = body.needs_profile === true;
  if (!ok || typeof body.token !== 'string' || !TOKEN.test(body.token) || (!needsProfile && !body.account)) {
    throw new OfflineError(body.error ?? 'HarnessSync is unavailable right now. Try again in a minute.');
  }
  return {
    token: body.token,
    expires_at: body.expires_at,
    account: needsProfile ? null : body.account,
    needs_profile: needsProfile,
    suggested_name: typeof body.suggested_name === 'string' ? body.suggested_name : '',
  };
}

/** Swap a sign-in code from the web app for a token. */
export async function signInWithCode(server: string, code: string, options: Options = {}): Promise<SignIn> {
  const cleaned = cleanCode(code);
  if (!cleaned) throw new AuthError('Codes have 8 letters and numbers, like ABCD-2345.');
  return toSignIn(await post(`${server}/api/v1/auth/code`, { code: cleaned }, options),
    'That code has expired or was already used.');
}

/** A rough check before sending; the server does the real one. */
export function looksLikeEmail(text: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text.trim());
}

/** Email codes are 8 digits. Spaces and dashes don't matter. */
export function cleanEmailCode(text: string): string | null {
  const code = text.replace(/[\s-]/g, '');
  return /^\d{8}$/.test(code) ? code : null;
}

/** Email an 8-digit code. For a new email this is also how an account is made. */
export async function startEmailSignIn(server: string, email: string, options: Options = {}): Promise<void> {
  if (!looksLikeEmail(email)) throw new RejectedError('Enter your email address, like you@example.com.');
  const { status, ok, body } = await post(`${server}/api/v1/auth/email/start`, { email: email.trim() }, options);
  if (status === 400 || status === 429) throw new RejectedError(body.error ?? 'Wait a minute, then try again.');
  if (!ok || body.sent !== true) throw new OfflineError(body.error ?? 'HarnessSync is unavailable right now. Try again in a minute.');
}

export async function verifyEmailCode(server: string, email: string, code: string, options: Options = {}): Promise<SignIn> {
  const cleaned = cleanEmailCode(code);
  if (!cleaned) throw new AuthError('The code is 8 numbers, like 1234 5678.');
  return toSignIn(await post(`${server}/api/v1/auth/email/verify`, { email: email.trim(), code: cleaned }, options),
    'That code is wrong or has expired. Ask for a new one.');
}

/** Email and password, for anyone who set a password on the website. */
export async function signInWithPassword(server: string, email: string, password: string, options: Options = {}): Promise<SignIn> {
  if (!looksLikeEmail(email)) throw new RejectedError('Enter your email address, like you@example.com.');
  if (!password) throw new RejectedError('Enter your password.');
  return toSignIn(await post(`${server}/api/v1/auth/password`, { email: email.trim(), password }, options),
    'Email or password is incorrect. After repeated tries, wait 15 minutes.');
}

export async function signInWithGoogle(server: string, idToken: string, options: Options = {}): Promise<SignIn> {
  return toSignIn(await post(`${server}/api/v1/auth/google`, { id_token: idToken }, options),
    'Google sign-in didn’t work. Try again.');
}

/** nonce is the raw value; Apple was given its SHA-256. */
export async function signInWithApple(
  server: string, identityToken: string, nonce: string, givenName: string, options: Options = {},
): Promise<SignIn> {
  return toSignIn(await post(`${server}/api/v1/auth/apple`,
    { identity_token: identityToken, nonce, given_name: givenName }, options),
    'Sign in with Apple didn’t work. Try again.');
}

/** Finish a new account: the name other climbers see. */
export async function createProfile(
  connection: Connection, displayName: string, showOnLeaderboard: boolean, options: Options = {},
): Promise<Account> {
  const { status, ok, body } = await call(`${connection.server}/api/v1/profile`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${connection.token}` },
    body: JSON.stringify({ display_name: displayName.trim(), show_on_leaderboard: showOnLeaderboard }),
  }, options);
  if (status === 401) throw new AuthError(body.error ?? 'Your sign-in expired. Sign in again.');
  if (status === 400) throw new RejectedError(body.error ?? 'Try another name.');
  if (!ok || !body.account) throw new OfflineError(body.error ?? 'HarnessSync is unavailable right now. Try again in a minute.');
  return body.account;
}

/** Turn this phone's token off on the server. Best effort: signing out on the phone works offline too. */
export async function signOut(connection: Connection, options: Options = {}): Promise<void> {
  try {
    await call(`${connection.server}/api/v1/auth/sign-out`, {
      method: 'POST', headers: { Authorization: `Bearer ${connection.token}` },
    }, { timeoutMs: 15_000, ...options });
  } catch {
    // Offline: the token still expires on its own, and the web app can revoke it.
  }
}

/** What the server expects for each queued change (without the phone-only queuedAt). */
export function toOperation(change: QueuedChange) {
  if (change.type === 'try') {
    const { id, project_id, date, high_point } = change;
    return { id, type: 'try', project_id, date, high_point };
  }
  if (change.type === 'send') {
    const { id, project_id, date, status } = change;
    return { id, type: 'send', project_id, date, status };
  }
  return { id: change.id, type: 'climb', entry: change.entry };
}

/**
 * Send up to 100 queued changes and get the account's climbs and projects back.
 * An empty list just downloads. Retrying a lost request is safe: the server
 * keeps a receipt per change id.
 */
export async function sync(connection: Connection, queued: QueuedChange[], options: Options = {}): Promise<SyncResult> {
  const { status, ok, body } = await call(`${connection.server}/api/v1/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${connection.token}` },
    body: JSON.stringify({ operations: queued.slice(0, MAX_BATCH).map(toOperation) }),
  }, options);
  if (status === 401) throw new AuthError(body.error ?? 'This phone needs to sign in again.');
  if (status === 400 || status === 409 || status === 413) throw new RejectedError(body.error ?? 'HarnessSync refused a change.');
  if (!ok || !body.snapshot || !Array.isArray(body.acknowledged)) {
    throw new OfflineError(body.error ?? 'HarnessSync is unavailable right now. Your climbs are saved on this phone.');
  }
  return {
    acknowledged: body.acknowledged,
    skipped: Array.isArray(body.skipped) ? body.skipped : [],
    alerts: Array.isArray(body.alerts) ? body.alerts : [],
    snapshot: body.snapshot,
  };
}
