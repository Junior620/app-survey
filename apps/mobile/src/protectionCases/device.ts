import * as SQLite from 'expo-sqlite';
import { Platform } from 'react-native';
import { create } from 'zustand';
import { keyPragma } from '../data/dbEncryption';
import { expoCipherHost } from '../data/dbEncryptionHost';
import { createSerializedDatabase } from '../data/sqliteQueue';
import { protectionVaultMarks } from '../services/secureStore';
import { FieldStore, type FieldDb } from './store';
import type { SyncOutcome } from './sync';
import type { FieldCase, FieldEntry } from './types';
import { eraseVault, finishErasure, openVault, PROTECTION_DB, VaultUnavailable } from './vault';

/**
 * The encrypted file on this phone, and what the screens show of it. Knows nothing of the session: the
 * sign-in and sign-out code (useAuthStore) calls it, service.ts fills it.
 * Messages of the console name an operation, never a case, a child or an entry.
 */
export type FieldNotice =
  /** The phone had lost its key: the file could not be read any more. */
  | { kind: 'CLE_PERDUE' }
  /** An administrator forgot this phone. */
  | { kind: 'APPAREIL_OUBLIE'; unsent: number }
  | { kind: 'ROLE_RETIRE'; unsent: number };

type FieldCasesState = {
  /** false: nothing has been read yet for the signed-in account. */
  ready: boolean;
  unavailable: string | null;
  cases: FieldCase[];
  entries: FieldEntry[];
  lastPullAt: string | null;
  syncing: boolean;
  outcome: SyncOutcome | null;
  notice: FieldNotice | null;
};
const EMPTY: FieldCasesState = { ready: false, unavailable: null, cases: [], entries: [], lastPullAt: null, syncing: false, outcome: null, notice: null };
export const useFieldCases = create<FieldCasesState>(() => EMPTY);

type Opened = { accountId: string; store: FieldStore; close: () => Promise<void> };
let opening: { accountId: string; result: Promise<Opened> } | null = null;
/** Grows at each erasure: whatever was under way before it must not write or show anything after. */
let generation = 0;
export const currentGeneration = () => generation;
/** After an erasure nothing is stored again before a new sign-in, or a restart of the app. */
let locked = false;
export const isLocked = () => locked;
/** Erasure under way: opening waits for its end. */
let erasing: Promise<unknown> = Promise.resolve();

async function openFile(accountId: string): Promise<Opened> {
  if (Platform.OS === 'web') throw new VaultUnavailable();
  const at = generation;
  await erasing;
  if (locked) throw new Error('Reconnectez-vous pour travailler sur les dossiers.');
  const { keyHex, lost } = await openVault(expoCipherHost, protectionVaultMarks, accountId);
  const raw = await SQLite.openDatabaseAsync(PROTECTION_DB, { useNewConnection: true });
  try {
    // First statement of the connection, before anything reads the file.
    await raw.execAsync(keyPragma(keyHex));
    const db = createSerializedDatabase(raw);
    const store = await FieldStore.open(db as unknown as FieldDb);
    if (at !== generation) throw new Error('Dossiers effacés pendant l’ouverture.');
    if (lost) useFieldCases.setState({ notice: { kind: 'CLE_PERDUE' } });
    // Through the queue: a statement under way ends first, the next ones fail.
    return { accountId, store, close: () => db.closeAsync() };
  } catch (error) {
    await raw.closeAsync().catch(() => undefined);
    throw error;
  }
}

export async function openFieldStore(accountId: string): Promise<FieldStore> {
  if (opening && opening.accountId !== accountId) await closeFile();
  if (!opening) {
    const mine = { accountId, result: openFile(accountId) };
    opening = mine;
    mine.result.catch((error: unknown) => {
      if (opening === mine) opening = null;
      if (error instanceof VaultUnavailable) useFieldCases.setState({ ready: true, unavailable: error.message });
    });
  }
  return (await opening.result).store;
}

async function closeFile(): Promise<void> {
  const last = opening;
  opening = null;
  try {
    await (await last?.result)?.close();
  } catch {
    /* Never opened, or already closed. */
  }
}

/** What the screens show, read again from the file. */
export async function publishFieldCases(store: FieldStore): Promise<void> {
  const at = generation;
  const cases = await store.cases();
  const entries = await store.entries();
  const lastPullAt = await store.lastPullAt();
  if (at === generation) useFieldCases.setState({ ready: true, cases, entries, lastPullAt });
}

/**
 * Sign-out, forgotten phone, role taken away. false: the phone could not finish; the file is already
 * unreadable or marked, and finishFieldErasure ends the work at the next start.
 */
export function eraseFieldCases(notice: FieldNotice | null = null): Promise<boolean> {
  generation += 1;
  locked = true;
  useFieldCases.setState({ ...EMPTY, ready: notice !== null, notice });
  const work = (async () => {
    await closeFile();
    if (Platform.OS === 'web') return true;
    const never = (await protectionVaultMarks.owner.get()) === null && !(await expoCipherHost.exists(PROTECTION_DB));
    if (!never) await eraseVault(expoCipherHost, protectionVaultMarks);
    return true;
  })().catch(() => {
    console.warn('[protectionCases] Erasure not finished; retried at the next start.');
    return false;
  });
  erasing = work;
  return work;
}

export function finishFieldErasure(): void {
  if (Platform.OS === 'web') return;
  erasing = finishErasure(expoCipherHost, protectionVaultMarks).catch(() => {
    console.warn('[protectionCases] Erasure not finished; retried at the next start.');
  });
}

/** Another person signs in: the cases of the previous one leave the phone before anything is shown. */
export async function claimFieldCases(accountId: string): Promise<void> {
  if (Platform.OS === 'web') return;
  const owner = await protectionVaultMarks.owner.get().catch(() => null);
  if (owner !== null && owner !== accountId) await eraseFieldCases();
  useFieldCases.setState({ notice: null });
  locked = false;
}

/** Has this phone kept cases for this account? Avoids creating a file only to count zero. */
export const holdsFieldCases = async (accountId: string): Promise<boolean> =>
  Platform.OS !== 'web' && (await protectionVaultMarks.owner.get().catch(() => null)) === accountId;
