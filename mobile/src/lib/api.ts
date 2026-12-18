// Talks to the HarnessSync server's JSON API for the phone app
// (harnesssync/app_api_routes.py, under /api/v1). Sign-in gives a bearer token
// that lasts 90 days and can be turned off from the web app.
//
// A device link from More > Phone App (the offline page's link) still works:
// its token is accepted by /api/v1 too.

import type { QueuedChange, SignIn, SyncResult } from './types.ts';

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

/** Swap a sign-in code from the web app for a token. */
export async function signInWithCode(server: string, code: string, options: Options = {}): Promise<SignIn> {
  const cleaned = cleanCode(code);
  if (!cleaned) throw new AuthError('Codes have 8 letters and numbers, like ABCD-2345.');
  const { status, ok, body } = await call(`${server}/api/v1/auth/code`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: cleaned }),
  }, options);
  if (status === 401) throw new AuthError(body.error ?? 'That code has expired or was already used.');
  if (status === 429) throw new RejectedError(body.error ?? 'Too many tries. Wait a few minutes.');
  if (!ok || typeof body.token !== 'string' || !TOKEN.test(body.token) || !body.account) {
    throw new OfflineError(body.error ?? 'HarnessSync is unavailable right now. Try again in a minute.');
  }
  return { token: body.token, expires_at: body.expires_at, account: body.account };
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
