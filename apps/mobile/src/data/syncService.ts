import type { SyncServiceState, TransferStatus } from '@appsurvey/shared';
import { isRealSupabaseClient } from '@appsurvey/shared';
import * as FileSystem from 'expo-file-system/legacy';
import { getDatabase, nowIso } from './db';
import { supabaseClient } from '../services/authService';
import { retryPendingProtection } from '../protection/protectionRepository';
import { getSupabaseAnonKey, getSupabaseUrl, isSupabaseConfigured } from '../services/supabaseConfig';
import { getStoredSession } from '../services/secureStore';
import { absolutePathFor } from './repositories/attachmentsRepository';
import {
  ATTACHMENTS_BUCKET,
  DEFAULT_COOPERATIVE_ID,
  MIRROR_TABLE_BY_ENTITY,
} from './syncConstants';
import { pullRemoteChanges, resolveConflict, type PullResult } from './syncPull';
import { listUnresolvedConflicts, upsertOpenConflict } from './syncConflicts';
import { isOutboxRowDue } from './outboxBackoff';
import { withoutConsentPhones } from '../survey/consentPolicy';
import { activitySummary, type ActivityContext } from './activityLabels';
import { reportDevice } from './deviceReport';

const PUSH_BATCH_SIZE = 50;
/** Supabase's own session, which also exists when "remember me" is off. */
export async function hasRemoteSession(): Promise<boolean> {
  if (!isRealSupabaseClient(supabaseClient)) return false;
  try {
    const { data } = await requireClient().auth.getSession();
    return !!data.session;
  } catch {
    return false;
  }
}

/**
 * Honest remote service state.
 * available only when Supabase env is set AND a session exists.
 */
export function getRemoteServiceState(hasSession?: boolean): SyncServiceState {
  if (!isSupabaseConfigured()) {
    return {
      availability: 'not_configured',
      message:
        'Aucun serveur de synchronisation n’est configuré. Les modifications restent en file locale.',
      lastAckAt: null,
    };
  }

  if (hasSession !== true) {
    return {
      availability: 'unavailable',
      message: 'Connectez-vous pour synchroniser la file locale vers Supabase.',
      lastAckAt: null,
    };
  }

  return {
    availability: 'available',
    message: 'Serveur Supabase configuré. Push et pull disponibles pour votre organisation.',
    lastAckAt: null,
  };
}

export function canAttemptRemoteSync(hasSession?: boolean): boolean {
  return getRemoteServiceState(hasSession).availability === 'available';
}

export function resolveCooperativeId(
  cooperativeId?: string | null
): string {
  const trimmed = cooperativeId?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : DEFAULT_COOPERATIVE_ID;
}

type OutboxRow = {
  id: string;
  account_id: string;
  entity_type: string;
  entity_id: string;
  operation: string;
  payload_json: string;
  revision: number;
  attempt_count: number;
  last_error: string | null;
  updated_at: string;
  created_at?: string;
};

class StaleRevisionError extends Error {}

function requireClient() {
  if (!isRealSupabaseClient(supabaseClient)) {
    throw new Error('Client Supabase non configuré.');
  }
  return supabaseClient as unknown as import('@supabase/supabase-js').SupabaseClient;
}

async function markOutbox(
  id: string,
  status: TransferStatus,
  lastError: string | null,
  attemptCount: number
): Promise<void> {
  const db = await getDatabase();
  const ts = nowIso();
  await db.runAsync(
    `UPDATE sync_outbox SET transfer_status = ?, last_error = ?, updated_at = ?, attempt_count = ?
     WHERE id = ?`,
    [status, lastError, ts, attemptCount, id]
  );
}

function parsePayload(raw: string): Record<string, unknown> {
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {};
  }
}

