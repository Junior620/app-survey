import { ANNUAL_TEMPLATE_KEY } from './indicators';
import type { ResponseRow, TargetCandidate } from './types';

/** Where a planter stands for the annual survey of the campaign. */
export type AnnualState = 'finalisee' | 'en_cours' | 'aucune';

export type PlanterRow = {
  id: string;
  code: string;
  name: string | null;
  siteId: string;
  siteName: string;
  targeted: boolean;
  annual: AnnualState;
  /** Last annual survey received for this planter, whatever its status. */
  lastReceivedAt: string | null;
  agentName: string | null;
  /** The response to open: the latest finalized one, else the latest received. */
  openResponseId: string | null;
};

export type PlanterSummary = { total: number; targeted: number; finalized: number; remaining: number };

export type SitePlanters = { siteId: string; siteName: string; candidates: TargetCandidate[] };

/**
 * One row per planter of the chosen sites, with the state of its annual survey.
 * Built from two existing reads (planters of each site with their target flag,
 * annual responses of the scope), so the server needs no new function.
 */
export function buildPlanterRows(sites: SitePlanters[], responses: ResponseRow[]): PlanterRow[] {
  const byPlanter = new Map<string, ResponseRow[]>();
  for (const r of responses) {
    if (r.templateKey !== ANNUAL_TEMPLATE_KEY || !r.targetId) continue;
    byPlanter.set(r.targetId, [...(byPlanter.get(r.targetId) ?? []), r]);
  }
  return sites.flatMap((site) =>
    site.candidates.map((c) => {
      const mine = (byPlanter.get(c.id) ?? []).slice().sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
      const finalized = mine.filter((r) => r.status === 'submitted');
      const open = finalized[0] ?? mine[0] ?? null;
      return {
        id: c.id,
        code: c.code,
        name: c.name || null,
        siteId: site.siteId,
        siteName: site.siteName,
        targeted: c.targeted,
        annual: finalized.length > 0 ? 'finalisee' : mine.length > 0 ? 'en_cours' : 'aucune',
        lastReceivedAt: mine[0]?.receivedAt ?? null,
        agentName: (open ?? mine[0])?.agentName ?? null,
        openResponseId: open?.id ?? null,
      } satisfies PlanterRow;
    })
  );
}

export function summarizePlanters(rows: PlanterRow[]): PlanterSummary {
  return {
    total: rows.length,
    targeted: rows.filter((r) => r.targeted).length,
    finalized: rows.filter((r) => r.annual === 'finalisee').length,
    remaining: rows.filter((r) => r.targeted && r.annual !== 'finalisee').length,
  };
}

export type PlanterTab = 'tous' | 'cibles' | 'restants' | 'hors-cible';
export const PLANTER_TABS: PlanterTab[] = ['tous', 'cibles', 'restants', 'hors-cible'];

export function inTab(row: PlanterRow, tab: PlanterTab): boolean {
  if (tab === 'cibles') return row.targeted;
  if (tab === 'restants') return row.targeted && row.annual !== 'finalisee';
  if (tab === 'hors-cible') return !row.targeted;
  return true;
}

/** Code or name, case and accents ignored. */
export function matchesSearch(row: PlanterRow, query: string): boolean {
  const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('fr');
  const q = fold(query.trim());
  return !q || fold(`${row.code} ${row.name ?? ''}`).includes(q);
}

/**
 * The target lists to save, site by site, when the selected planters are added to
 * or removed from the target. Sites without a change are left out.
 */
export function targetChanges(rows: PlanterRow[], selected: ReadonlySet<string>, add: boolean): Map<string, string[]> {
  const changes = new Map<string, string[]>();
  const sites = new Set(rows.filter((r) => selected.has(r.id) && r.targeted !== add).map((r) => r.siteId));
  for (const siteId of sites) {
    const ids = rows.filter((r) => r.siteId === siteId && (selected.has(r.id) ? add : r.targeted)).map((r) => r.id);
    changes.set(siteId, ids);
  }
  return changes;
}
