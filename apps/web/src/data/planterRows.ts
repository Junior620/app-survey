import type { PortalDataSource } from './dataSource';
import { ANNUAL_TEMPLATE_KEY, uniqueById } from '../domain/indicators';
import { buildPlanterRows, type PlanterRow } from '../domain/planters';
import type { ResponseFilters, ResponseRow, Scope, SiteRef } from '../domain/types';

/** Largest page web_responses gives (it caps p_limit at 500). */
export const RESPONSES_PAGE_SIZE = 500;

/**
 * Every response of the scope, page after page: the figures must hold beyond one page.
 * A response received while the pages are read moves the others; if one was missed, read again once.
 */
export async function fetchAllResponses(
  source: Pick<PortalDataSource, 'responses'>,
  scope: Scope,
  filters: ResponseFilters,
  pageSize = RESPONSES_PAGE_SIZE
): Promise<ResponseRow[]> {
  const read = async () => {
    const first = await source.responses(scope, filters, 0, pageSize);
    const others = Math.max(0, Math.ceil(first.total / pageSize) - 1);
    const rest = await Promise.all(Array.from({ length: others }, (_, i) => source.responses(scope, filters, i + 1, pageSize)));
    return { rows: uniqueById([first, ...rest].flatMap((p) => p.rows)), total: Math.max(first.total, ...rest.map((p) => p.total)) };
  };
  const once = await read();
  return once.rows.length >= once.total ? once.rows : (await read()).rows;
}

/**
 * Planters of the sites with their annual survey, shared by the Accueil and the Planteurs page so
 * both show the same figures. Without a campaign, the surveys of every campaign are used.
 */
export async function loadPlanterRows(source: Pick<PortalDataSource, 'responses' | 'targetCandidates'>, sites: SiteRef[], scope: Scope): Promise<PlanterRow[]> {
  if (sites.length === 0) return [];
  const [lists, responses] = await Promise.all([
    Promise.all(sites.map(async (s) => ({ siteId: s.id, siteName: s.name, candidates: await source.targetCandidates(scope.campaignId ?? '', s.id) }))),
    fetchAllResponses(source, scope, { status: 'toutes', questionnaire: ANNUAL_TEMPLATE_KEY, olderThanDays: null }),
  ]);
  return buildPlanterRows(lists, responses);
}

/** The same rows for « Durabilité et traçabilité »: computed by the server, without any survey to open. */
export async function loadFieldPlanterRows(source: Pick<PortalDataSource, 'planters'>, scope: Scope): Promise<PlanterRow[]> {
  return (await source.planters(scope)).map((r) => ({ ...r, openResponseId: null, parcels: null }));
}

export const planterRowsKey = (scope: Scope): string => `planters:${scope.siteId}:${scope.campaignId}`;
