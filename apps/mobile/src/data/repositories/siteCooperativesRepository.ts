import { getDatabase, newId, nowIso, runTransaction } from '../db';
import { enqueueOutboxInTx } from './outboxRepository';
import { NO_COOPERATIVE, planteurCooperativeFilter } from '../cooperativeFilter';

export { NO_COOPERATIVE, planteurCooperativeFilter };

/**
 * Cooperatives inside a site (e.g. the cooperatives of Nkongsamba). The admin adds them;
 * agents see those of their sites, and each planter belongs to one of them.
 * Planters registered before this existed have none: they show as "Sans coopérative".
 */
export type SiteCooperative = {
  id: string;
  siteId: string;
  code: string;
  name: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
};

export type SiteCooperativeListItem = SiteCooperative & { planteurCount: number };

type Row = {
  id: string;
  site_id: string;
  code: string;
  name: string;
  status: string;
  created_at: string;
  updated_at: string;
  revision: number;
  planteur_count?: number;
};

function mapRow(row: Row): SiteCooperative {
  return {
    id: row.id,
    siteId: row.site_id,
    code: row.code,
    name: row.name,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    revision: row.revision,
  };
}

export async function listSiteCooperatives(siteId: string): Promise<SiteCooperativeListItem[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<Row>(
    `SELECT c.*,
       (SELECT COUNT(*) FROM planteurs p
         WHERE p.site_cooperative_id = c.id AND p.status = 'active') AS planteur_count
     FROM site_cooperatives c
     WHERE c.site_id = ? AND c.status = 'active'
     ORDER BY lower(c.name)`,
    [siteId]
  );
  return rows.map((row) => ({ ...mapRow(row), planteurCount: Number(row.planteur_count ?? 0) }));
}

/** Active planters of the site whose cooperative is missing or no longer active. */
export async function countPlanteursWithoutCooperative(siteId: string): Promise<number> {
  const db = await getDatabase();
  const filter = planteurCooperativeFilter(NO_COOPERATIVE, 'p');
  const row = await db.getFirstAsync<{ c: number }>(
    `SELECT COUNT(*) AS c FROM planteurs p
     WHERE p.site_id = ? AND p.status = 'active' AND ${filter.sql}`,
    [siteId, ...filter.params]
  );
  return Number(row?.c ?? 0);
}

export async function getSiteCooperative(id: string): Promise<SiteCooperative | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<Row>(`SELECT * FROM site_cooperatives WHERE id = ?`, [id]);
  return row ? mapRow(row) : null;
}

function outboxPayload(coop: SiteCooperative, accountId: string) {
  return {
    id: coop.id,
    accountId,
    siteId: coop.siteId,
    code: coop.code,
    name: coop.name,
    status: coop.status,
    revision: coop.revision,
    createdAt: coop.createdAt,
    updatedAt: coop.updatedAt,
  };
}

async function assertNameFree(siteId: string, name: string, exceptId: string | null): Promise<void> {
  const db = await getDatabase();
  const clash = await db.getFirstAsync<{ id: string }>(
    `SELECT id FROM site_cooperatives
     WHERE site_id = ? AND status = 'active' AND lower(trim(name)) = lower(?) AND id <> ?`,
    [siteId, name, exceptId ?? '']
  );
  if (clash) throw new Error('Une coopérative porte déjà ce nom dans ce site.');
}

/** Adds a cooperative to a site, or renames it when `id` is given. Admin only (server rule). */
export async function saveSiteCooperative(
  accountId: string,
  input: { id?: string | null; siteId: string; name: string; code?: string | null }
): Promise<SiteCooperative> {
  const name = input.name.trim();
  if (!name) throw new Error('Indiquez le nom de la coopérative.');
  const code = (input.code ?? '').trim().toUpperCase();
  const existing = input.id ? await getSiteCooperative(input.id) : null;
  if (input.id && !existing) throw new Error('Coopérative introuvable.');
  await assertNameFree(input.siteId, name, existing?.id ?? null);

  const db = await getDatabase();
  const ts = nowIso();
  const coop: SiteCooperative = {
    id: existing?.id ?? newId(),
    siteId: existing?.siteId ?? input.siteId,
    code,
    name,
    status: 'active',
    createdAt: existing?.createdAt ?? ts,
    updatedAt: ts,
    revision: (existing?.revision ?? 0) + 1,
  };
  await runTransaction(db, async (tx) => {
    await tx.runAsync(
      `INSERT INTO site_cooperatives (
        id, account_id, site_id, code, name, status, created_at, updated_at, revision
      ) VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        code = excluded.code,
        name = excluded.name,
        status = 'active',
        updated_at = excluded.updated_at,
        revision = excluded.revision`,
      [coop.id, accountId, coop.siteId, coop.code, coop.name, coop.createdAt, ts, coop.revision]
    );
    await enqueueOutboxInTx(
      tx,
      accountId,
      'site_cooperative',
      coop.id,
      existing ? 'update' : 'create',
      outboxPayload(coop, accountId),
      coop.revision
    );
  });
  return coop;
}

/** Removes a cooperative from the site. Refused while planters still belong to it. */
export async function archiveSiteCooperative(accountId: string, id: string): Promise<void> {
  const existing = await getSiteCooperative(id);
  if (!existing) return;
  const db = await getDatabase();
  const used = await db.getFirstAsync<{ c: number }>(
    `SELECT COUNT(*) AS c FROM planteurs WHERE site_cooperative_id = ? AND status = 'active'`,
    [id]
  );
  if (Number(used?.c ?? 0) > 0) {
    throw new Error(
      'Des planteurs appartiennent encore à cette coopérative. Changez d’abord leur coopérative.'
    );
  }
  const ts = nowIso();
  const archived: SiteCooperative = { ...existing, status: 'archived', updatedAt: ts, revision: existing.revision + 1 };
  await runTransaction(db, async (tx) => {
    await tx.runAsync(
      `UPDATE site_cooperatives SET status = 'archived', updated_at = ?, revision = ? WHERE id = ?`,
      [ts, archived.revision, id]
    );
    await enqueueOutboxInTx(
      tx,
      accountId,
      'site_cooperative',
      id,
      'archive',
      outboxPayload(archived, accountId),
      archived.revision
    );
  });
}
