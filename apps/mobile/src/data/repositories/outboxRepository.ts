import type { OutboxEntityType, OutboxOperation, SyncOutboxItem } from '@appsurvey/shared';
import { getDatabase, newId, nowIso, type DbTx } from '../db';
import { notifyOutboxChanged } from '../syncSignal';
import { groupOutboxRows, type PendingRecord } from '../pendingSummary';
import { plainTitle } from '../activityLabels';

export function buildIdempotencyKey(
  entityType: string,
  entityId: string,
  revision: number,
  operation: string
): string {
  return `${entityType}:${entityId}:${revision}:${operation}`;
}

/** Enqueue outbox row on the caller's transaction handle, alongside the mutation it pairs with. */
export async function enqueueOutboxInTx(
  tx: DbTx,
  accountId: string,
  entityType: OutboxEntityType,
  entityId: string,
  operation: OutboxOperation,
  payload: unknown,
  revision: number,
  dependsOn: string | null = null,
  idempotencyKey?: string | null
): Promise<string> {
  const id = newId();
  const ts = nowIso();
  const key =
    idempotencyKey ?? buildIdempotencyKey(entityType, entityId, revision, operation);

  // Idempotent: skip if key already exists
  const existing = await tx.getFirstAsync<{ id: string }>(
    `SELECT id FROM sync_outbox WHERE idempotency_key = ?`,
    [key]
  );
  if (existing) return existing.id;

  await tx.runAsync(
    `INSERT INTO sync_outbox (
      id, account_id, entity_type, entity_id, operation, payload_json, depends_on,
      transfer_status, revision, idempotency_key, last_error, created_at, updated_at, attempt_count
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, NULL, ?, ?, 0)`,
    [
      id,
      accountId,
      entityType,
      entityId,
      operation,
      JSON.stringify(payload),
      dependsOn,
      revision,
      key,
      ts,
      ts,
    ]
  );
  // After the surrounding transaction commits, push if online.
  notifyOutboxChanged(accountId);
  return id;
}

export async function listPendingOutbox(accountId: string): Promise<SyncOutboxItem[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<Record<string, unknown>>(
    `SELECT * FROM sync_outbox WHERE account_id = ? AND transfer_status = 'pending' ORDER BY created_at ASC`,
    [accountId]
  );
  return rows.map(mapOutbox);
}

export async function countPendingOutbox(accountId: string): Promise<number> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ c: number }>(
    `SELECT COUNT(*) as c FROM (
       SELECT DISTINCT entity_type, entity_id FROM sync_outbox WHERE account_id = ? AND transfer_status = 'pending'
     )`,
    [accountId]
  );
  return row?.c ?? 0;
}

/** Work kept for other accounts of this phone (accountSwitch): only they can send it. */
export async function countOthersPendingOutbox(accountId: string): Promise<number> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ c: number }>(
    `SELECT COUNT(*) as c FROM sync_outbox WHERE account_id <> ? AND transfer_status = 'pending'`,
    [accountId]
  );
  return row?.c ?? 0;
}

function mapOutbox(r: Record<string, unknown>): SyncOutboxItem {
  return {
    id: String(r.id),
    accountId: String(r.account_id),
    entityType: r.entity_type as SyncOutboxItem['entityType'],
    entityId: String(r.entity_id),
    operation: r.operation as SyncOutboxItem['operation'],
    payloadJson: String(r.payload_json),
    dependsOn: r.depends_on == null ? null : String(r.depends_on),
    transferStatus: r.transfer_status as SyncOutboxItem['transferStatus'],
    revision: Number(r.revision),
    idempotencyKey: String(r.idempotency_key),
    lastError: r.last_error == null ? null : String(r.last_error),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
    attemptCount: Number(r.attempt_count),
  };
}

/**
 * The agent's queued work, one record per entity, with readable names (planter, plot, training…).
 * Feeds the review and day report of the Synchro page before the agent sends.
 */