async function uploadAttachmentBlob(params: {
  cooperativeId: string;
  accountId: string;
  attachmentId: string;
  relativePath: string;
  mimeType?: string | null;
}): Promise<string> {
  const client = requireClient();
  const localPath = absolutePathFor(params.relativePath);
  const info = await FileSystem.getInfoAsync(localPath);
  if (!info.exists) {
    throw new Error('Fichier local introuvable pour la pièce jointe.');
  }
  const ext = params.relativePath.includes('.')
    ? params.relativePath.slice(params.relativePath.lastIndexOf('.'))
    : '.bin';
  const storagePath = `${params.cooperativeId}/${params.accountId}/${params.attachmentId}${ext}`;
  const contentType = resolveAttachmentContentType(params.mimeType, params.relativePath, null);
  const baseUrl = getSupabaseUrl()?.replace(/\/$/, '');
  const anonKey = getSupabaseAnonKey();
  if (!baseUrl || !anonKey) throw new Error('Client Supabase non configuré.');
  const { data: sessionData, error: sessionError } = await client.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (sessionError || !accessToken) {
    throw new Error('Session expirée. Reconnectez-vous pour envoyer les pièces jointes.');
  }
  const endpoint = `${baseUrl}/storage/v1/object/${ATTACHMENTS_BUCKET}/${storagePath}`;
  const result = await FileSystem.uploadAsync(endpoint, localPath, {
    httpMethod: 'POST',
    uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      apikey: anonKey,
      'Content-Type': contentType,
      'x-upsert': 'true',
    },
  });
  if (result.status < 200 || result.status >= 300) {
    throw new Error(storageErrorMessage(result.body, result.status));
  }
  return storagePath;
}

function storageErrorMessage(body: string, status: number): string {
  try {
    const parsed = JSON.parse(body) as { message?: string; error?: string };
    const message = parsed.message || parsed.error;
    if (message) return message;
  } catch {
    // The storage API sometimes returns plain text.
  }
  const text = body.trim();
  return text || `Upload Storage impossible (${status}).`;
}

/** Map Android/local quirks (often text/plain) to a Storage-allowed type. */
function resolveAttachmentContentType(
  declared: string | null | undefined,
  relativePath: string,
  blobType?: string | null
): string {
  const allowed = new Set([
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/pdf',
    'text/plain',
    'application/octet-stream',
  ]);
  const fromExt = (() => {
    const lower = relativePath.toLowerCase();
    if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
    if (lower.endsWith('.png')) return 'image/png';
    if (lower.endsWith('.webp')) return 'image/webp';
    if (lower.endsWith('.pdf')) return 'application/pdf';
    if (lower.endsWith('.txt') || lower.endsWith('.log')) return 'text/plain';
    return null;
  })();

  for (const candidate of [declared, blobType, fromExt]) {
    const mime = (candidate || '').trim().toLowerCase();
    if (!mime) continue;
    // Prefer real types; skip generic text/plain unless the file is actually .txt
    if (mime === 'text/plain' && fromExt && fromExt !== 'text/plain') continue;
    if (allowed.has(mime)) return mime;
  }
  return fromExt && allowed.has(fromExt) ? fromExt : 'application/octet-stream';
}

/**
 * A consent is pushed twice: the shared row without phone numbers (survey_consents_remote,
 * readable by the agents of the planter's site) and the full private copy in outbox_ingest
 * (author and protection roles only).
 */
