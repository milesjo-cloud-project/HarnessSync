// Where the phone keeps things. The sign-in token goes in the phone's secure
// keychain; climbs and the sync queue go in ordinary app storage.

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import type { QueuedChange, Snapshot } from './types';

const TOKEN_KEY = 'harnesssync.deviceToken';
const STATE_KEY = 'harnesssync.v1';

export type Mode = 'none' | 'live' | 'sample';

export type Saved = {
  mode: Mode;
  server: string | null;
  snapshot: Snapshot | null;
  queue: QueuedChange[]; // climbs saved by an earlier build have no type and count as climbs
  lastSyncAt: string | null;
};

export const EMPTY: Saved = { mode: 'none', server: null, snapshot: null, queue: [], lastSyncAt: null };

// The web build is for previews only; browsers have no keychain.
const web = Platform.OS === 'web';

export async function loadToken(): Promise<string | null> {
  if (web) return globalThis.localStorage?.getItem(TOKEN_KEY) ?? null;
  return SecureStore.getItemAsync(TOKEN_KEY);
}

export async function saveToken(token: string | null): Promise<void> {
  if (web) {
    if (token) globalThis.localStorage?.setItem(TOKEN_KEY, token);
    else globalThis.localStorage?.removeItem(TOKEN_KEY);
    return;
  }
  if (token) await SecureStore.setItemAsync(TOKEN_KEY, token);
  else await SecureStore.deleteItemAsync(TOKEN_KEY);
}

export async function loadState(): Promise<Saved> {
  try {
    const text = await AsyncStorage.getItem(STATE_KEY);
    return text ? { ...EMPTY, ...JSON.parse(text) } : EMPTY;
  } catch {
    return EMPTY;
  }
}

export async function saveState(state: Saved): Promise<void> {
  await AsyncStorage.setItem(STATE_KEY, JSON.stringify(state));
}

export async function clearAll(): Promise<void> {
  await saveToken(null);
  await AsyncStorage.removeItem(STATE_KEY);
}
