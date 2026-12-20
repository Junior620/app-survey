import { DEFAULT_FILTERS, type ResponseFilters, type Scope, type StatusFilter } from '../domain/types';

/**
 * What the URL may carry: opaque technical ids and filter words only.
 * Never a name, a planter code, a phone number or any answer. A test checks this list.
 */
export const URL_KEYS = ['site', 'campagne', 'statut', 'questionnaire', 'anciennete', 'vue', 'page', 'onglet', 'enquete'] as const;

const STATUSES: StatusFilter[] = ['finalisee', 'en_cours', 'toutes'];

export function readScope(params: URLSearchParams): Scope {
  return { siteId: params.get('site') || null, campaignId: params.get('campagne') || null };
}

export function readFilters(params: URLSearchParams): ResponseFilters {
  const status = params.get('statut') as StatusFilter | null;
  const days = Number.parseInt(params.get('anciennete') ?? '', 10);
  return {
    status: status && STATUSES.includes(status) ? status : DEFAULT_FILTERS.status,
    questionnaire: params.get('questionnaire') || null,
    olderThanDays: Number.isFinite(days) && days > 0 ? days : null,
  };
}

/** Query string for a filtered list (used by every dashboard link). */
export function listQuery(scope: Scope, filters: Partial<ResponseFilters> & { vue?: 'restants' } = {}): string {
  const p = new URLSearchParams();
  if (scope.siteId) p.set('site', scope.siteId);
  if (scope.campaignId) p.set('campagne', scope.campaignId);
  if (filters.status && filters.status !== 'toutes') p.set('statut', filters.status);
  if (filters.questionnaire) p.set('questionnaire', filters.questionnaire);
  if (filters.olderThanDays) p.set('anciennete', String(filters.olderThanDays));
  if (filters.vue) p.set('vue', filters.vue);
  const s = p.toString();
  return s ? `?${s}` : '';
}

/** Keeps only the scope (site, campaign) when moving between pages. */
export function scopeQuery(scope: Scope): string {
  return listQuery(scope);
}