export async function loadPendingWork(accountId: string): Promise<PendingRecord[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{
    entity_type: string;
    entity_id: string;
    operation: string;
    created_at: string;
    last_error: string | null;
  }>(
    `SELECT entity_type, entity_id, operation, created_at, last_error FROM sync_outbox
     WHERE account_id = ? AND transfer_status IN ('pending', 'blocked')
     ORDER BY created_at ASC`,
    [accountId]
  );
  const grouped = groupOutboxRows(rows);
  const idsOf = (type: string) => grouped.filter((g) => g.entityType === type).map((g) => g.entityId);
  const names = new Map<string, { name: string | null; status: string | null; topic: string | null }>();
  const lookup = async (type: string, sql: (marks: string) => string) => {
    const ids = idsOf(type);
    for (let i = 0; i < ids.length; i += 400) {
      const chunk = ids.slice(i, i + 400);
      const found = await db
        .getAllAsync<{ id: string; name: string | null; status: string | null; topic?: string | null }>(
          sql(chunk.map(() => '?').join(',')),
          chunk
        )
        .catch(() => []);
      for (const f of found) names.set(`${type}:${f.id}`, { name: f.name, status: f.status, topic: f.topic ?? null });
    }
  };
  const planter = `TRIM(COALESCE(p.nom, '') || ' ' || COALESCE(p.prenoms, ''))`;
  await lookup('planteur', (m) => `SELECT p.id, ${planter} AS name, p.status FROM planteurs p WHERE p.id IN (${m})`);
  await lookup(
    'parcelle',
    (m) => `SELECT pa.id, pa.name || ' · ' || ${planter} AS name, NULL AS status
            FROM parcelles pa LEFT JOIN planteurs p ON p.id = pa.planteur_id WHERE pa.id IN (${m})`
  );
  await lookup('formation', (m) => `SELECT id, title AS name, status FROM formations WHERE id IN (${m})`);
  await lookup(
    'seance',
    (m) => `SELECT s.id, f.title AS name, s.status, f.title AS topic FROM seances s
            LEFT JOIN formations f ON f.id = s.formation_id WHERE s.id IN (${m})`
  );
  await lookup(
    'participation',
    (m) => `SELECT pt.id, ${planter} || ' · ' || COALESCE(f.title, '') AS name, NULL AS status
            FROM participations pt
            LEFT JOIN planteurs p ON p.id = pt.planteur_id
            LEFT JOIN seances s ON s.id = pt.seance_id
            LEFT JOIN formations f ON f.id = s.formation_id WHERE pt.id IN (${m})`
  );
  await lookup(
    'survey_response',
    (m) => `SELECT sr.id,
              COALESCE((SELECT q.title FROM questionnaires q WHERE sr.template_key LIKE q.id || '%' LIMIT 1), 'Enquête')
                || CASE WHEN p.id IS NULL THEN '' ELSE ' · ' || ${planter} END AS name,
              sr.business_status AS status,
              (SELECT q.title FROM questionnaires q WHERE sr.template_key LIKE q.id || '%' LIMIT 1) AS topic
            FROM survey_responses sr LEFT JOIN planteurs p ON p.id = sr.target_id WHERE sr.id IN (${m})`
  );
  await lookup(
    'survey_consent',
    (m) => `SELECT c.id, ${planter} AS name, c.status FROM survey_consents c
            LEFT JOIN planteurs p ON p.id = c.planteur_id WHERE c.id IN (${m})`
  );
  await lookup(
    'map_feature',
    (m) => `SELECT id, CASE WHEN label = '' THEN NULL ELSE label END AS name, status FROM map_features WHERE id IN (${m})`
  );
  await lookup(
    'geometry_version',
    (m) => `SELECT g.id, pa.name AS name, NULL AS status FROM geometry_versions g
            LEFT JOIN parcelles pa ON pa.id = g.parcelle_id WHERE g.id IN (${m})`
  );
  return grouped.map((g) => {
    const hit = names.get(`${g.entityType}:${g.entityId}`);
    return {
      ...g,
      name: hit?.name ? plainTitle(hit.name) || hit.name : null,
      status: hit?.status ?? null,
      topic: hit?.topic ? plainTitle(hit.topic) || hit.topic : null,
    };
  });
}
