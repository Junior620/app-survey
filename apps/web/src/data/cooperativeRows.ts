import { cooperativeOverview, type CooperativeOverview } from '../domain/cooperatives';
import type { PortalDataSource } from './dataSource';

/** Built from what the Sites and Formations pages already read: no server change. */
export async function loadCooperatives(source: PortalDataSource, siteId: string | null): Promise<CooperativeOverview> {
  const sites = (await source.adminSites()).filter((s) => s.status !== 'archived' && (!siteId || s.id === siteId));
  const parts = await Promise.all(
    sites.map(async (site) => {
      const [detail, training] = await Promise.all([source.siteDetail(site.id), source.trainings(site.id)]);
      return { site, detail, formations: training.formations };
    })
  );
  return cooperativeOverview(parts);
}
