import { isRealSupabaseClient } from '@appsurvey/shared';
import { getInstallationId } from '../data/deviceReport';
import { isDemoModeEnabled } from '../data/demoMode';
import { newId, nowIso } from '../data/db';
import { checkConnectivity, supabaseClient } from '../services/authService';
import { useAuthStore } from '../stores/useAuthStore';
import { currentGeneration, eraseFieldCases, holdsFieldCases, isLocked, openFieldStore, publishFieldCases, useFieldCases } from './device';
import { followsCases } from './roles';
import type { SaveResult } from './store';
import { runFieldSync, type FieldTransport, type PullReply, type SubmitReply, type SyncReport } from './sync';
import type { EntryContent } from './types';

/**
 * Child-protection cases given to the signed-in person: read and written on the phone, sent as soon as
 * the network is back (server: migration 030). Nothing goes through the general sync queue, its
 * activity log or its error messages.
 */
const ANSWER_TIMEOUT_MS = 30_000;
/** Without anything to send, the list is asked for at most this often; a screen can ask at once. */
const PULL_EVERY_MS = 5 * 60_000;

/** Account that follows cases, or null (other role, demonstration, nobody signed in). */
async function followingAccount(): Promise<string | null> {
  const { user, userRole } = useAuthStore.getState();
  return user?.id && user.id !== 'local-account' && followsCases(userRole) && !(await isDemoModeEnabled()) ? user.id : null;
}

async function rpc<T>(name: string, params: Record<string, unknown>): Promise<T> {
  if (!isRealSupabaseClient(supabaseClient)) throw new TypeError('no server');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ANSWER_TIMEOUT_MS);
  try {
    const { data, error } = await supabaseClient.rpc(name, params).abortSignal(controller.signal);
    if (error) throw error;
    // Something else answered (a captive portal): not a word of the server.
    if (!data || typeof data !== 'object' || typeof (data as { status?: unknown }).status !== 'string') throw new TypeError('unreadable answer');
    return data as T;
  } finally {
    clearTimeout(timer);
  }
}
const server: FieldTransport = {
  submit: async (e) =>
    rpc<SubmitReply>('web_protection_field_submit', {
      p_installation: await getInstallationId(), p_key: e.key, p_case: e.caseId, p_version: e.baseVersion, p_type: e.type, p_item: e.itemId, p_data: e.data, p_recorded_at: e.createdAt,
    }),
  pull: async (known) => rpc<PullReply>('web_protection_field_pull', { p_installation: await getInstallationId(), p_known: known }),
};

let running: Promise<SyncReport | null> | null = null;
let lastPull = 0;
/** Account and erasure the last download belongs to: after a new sign-in, download at once. */
let pulledFor = '';
let checkedRole = '';

/** The role changed on the server and the account no longer follows cases: they leave this phone. */
async function eraseIfRoleLost(): Promise<void> {
  const { user, userRole } = useAuthStore.getState();
  if (!user?.id || !userRole || checkedRole === `${user.id}|${userRole}`) return;
  if (!followsCases(userRole) && (await holdsFieldCases(user.id))) {
    await eraseFieldCases({ kind: 'ROLE_RETIRE', unsent: useFieldCases.getState().entries.length });
  }
  checkedRole = `${user.id}|${userRole}`;
}

async function syncOnce(accountId: string, pull: boolean): Promise<SyncReport | null> {
  const at = currentGeneration();
  const store = await openFieldStore(accountId);
  useFieldCases.setState({ syncing: true });
  try {
    // Checked first: an entry that never left the phone can still be corrected.
    if (!(await checkConnectivity(3000).catch(() => false))) {
      if (at === currentGeneration()) useFieldCases.setState({ outcome: 'RESEAU' });
      await publishFieldCases(store);
      return null;
    }
    const report = await runFieldSync(store, server, nowIso, { pull });
    if (at !== currentGeneration()) return null;
    if (report.outcome === 'EFFACER' || report.outcome === 'ROLE_RETIRE') {
      const unsent = await store.unsentCount();
      await eraseFieldCases({ kind: report.outcome === 'EFFACER' ? 'APPAREIL_OUBLIE' : 'ROLE_RETIRE', unsent });
      return report;
    }
    if (report.outcome === 'OK' && pull) lastPull = Date.now();
    useFieldCases.setState({ outcome: report.outcome });
    await publishFieldCases(store);
    return report;
  } finally {
    if (at === currentGeneration()) useFieldCases.setState({ syncing: false });
  }
}

/** Sends what is waiting, then downloads. Never throws: null when nothing could be done here. */
export async function syncFieldCases(options: { force?: boolean } = {}): Promise<SyncReport | null> {
  if (running) {
    const report = await running;
    if (!options.force) return report;
    // A quiet attempt may have ended without downloading anything.
    if (running) return running;
  }
  const attempt = (async () => {
    await eraseIfRoleLost();
    const accountId = await followingAccount();
    if (!accountId || isLocked()) return null;
    const pulling = `${accountId}|${currentGeneration()}`;
    if (pulling !== pulledFor) {
      pulledFor = pulling;
      lastPull = 0;
    }
    const waiting = useFieldCases.getState().entries.some((e) => e.status === 'A_ENVOYER' || e.status === 'EN_ENVOI');
    const pull = options.force === true || Date.now() - lastPull > PULL_EVERY_MS;
    return pull || waiting ? syncOnce(accountId, pull) : null;
  })().catch(() => {
    // The error itself could quote what was written: only the operation is named.
    console.warn('[protectionCases] Sync failed.');
    return null;
  });
  running = attempt;
  try {
    return await attempt;
  } finally {
    if (running === attempt) running = null;
  }
}

/** Reads the file for the screens, network or not. */
export async function loadFieldCases(): Promise<void> {
  const accountId = await followingAccount();
  // Erased: the notice on screen already says why, and what to do.
  if (!accountId || isLocked()) return;
  try {
    await publishFieldCases(await openFieldStore(accountId));
  } catch {
    if (!useFieldCases.getState().unavailable) useFieldCases.setState({ ready: true, unavailable: 'Les dossiers enregistrés sur ce téléphone n’ont pas pu être ouverts. Fermez puis rouvrez l’application.' });
  }
}

type Write = { key: string; caseId: string; readVersion: number; content: EntryContent; replaces?: string };
export const newEntryKey = newId;

async function change<T>(task: (store: Awaited<ReturnType<typeof openFieldStore>>) => Promise<T>): Promise<T> {
  const accountId = await followingAccount();
  if (!accountId) throw new Error('Reconnectez-vous pour travailler sur les dossiers.');
  const store = await openFieldStore(accountId);
  const result = await task(store);
  await publishFieldCases(store);
  return result;
}
/** Kept on the phone first; sent at once when there is network. */
export async function saveFieldEntry(input: Write): Promise<SaveResult> {
  const result = await change((store) => store.save({ ...input, now: nowIso() }));
  if (result === 'OK') void syncFieldCases();
  return result;
}
export async function keepFieldEntry(key: string, readVersion: number): Promise<SaveResult> {
  const result = await change((store) => store.keep(key, readVersion));
  if (result === 'OK') void syncFieldCases();
  return result;
}
export const discardFieldEntry = (key: string): Promise<boolean> => change((store) => store.discard(key));

/** Entries that signing out would lose. */
export async function unsentFieldEntries(): Promise<number> {
  try {
    const accountId = await followingAccount();
    if (!accountId || !(await holdsFieldCases(accountId))) return 0;
    return await (await openFieldStore(accountId)).unsentCount();
  } catch {
    return useFieldCases.getState().entries.length;
  }
}
