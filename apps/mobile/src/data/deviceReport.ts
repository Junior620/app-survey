import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { isRealSupabaseClient } from '@appsurvey/shared';
import { supabaseClient } from '../services/authService';
import { newId } from './db';
import { installedBuild, runningVersion } from '../updates/appVersion';
import { countPendingOutbox } from './repositories/outboxRepository';
import { useFieldCases } from '../protectionCases/device';

/**
 * Tells the server which phone the app runs on (migration 023, device_report), so the
 * administrator sees the phones in use on the web portal: model, Android and app versions,
 * entries waiting to be sent, last sync. The installation id is random, created once and kept
 * on the phone; it says nothing about the person. Best effort: any failure is ignored (offline,
 * server without migration 023) and never blocks the sync.
 */
const INSTALLATION_KEY = 'scpb_installation_id_v1';
/** A plain « online » report at most every 10 minutes; a sync is always reported. */
const MIN_INTERVAL_MS = 10 * 60 * 1000;

let installationId: string | null = null;
let lastReportAt = 0;

export async function getInstallationId(): Promise<string> {
  if (installationId) return installationId;
  let stored: string | null = null;
  try {
    stored = await SecureStore.getItemAsync(INSTALLATION_KEY);
  } catch {
    stored = null;
  }
  if (!stored || !/^[A-Za-z0-9-]{8,64}$/.test(stored)) {
    stored = newId();
    try {
      await SecureStore.setItemAsync(INSTALLATION_KEY, stored);
    } catch {
      /* Kept in memory for this run; a new id is made at the next start if storing fails. */
    }
  }
  installationId = stored;
  return stored;
}

type AndroidConstants = { Brand?: string; Model?: string; Manufacturer?: string };

export function deviceInfo(): Record<string, string | null> {
  const constants = (Platform.constants ?? {}) as AndroidConstants;
  return {
    platform: Platform.OS,
    osVersion: Platform.Version == null ? null : String(Platform.Version),
    brand: constants.Brand ?? constants.Manufacturer ?? null,
    model: constants.Model ?? Constants.deviceName ?? null,
    appVersion: runningVersion(),
    buildNumber: installedBuild(),
  };
}

export async function reportDevice(accountId: string, options: { synced?: boolean } = {}): Promise<void> {
  if (!accountId || accountId === 'local-account') return;
  if (!isRealSupabaseClient(supabaseClient)) return;
  const synced = options.synced === true;
  if (!synced && Date.now() - lastReportAt < MIN_INTERVAL_MS) return;
  try {
    // A number only: an administrator sees that forgetting this phone would lose something.
    const pendingCount = (await countPendingOutbox(accountId).catch(() => 0)) + useFieldCases.getState().entries.length;
    const { error } = await supabaseClient.rpc('device_report', {
      p_installation_id: await getInstallationId(),
      p_info: { ...deviceInfo(), pendingCount },
      p_synced: synced,
    });
    if (!error) lastReportAt = Date.now();
  } catch {
    /* Best effort: retried at the next sync or the next online check. */
  }
}
