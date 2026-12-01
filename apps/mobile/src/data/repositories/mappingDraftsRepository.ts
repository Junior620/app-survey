import { getDatabase, nowIso } from '../db';
import { parseCaptureDraft, serializeCaptureDraft, type StoredCaptureDraft } from '../../mapping/captureDraft';

/** Contour capture in progress for a plot (one per plot), or null. */
export async function getMappingDraft(parcelleId: string): Promise<StoredCaptureDraft | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ draft_json: string }>(
    `SELECT draft_json FROM mapping_drafts WHERE parcelle_id = ?`,
    [parcelleId]
  );
  return parseCaptureDraft(row?.draft_json);
}

export async function saveMappingDraft(
  accountId: string,
  parcelleId: string,
  draft: StoredCaptureDraft
): Promise<void> {
  const db = await getDatabase();
  const ts = nowIso();
  await db.runAsync(
    `INSERT INTO mapping_drafts (parcelle_id, account_id, mode, draft_json, started_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(parcelle_id) DO UPDATE SET
       account_id = excluded.account_id,
       mode = excluded.mode,
       draft_json = excluded.draft_json,
       updated_at = excluded.updated_at`,
    [parcelleId, accountId, draft.mode, serializeCaptureDraft(draft), new Date(draft.startedAt).toISOString(), ts]
  );
}

export async function deleteMappingDraft(parcelleId: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(`DELETE FROM mapping_drafts WHERE parcelle_id = ?`, [parcelleId]);
}