async function pushConsent(
  row: OutboxRow,
  payload: Record<string, unknown>,
  base: Record<string, unknown>,
  accountId: string,
  cooperativeId: string,
  ts: string
): Promise<void> {
  const db = await getDatabase();
  const planteurId = String(payload.planteurId ?? payload.planteur_id ?? '');
  const site = await db.getFirstAsync<{ site_id: string | null }>(
    `SELECT site_id FROM planteurs WHERE id = ?`,
    [planteurId]
  );
  const shared = withoutConsentPhones(payload);
  await upsertMirror('survey_consents_remote', {
    ...base,
    site_id: site?.site_id ?? null,
    planteur_id: planteurId,
    questionnaire_id: String(payload.questionnaireId ?? payload.questionnaire_id ?? ''),
    consent_version: String(payload.consentVersion ?? payload.consent_version ?? ''),
    definition_id: String(payload.definitionId ?? payload.definition_id ?? ''),
    language: String(payload.language ?? 'fr'),
    status: String(payload.status ?? 'in_progress'),
    presented_confirmed: !!(payload.presentedConfirmed ?? payload.presented_confirmed),
    respondent_name: payload.respondentName ?? payload.respondent_name ?? null,
    // Statuses only (provided / no phone / refused): the numbers stay private.
    respondent_phone_status: payload.respondentPhoneStatus ?? null,
    other_household_phone_status: payload.otherHouseholdPhoneStatus ?? null,
    agent_name_snapshot: payload.agentNameSnapshot ?? payload.agent_name_snapshot ?? null,
    decided_at: payload.decidedAt ?? payload.decided_at ?? null,
    payload: shared,
  });
  await upsertMirror('outbox_ingest', {
    id: row.id,
    account_id: accountId,
    cooperative_id: cooperativeId,
    entity_type: 'survey_consent',
    entity_id: row.entity_id,
    operation: row.operation,
    payload,
    revision: row.revision,
    received_at: ts,
  });
}

/** Site of an attachment's parent record, so the server can share it with that site's agents. */
async function siteForAttachment(entityType: string, entityId: string): Promise<string | null> {
  if (!entityId) return null;
  const db = await getDatabase();
  if (entityType.startsWith('consent_')) {
    const row = await db.getFirstAsync<{ site_id: string | null }>(
      `SELECT p.site_id FROM survey_consents c JOIN planteurs p ON p.id = c.planteur_id WHERE c.id = ?`,
      [entityId]
    );
    return row?.site_id ?? null;
  }
  if (entityType === 'planteur') {
    const row = await db.getFirstAsync<{ site_id: string | null }>(
      `SELECT site_id FROM planteurs WHERE id = ?`,
      [entityId]
    );
    return row?.site_id ?? null;
  }
  if (entityType === 'seance' || entityType.startsWith('seance_')) {
    const row = await db.getFirstAsync<{ site_id: string | null }>(
      `SELECT f.site_id FROM seances s JOIN formations f ON f.id = s.formation_id WHERE s.id = ?`,
      [entityId]
    );
    return row?.site_id ?? null;
  }
  return null;
}

async function upsertMirror(
  table: string,
  record: Record<string, unknown>
): Promise<void> {
  const client = requireClient();
  const { error } = await client.from(table).upsert(record, { onConflict: 'id' });
  if (error) {
    // Raised by the guard_mirror_write trigger (migration 009).
    if (error.message.includes('stale_revision')) throw new StaleRevisionError(error.message);
    throw new Error(error.message);
  }
}

/** The server holds a newer revision: park the row and open a conflict with the server copy. */
async function parkStaleRow(row: OutboxRow, accountId: string, message: string): Promise<void> {
  const table =
    row.entity_type === 'attachment' ? 'attachments_meta' : MIRROR_TABLE_BY_ENTITY[row.entity_type];
  let remoteRow: Record<string, unknown> | null = null;
  if (table) {
    const { data } = await requireClient().from(table).select('*').eq('id', row.entity_id).maybeSingle();
    remoteRow = (data as Record<string, unknown> | null) ?? null;
  }
  await upsertOpenConflict({
    accountId,
    entityType: row.entity_type,
    entityId: row.entity_id,
    localRevision: row.revision,
    remoteRevision: Number(remoteRow?.revision ?? row.revision + 1),
    detail: 'Le serveur a une version plus récente de cet élément.',
    tableName: table ?? null,
    remoteRow,
  });
  await markOutbox(row.id, 'blocked', message, row.attempt_count + 1);
}

