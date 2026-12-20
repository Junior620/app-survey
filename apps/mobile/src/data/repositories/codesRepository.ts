import { CODE_PREFIX, nextSequentialCode } from '@appsurvey/shared';
import { getDatabase } from '../db';

/**
 * Next automatic codes, read from every row on the phone (archived ones included, so a code is
 * never given twice). Sites are numbered across the cooperative, sectors and cooperatives per site.
 */
export async function nextSiteCode(): Promise<string> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ code: string | null }>(`SELECT code FROM sites`);
  return nextSequentialCode(CODE_PREFIX.site, rows.map((r) => r.code));
}

export async function nextSecteurCode(siteId: string): Promise<string> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ code: string | null }>(`SELECT code FROM secteurs WHERE site_id = ?`, [siteId]);
  return nextSequentialCode(CODE_PREFIX.secteur, rows.map((r) => r.code));
}

export async function nextSiteCooperativeCode(siteId: string): Promise<string> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ code: string | null }>(`SELECT code FROM site_cooperatives WHERE site_id = ?`, [
    siteId,
  ]);
  return nextSequentialCode(CODE_PREFIX.cooperative, rows.map((r) => r.code));
}
