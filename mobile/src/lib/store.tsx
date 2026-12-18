// App-wide state: the sign-in, the downloaded log, and the queue of changes
// waiting to sync. Logging a climb, adding a try and marking a project sent all
// save on the phone first, then sync, so a gym with no signal never loses one.

import * as Crypto from 'expo-crypto';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import {
  AuthError, MAX_BATCH, parseDeviceLink, serverOrigin, signInWithCode, signOut, sync, type Connection,
} from './api';
import { entryProblem, isProjectStatus, isSent, localDate, withQueued } from './climbing';
import { HIGH_POINTS } from './grades';
import { sampleSnapshot } from './sample';
import { EMPTY, clearAll, loadState, loadToken, saveState, saveToken, type Saved } from './storage';
import type { Entry, QueuedChange, Snapshot } from './types';

type SyncState = { busy: boolean; error: string | null; needsReconnect: boolean };

type Store = Saved & {
  ready: boolean;
  sync: SyncState;
  /** Something the server said after the last sync: a new personal best, or a change it skipped. */
  notice: string | null;
  climbs: ReturnType<typeof withQueued>['climbs'];
  projects: ReturnType<typeof withQueued>['projects'];
  signIn: (code: string, server: string) => Promise<string | null>;
  connect: (link: string) => Promise<string | null>;
  exploreSample: () => Promise<void>;
  disconnect: () => Promise<void>;
  logClimb: (entry: Entry) => Promise<string | null>;
  addTry: (projectId: number, highPoint: string) => Promise<string | null>;
  markSent: (projectId: number, status: string, date?: string) => Promise<string | null>;
  syncNow: () => Promise<void>;
  dropQueued: (id: string) => Promise<void>;
  clearNotice: () => void;
};

const Context = createContext<Store | null>(null);

