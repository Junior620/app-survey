// Pure SQL helper (no database import) so it can be tested with node:sqlite.

/** Context value meaning "the planters of the site that have no cooperative yet". */
export const NO_COOPERATIVE = '__none__';

/**
 * SQL condition on planteurs for the opened cooperative: a cooperative id, NO_COOPERATIVE
 * (no cooperative, or one that was archived), or null for the whole site.
 */
export function planteurCooperativeFilter(
  cooperativeId: string | null,
  alias = 'planteurs'
): { sql: string; params: string[] } {
  if (!cooperativeId) return { sql: '1 = 1', params: [] };
  if (cooperativeId === NO_COOPERATIVE) {
    return {
      sql: `(${alias}.site_cooperative_id IS NULL OR ${alias}.site_cooperative_id = ''
        OR NOT EXISTS (
          SELECT 1 FROM site_cooperatives sc
          WHERE sc.id = ${alias}.site_cooperative_id AND sc.status = 'active'
        ))`,
      params: [],
    };
  }
  return { sql: `${alias}.site_cooperative_id = ?`, params: [cooperativeId] };
}