async function pushOne(
  row: OutboxRow,
  accountId: string,
  cooperativeId: string
): Promise<void> {
  const payload = parsePayload(row.payload_json);
  const entityType = row.entity_type;
  const entityId = row.entity_id;
  const ts = nowIso();
  const base = {
    id: entityId,
    account_id: accountId,
    cooperative_id: cooperativeId,
    revision: row.revision,
    updated_at: ts,
    created_at: String(payload.createdAt ?? payload.created_at ?? ts),
  };

  if (entityType === 'attachment') {
    const relativePath = String(payload.relative_path ?? payload.relativePath ?? '');
    if (!relativePath) throw new Error('relative_path manquant pour la pièce jointe.');
    const storagePath = await uploadAttachmentBlob({
      cooperativeId,
      accountId,
      attachmentId: entityId,
      relativePath,
      mimeType: (payload.mime_type ?? payload.mimeType) as string | null,
    });
    await upsertMirror('attachments_meta', {
      ...base,
      site_id: await siteForAttachment(
        String(payload.entity_type ?? payload.entityType ?? ''),
        String(payload.entity_id ?? payload.entityId ?? '')
      ),
      entity_type: payload.entity_type ?? payload.entityType ?? null,
      entity_id: payload.entity_id ?? payload.entityId ?? null,
      storage_path: storagePath,
      relative_path: relativePath,
      mime_type: payload.mime_type ?? payload.mimeType ?? null,
      byte_size: payload.byte_size ?? payload.byteSize ?? null,
      access_level: payload.access_level ?? payload.accessLevel ?? 'standard',
      payload,
      status: String(payload.status ?? 'active'),
    });
    return;
  }

  if (entityType === 'site') {
    if (row.operation === 'delete' || row.operation === 'archive') {
      const client = requireClient();
      const { error } = await client
        .from('sites')
        .update({ status: 'archived', updated_at: ts, revision: row.revision })
        .eq('id', entityId)
        .eq('cooperative_id', cooperativeId);
      if (error) throw new Error(error.message);
      return;
    }
    await upsertMirror('sites', {
      ...base,
      code: String(payload.code ?? ''),
      name: String(payload.name ?? ''),
      locality: String(payload.locality ?? ''),
      cooperative_id: cooperativeId,
      status: String(payload.status ?? 'active'),
    });
    return;
  }

  if (entityType === 'planteur') {
    await upsertMirror('planteurs', {
      ...base,
      site_id: payload.siteId ?? payload.site_id ?? null,
      code: String(payload.code ?? ''),
      nom: String(payload.nom ?? payload.lastName ?? payload.last_name ?? ''),
      prenoms: String(payload.prenoms ?? payload.firstName ?? payload.first_name ?? ''),
      telephone: payload.telephone ?? null,
      payload,
      status: String(payload.status ?? 'active'),
    });
    return;
  }

  if (entityType === 'survey_response') {
    // Identity lives on the local row, not in the answers payload.
    const db = await getDatabase();
    const local = await db.getFirstAsync<{
      template_key: string;
      template_version: string;
      site_id: string | null;
      target_type: string | null;
      target_id: string | null;
      current_step: number | null;
      campaign_id: string | null;
      business_status: string;
      created_at: string;
    }>(
      `SELECT template_key, template_version, site_id, target_type, target_id, current_step,
              campaign_id, business_status, created_at
       FROM survey_responses WHERE id = ?`,
      [entityId]
    );
    await upsertMirror('survey_responses_remote', {
      ...base,
      created_at: local?.created_at ?? base.created_at,
      site_id: local?.site_id ?? payload.siteId ?? payload.site_id ?? null,
      template_key: String(local?.template_key ?? payload.templateKey ?? 'unknown'),
      template_version: String(local?.template_version ?? payload.templateVersion ?? '1'),
      business_status: String(local?.business_status ?? payload.businessStatus ?? 'draft'),
      target_type: local?.target_type ?? null,
      target_id: local?.target_id ?? null,
      current_step: local?.current_step ?? null,
      campaign_id: local?.campaign_id ?? null,
      payload,
    });
    return;
  }

  if (entityType === 'survey_consent') {
    await pushConsent(row, payload, base, accountId, cooperativeId, ts);
    return;
  }

  if (entityType === 'child_protection') {
    // Protected RPC (migration 024): checks account, site and response, idempotent on the key.
    const { error } = await requireClient().rpc('protection_submit', {
      p_key: entityId,
      p_payload: payload,
    });
    if (error) throw new Error(error.message);
    return;
  }

  if (entityType === 'campaign') {
    await upsertMirror('campaigns', {
      ...base,
      cooperative_id: String(payload.cooperativeId ?? cooperativeId),
      name: String(payload.name ?? ''),
      starts_on: String(payload.startsOn ?? ''),
      ends_on: String(payload.endsOn ?? ''),
      status: String(payload.status ?? 'active'),
      payload,
    });
    return;
  }

  if (entityType === 'mapping_settings') {
    await upsertMirror('mapping_settings', {
      ...base,
      id: String(payload.cooperativeId ?? cooperativeId),
      cooperative_id: String(payload.cooperativeId ?? cooperativeId),
      payload: payload.settings ?? {},
    });
    return;
  }

  if (entityType === 'site_cooperative') {
    await upsertMirror('site_cooperatives', {
      ...base,
      site_id: String(payload.siteId ?? ''),
      code: String(payload.code ?? ''),
      name: String(payload.name ?? ''),
      status: row.operation === 'delete' || row.operation === 'archive' ? 'archived' : String(payload.status ?? 'active'),
      payload,
    });
    return;
  }

  if (entityType === 'map_feature') {
    await upsertMirror('map_features', {
      ...base,
      site_id: payload.siteId ?? null,
      planteur_id: payload.planteurId ?? null,
      parcelle_id: payload.parcelleId ?? null,
      feature_type: String(payload.featureType ?? 'autre'),
      label: String(payload.label ?? ''),
      geojson: payload.geometry ?? null,
      accuracy_m: payload.accuracyM ?? null,
      altitude_m: payload.altitudeM ?? null,
      captured_at: payload.capturedAt ?? null,
      status: row.operation === 'delete' || row.operation === 'archive' ? 'archived' : String(payload.status ?? 'active'),
      payload,
    });
    return;
  }

  const table = MIRROR_TABLE_BY_ENTITY[entityType];
  if (!table) {
    await upsertMirror('outbox_ingest', {
      id: row.id,
      account_id: accountId,
      cooperative_id: cooperativeId,
      entity_type: entityType,
      entity_id: entityId,
      operation: row.operation,
      payload,
      revision: row.revision,
      received_at: ts,
    });
    return;
  }

  const record: Record<string, unknown> = {
    ...base,
    payload,
    status: String(payload.status ?? 'active'),
  };
  if ('siteId' in payload || 'site_id' in payload) {
    record.site_id = payload.siteId ?? payload.site_id ?? null;
  }
  if ('planteurId' in payload || 'planteur_id' in payload) {
    record.planteur_id = payload.planteurId ?? payload.planteur_id ?? null;
  }
  if ('formationId' in payload || 'formation_id' in payload) {
    record.formation_id = payload.formationId ?? payload.formation_id ?? null;
  }
  if ('seanceId' in payload || 'seance_id' in payload) {
    record.seance_id = payload.seanceId ?? payload.seance_id ?? null;
  }
  if ('questionnaireId' in payload || 'questionnaire_id' in payload) {
    record.questionnaire_id = payload.questionnaireId ?? payload.questionnaire_id ?? null;
  }
  if ('parcelleId' in payload || 'parcelle_id' in payload) {
    record.parcelle_id = payload.parcelleId ?? payload.parcelle_id ?? null;
  }

  if (row.operation === 'delete' || row.operation === 'archive') {
    record.status = 'archived';
  }

  await upsertMirror(table, record);
}

