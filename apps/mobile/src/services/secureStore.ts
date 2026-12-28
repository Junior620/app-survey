import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { StoredSession } from '@appsurvey/shared';

const SESSION_KEY = 'afrexia_auth_session_v1';
const ONBOARDING_KEY = 'afrexia_onboarding_completed_v1';

// In-memory fallback for platforms where SecureStore might not be available or fails
const memoryStorage = new Map<string, string>();

/**
 * The Android keystore can be slow right after the phone starts. Giving up too early would read
 * « no session » and send the user back to the login page, so this waits several seconds.
 */
const SECURE_STORE_TIMEOUT_MS = 6000;

const withTimeout = <T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> => {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      console.warn(`[SecureStore] Operation timed out after ${ms}ms, using memory fallback`);
      resolve(fallback);
    }, ms);

    promise
      .then((res) => {
        clearTimeout(timer);
        resolve(res);
      })
      .catch((err) => {
        clearTimeout(timer);
        console.warn('[SecureStore] Operation failed:', err);
        resolve(fallback);
      });
  });
};

export const getSecureItem = async (key: string): Promise<string | null> => {
  if (Platform.OS === 'web') {
    return memoryStorage.get(key) || null;
  }
  const memValue = memoryStorage.get(key) || null;
  return withTimeout(SecureStore.getItemAsync(key), SECURE_STORE_TIMEOUT_MS, memValue);
};

export const setSecureItem = async (key: string, value: string): Promise<void> => {
  memoryStorage.set(key, value);
  if (Platform.OS !== 'web') {
    await withTimeout(SecureStore.setItemAsync(key, value), SECURE_STORE_TIMEOUT_MS, undefined);
  }
};

export const removeSecureItem = async (key: string): Promise<void> => {
  memoryStorage.delete(key);
  if (Platform.OS !== 'web') {
    await withTimeout(SecureStore.deleteItemAsync(key), SECURE_STORE_TIMEOUT_MS, undefined);
  }
};

export const secureStorageAdapter = {
  getItem: getSecureItem,
  setItem: setSecureItem,
  removeItem: removeSecureItem,
};

const DB_KEY = 'scpb_sqlcipher_key_v1';
const DB_KEY_OPTIONS: SecureStore.SecureStoreOptions = {
  // Background sync may open the database while the screen is locked.
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

/**
 * SQLCipher key storage. Deliberately bypasses the timeout and memory fallback
 * above: answering "no key" when the keystore is merely slow would make the app
 * generate a new key and lose access to the encrypted database.
 */
export const databaseKeyStore = {
  get: (): Promise<string | null> => SecureStore.getItemAsync(DB_KEY, DB_KEY_OPTIONS),
  set: (value: string): Promise<void> => SecureStore.setItemAsync(DB_KEY, value, DB_KEY_OPTIONS),
};

const strictItem = (name: string) => ({
  get: (): Promise<string | null> => SecureStore.getItemAsync(name, DB_KEY_OPTIONS),
  set: (value: string): Promise<void> => SecureStore.setItemAsync(name, value, DB_KEY_OPTIONS),
  remove: (): Promise<void> => SecureStore.deleteItemAsync(name, DB_KEY_OPTIONS),
});

/**
 * Key and owner of the child-protection file (src/protectionCases/vault.ts). A key of its own: it is
 * deleted at sign-out, which makes that file unreadable at once. Same strict rule as above.
 */
export const protectionVaultMarks = {
  key: strictItem('scpb_protection_key_v1'),
  owner: strictItem('scpb_protection_owner_v1'),
};

export const saveStoredSession = async (session: StoredSession): Promise<void> => {
  await setSecureItem(SESSION_KEY, JSON.stringify(session));
};

export const getStoredSession = async (): Promise<StoredSession | null> => {
  const json = await getSecureItem(SESSION_KEY);
  if (!json) return null;
  try {
    return JSON.parse(json) as StoredSession;
  } catch (e) {
    console.error('Failed to parse stored session:', e);
    return null;
  }
};

export const clearStoredSession = async (): Promise<void> => {
  await removeSecureItem(SESSION_KEY);
};

export const setOnboardingStatus = async (completed: boolean): Promise<void> => {
  await setSecureItem(ONBOARDING_KEY, completed ? 'true' : 'false');
};

export const getOnboardingStatus = async (): Promise<boolean> => {
  const val = await getSecureItem(ONBOARDING_KEY);
  return val === 'true';
};