export function HarnessProvider({ children }: { children: ReactNode }) {
  const [saved, setSaved] = useState<Saved>(EMPTY);
  const [ready, setReady] = useState(false);
  const [syncState, setSyncState] = useState<SyncState>({ busy: false, error: null, needsReconnect: false });
  const [notice, setNotice] = useState<string | null>(null);
  const token = useRef<string | null>(null);
  const latest = useRef<Saved>(EMPTY);
  const syncing = useRef(false);

  const update = useCallback(async (next: Saved) => {
    latest.current = next;
    setSaved(next);
    await saveState(next);
  }, []);

  useEffect(() => {
    (async () => {
      const [state, storedToken] = await Promise.all([loadState(), loadToken()]);
      token.current = storedToken;
      latest.current = state.mode === 'live' && !storedToken ? EMPTY : state;
      setSaved(latest.current);
      setReady(true);
    })();
  }, []);

  const syncNow = useCallback(async () => {
    const state = latest.current;
    if (state.mode !== 'live' || !state.server || !token.current || syncing.current) return;
    syncing.current = true;
    setSyncState({ busy: true, error: null, needsReconnect: false });
    const messages: string[] = [];
    try {
      // Send in batches of 100 until the queue is empty (one request when it already is).
      do {
        const batch = latest.current.queue.slice(0, MAX_BATCH);
        const result = await sync({ server: state.server, token: token.current }, batch);
        const done = new Set(result.acknowledged);
        messages.push(...result.alerts, ...result.skipped.map((s) => s.reason));
        await update({
          ...latest.current,
          snapshot: result.snapshot,
          queue: latest.current.queue.filter((q) => !done.has(q.id)),
          lastSyncAt: new Date().toISOString(),
        });
        if (!result.acknowledged.length) break;
      } while (latest.current.queue.length);
      setSyncState({ busy: false, error: null, needsReconnect: false });
    } catch (error) {
      // A refused change stays queued; the climber can remove it on the Account screen.
      setSyncState({
        busy: false,
        error: error instanceof Error ? error.message : 'Sync failed.',
        needsReconnect: error instanceof AuthError,
      });
    } finally {
      syncing.current = false;
      if (messages.length) setNotice([...new Set(messages)].join('\n'));
    }
  }, [update]);

  // Sync whenever the app comes back to the foreground.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (status) => {
      if (status === 'active') syncNow();
    });
    return () => subscription.remove();
  }, [syncNow]);

  useEffect(() => {
    if (ready && saved.mode === 'live') syncNow();
    // Only on start-up.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  /** Keep the token, download the log, and switch to live mode. */
  const start = useCallback(async (connection: Connection) => {
    const result = await sync(connection, []);
    token.current = connection.token;
    await saveToken(connection.token);
    await update({
      mode: 'live', server: connection.server, snapshot: result.snapshot, queue: [],
      lastSyncAt: new Date().toISOString(),
    });
    setSyncState({ busy: false, error: null, needsReconnect: false });
  }, [update]);

  const signIn = useCallback(async (code: string, serverText: string) => {
    const server = serverOrigin(serverText);
    if (!server) return 'That server address isn’t right. It should start with https://';
    try {
      const { token: newToken } = await signInWithCode(server, code);
      await start({ server, token: newToken });
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : 'Couldn’t sign in.';
    }
  }, [start]);

  const connect = useCallback(async (link: string) => {
    const connection = parseDeviceLink(link);
    if (!connection) return 'That doesn’t look like a HarnessSync phone link. Copy it again from More > Phone App.';
    try {
      await start(connection);
      return null;
    } catch (error) {
      if (error instanceof AuthError) return 'That link has expired or was turned off. Make a new one in More > Phone App.';
      return error instanceof Error ? error.message : 'Couldn’t connect.';
    }
  }, [start]);

  const exploreSample = useCallback(async () => {
    await update({ ...EMPTY, mode: 'sample', snapshot: sampleSnapshot(localDate()) });
  }, [update]);

  const disconnect = useCallback(async () => {
    const state = latest.current;
    if (state.mode === 'live' && state.server && token.current) {
      // Best effort and not awaited: signing out on the phone works offline too.
      signOut({ server: state.server, token: token.current });
    }
    token.current = null;
    await clearAll();
    latest.current = EMPTY;
    setSaved(EMPTY);
    setNotice(null);
    setSyncState({ busy: false, error: null, needsReconnect: false });
  }, []);

  const enqueue = useCallback(async (change: QueuedChange) => {
    await update({ ...latest.current, queue: [...latest.current.queue, change] });
    syncNow();
  }, [syncNow, update]);

  const logClimb = useCallback(async (entry: Entry) => {
    const problem = entryProblem(entry);
    if (problem) return problem;
    const state = latest.current;
    if (state.mode === 'sample' && state.snapshot) {
      // Sample climbs never leave the phone.
      const id = Date.now();
      const snapshot = isProjectStatus(entry.status)
        ? {
            ...state.snapshot,
            projects: [{ ...withoutStatus(entry), id, attempts: 1, state: '' }, ...state.snapshot.projects],
          }
        : { ...state.snapshot, climbs: [{ ...entry, id, state: '' }, ...state.snapshot.climbs] };
      await update({ ...state, snapshot });
      return null;
    }
    await enqueue({ id: Crypto.randomUUID(), type: 'climb', entry, queuedAt: new Date().toISOString() });
    return null;
  }, [enqueue, update]);

  const addTry = useCallback(async (projectId: number, highPoint: string) => {
    if (highPoint && !(HIGH_POINTS as readonly string[]).includes(highPoint)) return 'Pick how high you got.';
    const state = latest.current;
    if (!state.snapshot?.projects.some((p) => p.id === projectId)) return 'That project hasn’t synced yet. Try again after it syncs.';
    if (state.mode === 'sample') {
      await update({ ...state, snapshot: mapProjects(state.snapshot, (p) => (p.id === projectId ? { ...p, attempts: p.attempts + 1 } : p)) });
      return null;
    }
    await enqueue({
      id: Crypto.randomUUID(), type: 'try', project_id: projectId, date: localDate(), high_point: highPoint,
      queuedAt: new Date().toISOString(),
    });
    return null;
  }, [enqueue, update]);

  const markSent = useCallback(async (projectId: number, status: string, date: string = localDate()) => {
    if (!isSent(status)) return 'Pick how you sent it.';
    const state = latest.current;
    const project = state.snapshot?.projects.find((p) => p.id === projectId);
    if (!project || !state.snapshot) return 'That project hasn’t synced yet. Try again after it syncs.';
    if (state.queue.some((q) => q.type === 'send' && q.project_id === projectId)) return null;
    if (state.mode === 'sample') {
      const { attempts: _a, tries_logged: _t, best_high_point: _b, ...fields } = project;
      await update({
        ...state,
        snapshot: {
          ...state.snapshot,
          projects: state.snapshot.projects.filter((p) => p.id !== projectId),
          climbs: [{ ...fields, date, status }, ...state.snapshot.climbs],
        },
      });
      return null;
    }
    await enqueue({ id: Crypto.randomUUID(), type: 'send', project_id: projectId, date, status, queuedAt: new Date().toISOString() });
    return null;
  }, [enqueue, update]);

  const dropQueued = useCallback(async (id: string) => {
    await update({ ...latest.current, queue: latest.current.queue.filter((q) => q.id !== id) });
  }, [update]);

  const clearNotice = useCallback(() => setNotice(null), []);

  const value = useMemo<Store>(() => {
    const shown = withQueued(saved.snapshot?.climbs ?? [], saved.snapshot?.projects ?? [], saved.queue);
    return {
      ...saved, ready, sync: syncState, notice, climbs: shown.climbs, projects: shown.projects,
      signIn, connect, exploreSample, disconnect, logClimb, addTry, markSent, syncNow, dropQueued, clearNotice,
    };
  }, [saved, ready, syncState, notice, signIn, connect, exploreSample, disconnect, logClimb, addTry, markSent,
    syncNow, dropQueued, clearNotice]);

  return <Context.Provider value={value}>{children}</Context.Provider>;
}

function withoutStatus(entry: Entry) {
  const { status: _status, ...rest } = entry;
  return rest;
}

function mapProjects(snapshot: Snapshot, change: (p: Snapshot['projects'][number]) => Snapshot['projects'][number]): Snapshot {
  return { ...snapshot, projects: snapshot.projects.map(change) };
}

export function useHarness(): Store {
  const store = useContext(Context);
  if (!store) throw new Error('useHarness must be used inside HarnessProvider');
  return store;
}