export type PushOutboxResult = {
  attempted: number;
  acked: number;
  failed: number;
  errors: string[];
};

/**
 * Push pending outbox rows. Marks acked only after a successful remote write.
 */
/** Local names for the activity log line: the planter, the questionnaire, the survey status. */
async function activityContext(row: OutboxRow, payload: Record<string, unknown>): Promise<ActivityContext> {
  const db = await getDatabase();
  const planterName = async (id: unknown): Promise<string | null> => {
    if (typeof id !== 'string' || !id) return null;
    const p = await db.getFirstAsync<{ nom: string | null; prenoms: string | null }>(
      `SELECT nom, prenoms FROM planteurs WHERE id = ?`,
      [id]
    );
    return p ? [p.nom, p.prenoms].filter(Boolean).join(' ') : null;
  };
  if (row.entity_type === 'survey_response') {
    const r = await db.getFirstAsync<{ target_id: string | null; business_status: string | null; title: string | null }>(
      `SELECT r.target_id, r.business_status, q.title
       FROM survey_responses r LEFT JOIN questionnaires q ON q.id = r.template_key
       WHERE r.id = ?`,
      [row.entity_id]
    );
    return {
      planterName: await planterName(r?.target_id),
      questionnaireTitle: r?.title ?? null,
      businessStatus: r?.business_status ?? null,
    };
  }
  if (row.entity_type === 'planteur') return {};
  return { planterName: await planterName(payload.planteurId ?? payload.planteur_id) };
}

