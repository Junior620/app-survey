import { checkConnectivity } from '../services/authService';
import { useAuthStore } from '../stores/useAuthStore';
import { useSyncStatusStore } from '../stores/useSyncStatusStore';
import { isDemoModeEnabled } from './demoMode';
import { getDatabase } from './db';
import {
  canAttemptRemoteSync,
  hasRemoteSession,
  resolveCooperativeId,
  runFullSync,
  runPullOnly,
} from './syncService';
import { listUnresolvedConflicts } from './syncConflicts';
import { setOutboxSyncListener } from './syncSignal';
import { reportDevice } from './deviceReport';
import { refreshSyncReminders } from '../reminders/syncReminders';
import { syncFieldCases } from '../protectionCases/service';

/**
 * Agents send their work only with the « Synchroniser » button, after reviewing it on the Synchro
 * page (it also serves as their day report). In the background they only receive the colleagues'
 * changes; local edits still waiting are protected by the pull. The administrator keeps sending
 * automatically (campaigns, settings).
 */
export function sendsOnlyByHand(): boolean {
  const { userRole, profile } = useAuthStore.getState();
  return (userRole || profile?.role) !== 'ADMIN';
}

setOutboxSyncListener((accountId) => {
  if (sendsOnlyByHand()) {
    void refreshUiCounts(accountId).catch(() => undefined);
    return;
  }
  requestAutoSync(accountId);
});

const DEBOUNCE_MS = 1200;
const CONNECTIVITY_POLL_MS = 30_000;

let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let inFlight = false;
let rerunAfter = false;
let pendingAccountId: string | null = null;

/** Another account on the same phone: the previous one's messages and dates are not its own. */
function followAccount(accountId: string): void {
  if (pendingAccountId && pendingAccountId !== accountId) useSyncStatusStore.getState().reset();
  pendingAccountId = accountId;
}

async function countPending(accountId: string): Promise<number> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ c: number }>(
    `SELECT COUNT(*) as c FROM (
       SELECT DISTINCT entity_type, entity_id FROM sync_outbox WHERE account_id = ? AND transfer_status = 'pending'
     )`,
    [accountId]
  );
  return row?.c ?? 0;
}

async function countOutboxErrors(accountId: string): Promise<number> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ c: number }>(
    `SELECT COUNT(*) as c FROM sync_outbox
     WHERE account_id = ? AND (
       (transfer_status = 'pending' AND last_error IS NOT NULL) OR transfer_status = 'blocked'
     )`,
    [accountId]
  );
  return row?.c ?? 0;
}

async function refreshUiCounts(accountId: string): Promise<number> {
  const pending = await countPending(accountId);
  const errorCount = await countOutboxErrors(accountId);
  const conflicts = await listUnresolvedConflicts(accountId);
  useSyncStatusStore.getState().setCounts({
    pendingCount: pending,
    errorCount,
    conflictCount: conflicts.length,
  });
  void refreshSyncReminders(accountId, pending);
  return pending;
}

/**
 * Schedule a background sync when the device is online: push then pull for the administrator,
 * pull only for agents (see sendsOnlyByHand).
 * Debounced so a multi-row transaction only triggers one attempt.
 */
export function requestAutoSync(accountId: string): void {
  if (!accountId || accountId === 'local-account') return;
  followAccount(accountId);
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    void flushAutoSync();
  }, DEBOUNCE_MS);
}

/** Start periodic connectivity refresh + auto-sync while the app is in foreground. */
export function startAutoSyncPolling(accountId: string): () => void {
  if (!accountId || accountId === 'local-account') return () => undefined;
  followAccount(accountId);
  stopAutoSyncPolling();
  void flushAutoSync();
  pollTimer = setInterval(() => {
    void flushAutoSync();
  }, CONNECTIVITY_POLL_MS);
  return () => stopAutoSyncPolling();
}

export function stopAutoSyncPolling(): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

async function flushAutoSync(): Promise<void> {
  if (inFlight) {
    rerunAfter = true;
    return;
  }

  const accountId = pendingAccountId;
  if (!accountId) return;

  inFlight = true;
  rerunAfter = false;
  const syncUi = useSyncStatusStore.getState();

  try {
    if (await isDemoModeEnabled()) {
      await refreshUiCounts(accountId);
      return;
    }

    const online = await checkConnectivity(2000).catch(() => false);
    useAuthStore.setState({ isOffline: !online });

    if (!online) {
      await refreshUiCounts(accountId);
      if (!sendsOnlyByHand()) syncUi.markSkippedOffline();
      return;
    }

    // Supabase keeps its own session even when "remember me" is off.
    if (!canAttemptRemoteSync(await hasRemoteSession())) {
      await refreshUiCounts(accountId);
      return;
    }

    // Child-protection cases have their own file and their own sending, for every role that follows
    // them: a child in danger does not wait for the « Synchroniser » button. Never throws.
    await syncFieldCases();

    const coop = resolveCooperativeId(useAuthStore.getState().profile?.cooperativeId);
    if (sendsOnlyByHand()) {
      // Receive only, quietly: the Synchro page keeps showing the work waiting to be sent.
      await runPullOnly(accountId, coop);
      await refreshUiCounts(accountId);
      await reportDevice(accountId);
      return;
    }

    syncUi.markSyncing();
    const result = await runFullSync(accountId, coop);
    const pendingAfter = await refreshUiCounts(accountId);
    useSyncStatusStore.getState().markResult(result, pendingAfter);

    if (result.push.acked > 0 || result.pull.applied > 0) {
      useAuthStore.setState({ lastSyncAt: new Date().toISOString() });
    }
    await reportDevice(accountId, { synced: result.push.failed === 0 && result.pull.errors.length === 0 });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    useSyncStatusStore.getState().markError(msg);
    try {
      await refreshUiCounts(accountId);
    } catch {
      /* ignore */
    }
  } finally {
    inFlight = false;
    if (rerunAfter) {
      rerunAfter = false;
      void flushAutoSync();
    }
  }
}

export { refreshUiCounts };
