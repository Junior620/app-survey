import type { AdminSite, SiteDetail, TrainingData } from './field';

/** One line of the Coopératives page. */
export type CooperativeRow = {
  id: string;
  name: string;
  code: string;
  siteId: string;
  siteName: string;
  /** Locality of the site: a cooperative has none of its own. */
  locality: string;
  planters: number;
  /** Agents of the site, who work on all its cooperatives (migration 033). The ADG are left out. */
  agents: number;
  /** Trainings given for this cooperative, cancelled ones left out. */
  trainings: number;
};

export type CooperativeOverview = {
  rows: CooperativeRow[];
  /** Of these sites: planters without an active cooperative, trainings open to the whole site. */
  plantersWithout: number;
  siteWideTrainings: number;
};

type SiteParts = { site: AdminSite; detail: SiteDetail; formations: TrainingData['formations'] };

/** Active cooperatives of active sites. The cooperatives of one site share the same agents. */
export function cooperativeOverview(parts: SiteParts[]): CooperativeOverview {
  const result: CooperativeOverview = { rows: [], plantersWithout: 0, siteWideTrainings: 0 };
  for (const { site, detail, formations } of parts) {
    if (site.status === 'archived') continue;
    const held = formations.filter((f) => f.status !== 'cancelled');
    result.plantersWithout += detail.plantersWithoutCooperative;
    result.siteWideTrainings += held.filter((f) => !f.siteCooperativeId).length;
    for (const c of detail.cooperatives) {
      if (c.status !== 'active') continue;
      result.rows.push({
        id: c.id,
        name: c.name,
        code: c.code,
        siteId: site.id,
        siteName: site.name,
        locality: site.locality?.trim() ?? '',
        planters: c.planters,
        agents: c.agents?.length ?? 0,
        trainings: held.filter((f) => f.siteCooperativeId === c.id).length,
      });
    }
  }
  return result;
}

export const COOPERATIVE_SORTS = ['name', 'locality', 'siteName', 'planters', 'agents', 'trainings'] as const;
export type CooperativeSort = (typeof COOPERATIVE_SORTS)[number];

const compare = new Intl.Collator('fr', { sensitivity: 'base', numeric: true }).compare;
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function listCooperatives(rows: CooperativeRow[], search: string, sort: { key: CooperativeSort; asc: boolean }): CooperativeRow[] {
  const wanted = plain(search.trim());
  const dir = sort.asc ? 1 : -1;
  return rows
    .filter((r) => !wanted || plain(`${r.name} ${r.code} ${r.locality} ${r.siteName}`).includes(wanted))
    .sort((a, b) => {
      const x = a[sort.key];
      const y = b[sort.key];
      const order = typeof x === 'number' && typeof y === 'number' ? x - y : compare(String(x), String(y));
      return order * dir || compare(a.name, b.name);
    });
}