/**
 * Writes one line in the admin activity log (migration 018) for an operation that was just synced:
 * who did it and when (phone time). Best effort: a missing table or a network error never blocks the sync.
 */
async function logActivity(row: OutboxRow, accountId: string, cooperativeId: string, agentName: string): Promise<void> {
  try {
    const payload = parsePayload(row.payload_json);
    const summary = activitySummary(row.entity_type, payload, await activityContext(row, payload).catch(() => ({})));
    await requireClient()
      .from('activity_log')
      .upsert(
        {
          id: row.id,
          cooperative_id: cooperativeId,
          account_id: accountId,
          agent_name: agentName,
          entity_type: row.entity_type,
          entity_id: row.entity_id,
          operation: row.operation,
          summary,
          occurred_at: row.created_at || row.updated_at,
        },
        { onConflict: 'id', ignoreDuplicates: true }
      );
  } catch {
    /* The log is informative only. */
  }
}

export async function pushPendingOutbox(
  accountId: string,
  cooperativeId?: string | null
): Promise<PushOutboxResult> {
  const signedIn = await hasRemoteSession();
  if (!canAttemptRemoteSync(signedIn)) {
    return {
      attempted: 0,
      acked: 0,
      failed: 0,
      errors: [getRemoteServiceState(signedIn).message],
    };
  }

  const session = cooperativeId ? null : await getStoredSession();
  const coop = resolveCooperativeId(cooperativeId ?? session?.profile?.cooperativeId);

  const db = await getDatabase();
  // Evaluations the engine could not finish at « Terminer » are computed again first.
  await retryPendingProtection(accountId).catch(() => 0);
  // Pushes are serialized (runFullSync), so a row still "sending" was cut off by an app kill.
  await db.runAsync(
    `UPDATE sync_outbox SET transfer_status = 'pending', updated_at = ?
     WHERE account_id = ? AND transfer_status = 'sending'`,
    [nowIso(), accountId]
  );

  const candidates = await db.getAllAsync<OutboxRow>(
    `SELECT id, account_id, entity_type, entity_id, operation, payload_json, revision,
            attempt_count, last_error, updated_at, created_at
     FROM sync_outbox
     WHERE account_id = ? AND transfer_status = 'pending'
     ORDER BY created_at ASC, CASE WHEN entity_type = 'child_protection' THEN 1 ELSE 0 END
     LIMIT 500`,
    [accountId]
  );
  // Failing rows wait out their backoff instead of blocking newer rows at the head of the queue.
  const now = Date.now();
  const rows = candidates.filter((row) => isOutboxRowDue(row, now)).slice(0, PUSH_BATCH_SIZE);

  const result: PushOutboxResult = { attempted: rows.length, acked: 0, failed: 0, errors: [] };
  const agentName = (session ?? (await getStoredSession()))?.profile?.fullName?.trim() ?? '';

  for (const row of rows) {
    const attempts = (row.attempt_count || 0) + 1;
    try {
      await markOutbox(row.id, 'sending', null, attempts);
      await pushOne(row, accountId, coop);
      await markOutbox(row.id, 'acked', null, attempts);
      result.acked += 1;
      // Child protection never goes to the general activity log.
      if (row.entity_type !== 'child_protection') await logActivity(row, accountId, coop, agentName);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      try {
        if (e instanceof StaleRevisionError) {
          await parkStaleRow(row, accountId, msg);
        } else {
          await markOutbox(row.id, 'pending', msg, attempts);
        }
      } catch {
        /* The row is reset to pending at the next push if SQLite is briefly locked. */
      }
      result.failed += 1;
      result.errors.push(`${row.entity_type}:${row.entity_id} — ${msg}`);
    }
  }

  return result;
}

