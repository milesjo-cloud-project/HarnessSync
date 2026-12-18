// App-wide state: the connection, the downloaded log, and the queue of climbs
// waiting to sync. Logging always saves on the phone first, then syncs, so a
// gym with no signal never loses a climb.

import * as Crypto from 'expo-crypto';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { AuthError, MAX_BATCH, parseDeviceLink, sync } from './api';
import { entryProblem, isProjectStatus, localDate, withQueued } from './climbing';
import { sampleSnapshot } from './sample';
import { EMPTY, clearAll, loadState, loadToken, saveState, saveToken, type Saved } from './storage';
import type { Entry } from './types';

type SyncState = { busy: boolean; error: string | null; needsReconnect: boolean };

type Store = Saved & {
  ready: boolean;
  sync: SyncState;
  climbs: ReturnType<typeof withQueued>['climbs'];
  projects: ReturnType<typeof withQueued>['projects'];
  connect: (link: string) => Promise<string | null>;
  exploreSample: () => Promise<void>;
  disconnect: () => Promise<void>;
  logClimb: (entry: Entry) => Promise<string | null>;
  syncNow: () => Promise<void>;
  dropQueued: (id: string) => Promise<void>;
};

const Context = createContext<Store | null>(null);

export function HarnessProvider({ children }: { children: ReactNode }) {
  const [saved, setSaved] = useState<Saved>(EMPTY);
  const [ready, setReady] = useState(false);
  const [syncState, setSyncState] = useState<SyncState>({ busy: false, error: null, needsReconnect: false });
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
    try {
      // Send in batches of 100 until the queue is empty (one request when it already is).
      do {
        const batch = latest.current.queue.slice(0, MAX_BATCH);
        const result = await sync({ server: state.server, token: token.current }, batch);
        const done = new Set(result.acknowledged);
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
      // A refused entry stays queued; the climber can remove it on the Account screen.
      setSyncState({
        busy: false,
        error: error instanceof Error ? error.message : 'Sync failed.',
        needsReconnect: error instanceof AuthError,
      });
    } finally {
      syncing.current = false;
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

  const connect = useCallback(async (link: string) => {
    const connection = parseDeviceLink(link);
    if (!connection) return 'That doesn’t look like a HarnessSync phone link. Copy it again from More > Phone App.';
    try {
      const result = await sync(connection, []);
      token.current = connection.token;
      await saveToken(connection.token);
      await update({
        mode: 'live', server: connection.server, snapshot: result.snapshot, queue: [],
        lastSyncAt: new Date().toISOString(),
      });
      setSyncState({ busy: false, error: null, needsReconnect: false });
      return null;
    } catch (error) {
      if (error instanceof AuthError) return 'That link has expired or was turned off. Make a new one in More > Phone App.';
      return error instanceof Error ? error.message : 'Couldn’t connect.';
    }
  }, [update]);

  const exploreSample = useCallback(async () => {
    await update({ ...EMPTY, mode: 'sample', snapshot: sampleSnapshot(localDate()) });
  }, [update]);

  const disconnect = useCallback(async () => {
    token.current = null;
    await clearAll();
    latest.current = EMPTY;
    setSaved(EMPTY);
    setSyncState({ busy: false, error: null, needsReconnect: false });
  }, []);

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
    await update({ ...state, queue: [...state.queue, { id: Crypto.randomUUID(), entry, queuedAt: new Date().toISOString() }] });
    syncNow();
    return null;
  }, [syncNow, update]);

  const dropQueued = useCallback(async (id: string) => {
    await update({ ...latest.current, queue: latest.current.queue.filter((q) => q.id !== id) });
  }, [update]);

  const value = useMemo<Store>(() => {
    const shown = withQueued(saved.snapshot?.climbs ?? [], saved.snapshot?.projects ?? [], saved.queue);
    return {
      ...saved, ready, sync: syncState, climbs: shown.climbs, projects: shown.projects,
      connect, exploreSample, disconnect, logClimb, syncNow, dropQueued,
    };
  }, [saved, ready, syncState, connect, exploreSample, disconnect, logClimb, syncNow, dropQueued]);

  return <Context.Provider value={value}>{children}</Context.Provider>;
}

function withoutStatus(entry: Entry) {
  const { status: _status, ...rest } = entry;
  return rest;
}

export function useHarness(): Store {
  const store = useContext(Context);
  if (!store) throw new Error('useHarness must be used inside HarnessProvider');
  return store;
}
