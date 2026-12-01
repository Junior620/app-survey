import { getDatabase, nowIso, runTransaction } from '../db';
import { enqueueOutboxInTx } from './outboxRepository';
import { resolveMappingSettings, type MappingSettings } from '../../mapping/mappingSettings';

type Row = { id: string; payload_json: string; revision: number; created_at: string };

/** The cooperative's mapping settings (defaults until the admin saves some). */
export async function getMappingSettings(cooperativeId: string | null): Promise<MappingSettings> {
  const db = await getDatabase();
  const row = cooperativeId
    ? await db.getFirstAsync<Row>(
        `SELECT id, payload_json, revision, created_at FROM mapping_settings WHERE id = ?`,
        [cooperativeId]
      )
    : await db.getFirstAsync<Row>(
        `SELECT id, payload_json, revision, created_at FROM mapping_settings ORDER BY updated_at DESC LIMIT 1`
      );
  if (!row) return resolveMappingSettings(null);
  try {
    return resolveMappingSettings(JSON.parse(row.payload_json));
  } catch {
    return resolveMappingSettings(null);
  }
}

/** Admin only (the server rejects other roles). */
export async function saveMappingSettings(
  accountId: string,
  cooperativeId: string,
  input: Partial<MappingSettings>
): Promise<MappingSettings> {
  const settings = resolveMappingSettings(input);
  const db = await getDatabase();
  const ts = nowIso();
  const existing = await db.getFirstAsync<Row>(
    `SELECT id, payload_json, revision, created_at FROM mapping_settings WHERE id = ?`,
    [cooperativeId]
  );
  const revision = (existing?.revision ?? 0) + 1;
  const createdAt = existing?.created_at ?? ts;
  await runTransaction(db, async (tx) => {
    await tx.runAsync(
      `INSERT INTO mapping_settings (id, account_id, cooperative_id, payload_json, created_at, updated_at, revision)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         payload_json = excluded.payload_json,
         updated_at = excluded.updated_at,
         revision = excluded.revision`,
      [cooperativeId, accountId, cooperativeId, JSON.stringify(settings), createdAt, ts, revision]
    );
    await enqueueOutboxInTx(
      tx,
      accountId,
      'mapping_settings',
      cooperativeId,
      existing ? 'update' : 'create',
      { cooperativeId, settings, createdAt },
      revision
    );
  });
  return settings;
}