export type FullSyncResult = {
  push: PushOutboxResult;
  pull: PullResult;
  conflictCount: number;
};

let syncQueue: Promise<void> = Promise.resolve();

/** Push then pull for the organisation. One sync at a time, so SQLite is not locked by a second run. */
export function runFullSync(
  accountId: string,
  cooperativeId?: string | null
): Promise<FullSyncResult> {
  const run = syncQueue.then(() => runFullSyncExclusive(accountId, cooperativeId));
  syncQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

async function runFullSyncExclusive(
  accountId: string,
  cooperativeId?: string | null
): Promise<FullSyncResult> {
  const coop = resolveCooperativeId(cooperativeId);
  const push = await pushPendingOutbox(accountId, coop);
  const pull = await pullRemoteChanges(accountId, coop);
  const conflicts = await listUnresolvedConflicts(accountId);
  return { push, pull, conflictCount: conflicts.length };
}

function serialized<T>(job: () => Promise<T>): Promise<T> {
  const run = syncQueue.then(job);
  syncQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

/**
 * The « Synchroniser » button: send the whole queue (batch after batch, until nothing more goes
 * through), then receive the colleagues' changes. Agents send only this way, after their review.
 */
export function runManualSync(accountId: string, cooperativeId?: string | null): Promise<FullSyncResult> {
  return serialized(async () => {
    const coop = resolveCooperativeId(cooperativeId);
    const push: PushOutboxResult = { attempted: 0, acked: 0, failed: 0, errors: [] };
    for (let round = 0; round < 100; round++) {
      const batch = await pushPendingOutbox(accountId, coop);
      push.attempted += batch.attempted;
      push.acked += batch.acked;
      push.failed += batch.failed;
      push.errors.push(...batch.errors);
      if (batch.acked === 0) break;
    }
    const pull = await pullRemoteChanges(accountId, coop);
    const conflicts = await listUnresolvedConflicts(accountId);
    // Tells the portal which phone synced and what is still waiting (migration 023).
    await reportDevice(accountId, { synced: true });
    return { push, pull, conflictCount: conflicts.length };
  });
}

/** Receive only (no send): the agent's queued work stays on the phone until the button. */
export function runPullOnly(accountId: string, cooperativeId?: string | null): Promise<FullSyncResult> {
  return serialized(async () => {
    const coop = resolveCooperativeId(cooperativeId);
    const pull = await pullRemoteChanges(accountId, coop);
    const conflicts = await listUnresolvedConflicts(accountId);
    return { push: { attempted: 0, acked: 0, failed: 0, errors: [] }, pull, conflictCount: conflicts.length };
  });
}

export { pullRemoteChanges, listUnresolvedConflicts, resolveConflict };
export type { PullResult };
