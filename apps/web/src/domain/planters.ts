import { ANNUAL_TEMPLATE_KEY } from './indicators';
import type { ResponseRow, SiteRef, TargetCandidate } from './types';

/** Where a planter stands for the annual survey of the campaign. */
export type AnnualState = 'finalisee' | 'en_cours' | 'aucune';

export type PlanterRow = {
  id: string;
  code: string;
  name: string | null;
  siteId: string;
  siteName: string;
  annual: AnnualState;
  /** Last annual survey received for this planter, whatever its status. */
  lastReceivedAt: string | null;
  agentName: string | null;
  /** The response to open: the latest finalized one, else the latest received. */
  openResponseId: string | null;
  /** Mapped plots of the planter; null when the server cannot tell yet (migration 027). */
  parcels: number | null;
};

/** What web_planters gives (migration 028): a row without the survey to open nor the plots. */
export type PlanterProgress = Omit<PlanterRow, 'openResponseId' | 'parcels'>;

export type SitePlanters = { siteId: string; siteName: string; candidates: TargetCandidate[] };

/**
 * One row per planter of the chosen sites, with the state of its annual survey.
 * Built from two reads of the administrator (planters of each site, annual responses of the
 * scope). web_planters (migration 028) repeats these rules in SQL for « Durabilité et
 * traçabilité », who does not read the surveys; a test compares both.
 */
export function buildPlanterRows(sites: SitePlanters[], responses: ResponseRow[]): PlanterRow[] {
  const byPlanter = new Map<string, ResponseRow[]>();
  for (const r of responses) {
    if (r.templateKey !== ANNUAL_TEMPLATE_KEY || !r.targetId) continue;
    const mine = byPlanter.get(r.targetId);
    if (mine) mine.push(r);
    else byPlanter.set(r.targetId, [r]);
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
        annual: finalized.length > 0 ? 'finalisee' : mine.length > 0 ? 'en_cours' : 'aucune',
        lastReceivedAt: mine[0]?.receivedAt ?? null,
        agentName: open?.agentName ?? null,
        openResponseId: open?.id ?? null,
        parcels: null,
      } satisfies PlanterRow;
    })
  );
}

/** Adds the number of mapped plots; `counts` null when it could not be read. */
export function withParcels(rows: PlanterRow[], counts: ReadonlyMap<string, number> | null): PlanterRow[] {
  return rows.map((r) => ({ ...r, parcels: counts ? (counts.get(r.id) ?? 0) : null }));
}

/**
 * Figures of the Planteurs page and of the Accueil. They count planters, not surveys: a planter
 * surveyed twice counts once, so finalized + remaining = total.
 */
export type PlanterSummary = {
  total: number;
  /** Planters with at least one finalized annual survey in the campaign. */
  finalized: number;
  /** Planters without one, whether their survey is started or not. */
  remaining: number;
  /** Part of `remaining` whose survey is started. */
  inProgress: number;
  /** finalized ÷ total; null without any planter (never 0 % by default). */
  rate: number | null;
  /** Planters without a mapped plot; null when the server cannot tell yet. */
  withoutParcel: number | null;
};

export function summarizePlanters(rows: PlanterRow[]): PlanterSummary {
  const finalized = rows.filter((r) => r.annual === 'finalisee').length;
  return {
    total: rows.length,
    finalized,
    remaining: rows.length - finalized,
    inProgress: rows.filter((r) => r.annual === 'en_cours').length,
    rate: rows.length > 0 ? finalized / rows.length : null,
    withoutParcel: rows.some((r) => r.parcels == null) ? null : rows.filter((r) => r.parcels === 0).length,
  };
}

export type SiteProgress = { siteId: string; siteName: string; total: number; finalized: number; rate: number | null };

/** Progress of each site, in the order of the sites; a site without planters is kept (rate null). */
export function progressBySite(sites: SiteRef[], rows: PlanterRow[]): SiteProgress[] {
  return sites.map((s) => {
    const { total, finalized, rate } = summarizePlanters(rows.filter((r) => r.siteId === s.id));
    return { siteId: s.id, siteName: s.name, total, finalized, rate };
  });
}

/** Views of the list. « restants » = « en_cours » + « aucune ». */
export type PlanterView = 'tous' | 'finalisee' | 'restants' | 'en_cours' | 'aucune';
export const PLANTER_VIEWS: PlanterView[] = ['tous', 'finalisee', 'restants', 'en_cours', 'aucune'];

export function inView(row: PlanterRow, view: PlanterView): boolean {
  if (view === 'tous') return true;
  if (view === 'restants') return row.annual !== 'finalisee';
  return row.annual === view;
}

/** Code or name, case and accents ignored. */
export function matchesSearch(row: PlanterRow, query: string): boolean {
  const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('fr');
  const q = fold(query.trim());
  return !q || fold(`${row.code} ${row.name ?? ''}`).includes(q);
}
