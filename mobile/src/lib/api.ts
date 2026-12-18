// Talks to the existing phone sync endpoint (POST /offline/api/sync in
// harnesssync/offline_routes.py). A device link from More > Phone App in the
// web app carries the server address and a revocable 30-day device token.

import type { QueuedEntry, SyncResult } from './types.ts';

export type Connection = { server: string; token: string };

/** Thrown when the token expired or was revoked: the climber must reconnect. */
export class AuthError extends Error {}
/** Thrown when the server refused the batch (an entry it can't accept). */
export class RejectedError extends Error {}
/** Thrown when the server can't be reached or is waking up. */
export class OfflineError extends Error {}

const TOKEN = /^[A-Za-z0-9_-]{20,100}$/;
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+)$/;

/**
 * Read a device link such as https://harnesssync.onrender.com/offline/?lang=en#device=TOKEN.
 * Returns null for anything else. Plain http is allowed only for a local dev server.
 */
export function parseDeviceLink(text: string): Connection | null {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  const secure = url.protocol === 'https:' || (url.protocol === 'http:' && LOCAL_HOST.test(url.hostname));
  if (!secure) return null;
  const fragment = new URLSearchParams(url.hash.replace(/^#/, ''));
  const token = fragment.get('device') ?? '';
  if (!TOKEN.test(token)) return null;
  return { server: url.origin, token };
}

export const MAX_BATCH = 100; // the server takes at most 100 entries per request

/**
 * Send up to 100 queued entries and get the account's climbs and projects back.
 * An empty list just downloads. Retrying a lost request is safe: the server
 * keeps a receipt per entry id.
 */
export async function sync(
  connection: Connection,
  queued: QueuedEntry[],
  options: { timeoutMs?: number; fetchImpl?: typeof fetch } = {},
): Promise<SyncResult> {
  const doFetch = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  // Render's free plan can take about a minute to wake a sleeping app.
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 90_000);
  let response: Response;
  try {
    response = await doFetch(`${connection.server}/offline/api/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${connection.token}` },
      body: JSON.stringify({ operations: queued.slice(0, MAX_BATCH).map(({ id, entry }) => ({ id, entry })) }),
      signal: controller.signal,
    });
  } catch {
    throw new OfflineError("Couldn't reach HarnessSync. Your climbs are saved on this phone.");
  } finally {
    clearTimeout(timer);
  }
  let body: { error?: string } & Partial<SyncResult> = {};
  try {
    body = await response.json();
  } catch {
    // fall through to the status checks
  }
  if (response.status === 401) throw new AuthError(body.error ?? 'This phone needs to reconnect.');
  if (response.status === 400 || response.status === 413) {
    throw new RejectedError(body.error ?? 'HarnessSync refused an entry.');
  }
  if (!response.ok || !body.snapshot || !Array.isArray(body.acknowledged)) {
    throw new OfflineError(body.error ?? 'HarnessSync is unavailable right now. Your climbs are saved on this phone.');
  }
  return { acknowledged: body.acknowledged, snapshot: body.snapshot };
}
