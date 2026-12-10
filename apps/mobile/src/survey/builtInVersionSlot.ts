/**
 * Built-in questionnaires (household, child labour, annual) are published by the app at a fixed
 * version number. When an admin opens one in the editor, the editor makes a draft numbered
 * "published + 1" — the same number the next app update wants to publish. The draft then takes
 * the slot and the update's version is never published ("Version publiée introuvable").
 * The draft is moved to the next free number so the built-in version can be published.
 */

export type VersionRow = { id: string; version_number: number; state: string };

type Db = {
  getAllAsync: <T>(sql: string, params: Array<string | number>) => Promise<T[]>;
  runAsync: (sql: string, params: Array<string | number>) => Promise<unknown>;
};

/** Which draft to move and to which number, or null when the slot is free or already published. */
export function versionSlotPlan(rows: VersionRow[], version: number): { moveId: string; toVersion: number } | null {
  const holder = rows.find((row) => row.version_number === version);
  if (!holder || holder.state === 'published' || holder.state === 'superseded') return null;
  const highest = rows.reduce((max, row) => Math.max(max, row.version_number), version);
  return { moveId: holder.id, toVersion: highest + 1 };
}

export async function freeBuiltInVersionSlot(db: Db, questionnaireId: string, version: number, updatedAt: string): Promise<void> {
  const rows = await db.getAllAsync<VersionRow>(
    `SELECT id, version_number, state FROM questionnaire_versions WHERE questionnaire_id = ?`,
    [questionnaireId]
  );
  const plan = versionSlotPlan(rows, version);
  if (!plan) return;
  await db.runAsync(
    `UPDATE questionnaire_versions SET version_number = ?, updated_at = ? WHERE id = ?`,
    [plan.toVersion, updatedAt, plan.moveId]
  );
}
