import type { Coverage, DashboardData, ResponseFilters, ResponseRow, Scope, SeriesPoint, SiteBar, SiteRef, VersionCount } from './types';
import { doualaDay } from '../lib/format';

/**
 * Indicator rules. The SQL functions of migration 020 (web_scope_responses, web_dashboard)
 * apply the same rules on the server; demo mode and the unit tests use this file.
 * See docs/web-admin/INDICATEURS.md.
 */

export const ANNUAL_TEMPLATE_KEY = 'enquete-annuelle-exploitation';
export const STALE_DAYS = 7;

const IN_PROGRESS = new Set(['draft', 'in_progress']);

/** One row per response id, whatever the number of times the phone sent it. */
export function uniqueById<T extends { id: string }>(rows: T[]): T[] {
  const seen = new Map<string, T>();
  for (const row of rows) seen.set(row.id, row);
  return [...seen.values()];
}

/** The single scope rule shared by the indicators, the list and the export. */
export function scopeResponses(rows: ResponseRow[], scope: Scope, filters: ResponseFilters, now: Date = new Date()): ResponseRow[] {
  const cutoff = filters.olderThanDays == null ? null : now.getTime() - filters.olderThanDays * 86_400_000;
  return uniqueById(rows).filter((row) => {
    if (scope.siteId && row.siteId !== scope.siteId) return false;
    if (scope.campaignId && row.campaignId !== scope.campaignId) return false;
    if (filters.questionnaire && row.templateKey !== filters.questionnaire) return false;
    if (filters.status === 'finalisee' && row.status !== 'submitted') return false;
    if (filters.status === 'en_cours' && !IN_PROGRESS.has(row.status)) return false;
    if (cutoff != null && !(IN_PROGRESS.has(row.status) && new Date(row.receivedAt).getTime() < cutoff)) return false;
    return true;
  });
}

/**
 * Coverage of the annual survey.
 * targets: planter ids targeted for the scope, or null when no list exists.
 */
export function computeCoverage(targets: string[] | null, rows: ResponseRow[]): Coverage {
  const annual = uniqueById(rows).filter((row) => row.templateKey === ANNUAL_TEMPLATE_KEY);
  const finalizedRows = annual.filter((row) => row.status === 'submitted');
  const inProgress = annual.filter((row) => IN_PROGRESS.has(row.status)).length;
  if (!targets || targets.length === 0) {
    return { targetCount: null, covered: null, remaining: null, rate: null, finalized: finalizedRows.length, inProgress };
  }
  const targetSet = new Set(targets);
  const coveredSet = new Set(
    finalizedRows.map((row) => row.targetId).filter((id): id is string => !!id && targetSet.has(id))
  );
  const covered = coveredSet.size;
  return {
    targetCount: targetSet.size,
    covered,
    remaining: targetSet.size - covered,
    rate: covered / targetSet.size,
    finalized: finalizedRows.length,
    inProgress,
  };
}

/** Finalized annual surveys, cumulated by day of reception (Douala). */
export function cumulativeSeries(rows: ResponseRow[]): SeriesPoint[] {
  const perDay = new Map<string, number>();
  for (const row of uniqueById(rows)) {
    if (row.templateKey !== ANNUAL_TEMPLATE_KEY || row.status !== 'submitted') continue;
    const day = doualaDay(row.receivedAt);
    if (!day) continue;
    perDay.set(day, (perDay.get(day) ?? 0) + 1);
  }
  let total = 0;
  return [...perDay.keys()].sort().map((day) => {
    total += perDay.get(day) ?? 0;
    return { day, cumulative: total };
  });
}

export function versionCounts(rows: ResponseRow[]): VersionCount[] {
  const counts = new Map<string, VersionCount>();
  for (const row of uniqueById(rows)) {
    const key = `${row.templateKey}\u0000${row.templateVersion}`;
    const entry = counts.get(key) ?? { templateKey: row.templateKey, templateVersion: row.templateVersion, count: 0 };
    entry.count += 1;
    counts.set(key, entry);
  }
  return [...counts.values()].sort((a, b) => a.templateKey.localeCompare(b.templateKey) || Number(a.templateVersion) - Number(b.templateVersion));
}

/** Whole dashboard from rows already limited to the sites the account may see. */
export function buildDashboard(input: {
  rows: ResponseRow[];
  sites: SiteRef[];
  scope: Scope;
  /** site id → targeted planter ids for the scope's campaign. A missing site has no list. */
  targetsBySite: Map<string, string[]>;
  now?: Date;
}): DashboardData {
  const now = input.now ?? new Date();
  const inScope = scopeResponses(input.rows, input.scope, { status: 'toutes', questionnaire: null, olderThanDays: null }, now);
  const sites = input.scope.siteId ? input.sites.filter((s) => s.id === input.scope.siteId) : input.sites;
  const scopeTargets = sites.some((s) => input.targetsBySite.has(s.id))
    ? sites.flatMap((s) => input.targetsBySite.get(s.id) ?? [])
    : null;
  const bySite: SiteBar[] = sites.map((site) => {
    const siteRows = inScope.filter((row) => row.siteId === site.id);
    const coverage = computeCoverage(input.targetsBySite.get(site.id) ?? null, siteRows);
    return { siteId: site.id, siteName: site.name, targetCount: coverage.targetCount, covered: coverage.covered, finalized: coverage.finalized };
  });
  const stale = scopeResponses(input.rows, input.scope, { status: 'en_cours', questionnaire: null, olderThanDays: STALE_DAYS }, now);
  const lastReceivedAt = inScope.reduce<string | null>((max, row) => (max == null || row.receivedAt > max ? row.receivedAt : max), null);
  return {
    coverage: computeCoverage(scopeTargets, inScope),
    series: cumulativeSeries(inScope),
    bySite,
    versions: versionCounts(inScope),
    staleInProgress: stale.length,
    lastReceivedAt,
  };
}
