// Google and Apple sign-in on the phone. Each one gets a signed token from
// Google or Apple, and the HarnessSync server checks it (identity.py) before
// handing out its own token. Nothing here is trusted on its own.
//
// Google needs client IDs at build time (see app.config.js); without them,
// or inside Expo Go, the Google button is simply not shown.

import * as AppleAuthentication from 'expo-apple-authentication';
import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';

/** Thrown when the person closed the Google or Apple sheet. Not an error to show. */
export class Cancelled extends Error {}

type Extra = { googleWebClientId?: string; googleIosClientId?: string };
const extra = (Constants.expoConfig?.extra ?? {}) as Extra;

export function googleConfigured(): boolean {
  if (Platform.OS === 'web' || !extra.googleWebClientId) return false;
  return Platform.OS !== 'ios' || Boolean(extra.googleIosClientId);
}

export async function appleAvailable(): Promise<boolean> {
  if (Platform.OS !== 'ios') return false;
  try {
    return await AppleAuthentication.isAvailableAsync();
  } catch {
    return false;
  }
}

/** Opens Google's account picker and returns its ID token. */
export async function googleIdToken(): Promise<string> {
  let google: typeof import('@react-native-google-signin/google-signin');
  try {
    // Loaded only when pressed: the native part isn't in Expo Go.
    google = await import('@react-native-google-signin/google-signin');
  } catch {
    throw new Error('Google sign-in needs the installed HarnessSync app. Use email for now.');
  }
  const { GoogleSignin, isErrorWithCode, statusCodes } = google;
  GoogleSignin.configure({ webClientId: extra.googleWebClientId, iosClientId: extra.googleIosClientId || undefined });
  try {
    if (Platform.OS === 'android') await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    // Always show the account picker, so a shared phone doesn't reuse the last account.
    await GoogleSignin.signOut().catch(() => null);
    const response = await GoogleSignin.signIn();
    if (response.type !== 'success') throw new Cancelled();
    if (!response.data.idToken) throw new Error('Google didn’t send a sign-in. Try again.');
    return response.data.idToken;
  } catch (error) {
    if (error instanceof Cancelled) throw error;
    if (isErrorWithCode(error)) {
      if (error.code === statusCodes.SIGN_IN_CANCELLED) throw new Cancelled();
      if (error.code === statusCodes.IN_PROGRESS) throw new Cancelled();
      if (error.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
        throw new Error('Google sign-in needs Google Play services on this phone. Use email instead.');
      }
    }
    throw new Error('Google sign-in didn’t work. Try again, or use email.');
  }
}

export type AppleResult = { identityToken: string; nonce: string; givenName: string };

/**
 * Shows the Sign in with Apple sheet. Apple gets the SHA-256 of a fresh random
 * nonce; the server gets the nonce itself and checks it matches the token.
 */
export async function appleSignIn(): Promise<AppleResult> {
  const nonce = Crypto.randomUUID() + Crypto.randomUUID();
  const hashed = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonce);
  try {
    const credential = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
      nonce: hashed,
    });
    if (!credential.identityToken) throw new Error('Apple didn’t send a sign-in. Try again.');
    return { identityToken: credential.identityToken, nonce, givenName: credential.fullName?.givenName ?? '' };
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && (error as { code: unknown }).code === 'ERR_REQUEST_CANCELED') {
      throw new Cancelled();
    }
    if (error instanceof Error && error.message.startsWith('Apple didn’t')) throw error;
    throw new Error('Sign in with Apple didn’t work. Try again, or use email.');
  }
}
