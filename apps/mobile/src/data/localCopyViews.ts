// What the read-only screens show of this phone's copy: the counts of the visitor's home and the
// sustainability search. Pure (no database import), so the SQL can be tested with node:sqlite.
import { planterDisplayName, sortByPlanterName } from '../utils/planterSort';
import { fold } from './fieldTeamView';

export type CooperativeCounts = { sites: number; planteurs: number; parcelles: number; parcellesCartographiees: number };

/** Mapped: a point or a contour was saved, as on the « Cartographie » screen. It says nothing about EUDR. */
export const COOPERATIVE_COUNTS_SQL = `SELECT
  (SELECT COUNT(*) FROM sites WHERE status = 'active') AS sites,
  (SELECT COUNT(*) FROM planteurs WHERE status = 'active') AS planteurs,
  (SELECT COUNT(*) FROM parcelles WHERE status = 'active') AS parcelles,
  (SELECT COUNT(*) FROM parcelles WHERE status = 'active'
     AND mapping_status IN ('point_only', 'contour_complete', 'pending_validation', 'validated')) AS parcellesCartographiees`;

export type SearchPlanter = {
  id: string;
  code: string;
  nom: string | null;
  prenoms: string | null;
  siteName: string | null;
  cooperativeName: string | null;
};

export type SearchPlot = {
  id: string;
  code: string;
  name: string | null;
  mappingStatus: string | null;
  superficieMesureeHa: number | null;
  siteName: string | null;
  planteurCode: string | null;
  planteurNom: string | null;
  planteurPrenoms: string | null;
};

export const SEARCH_PLANTERS_SQL = `SELECT p.id, p.code, p.nom, p.prenoms, s.name AS siteName, c.name AS cooperativeName
  FROM planteurs p
  LEFT JOIN sites s ON s.id = p.site_id
  LEFT JOIN site_cooperatives c ON c.id = p.site_cooperative_id AND c.status = 'active'
  WHERE p.status = 'active'`;

export const SEARCH_PLOTS_SQL = `SELECT p.id, p.code, p.name, p.mapping_status AS mappingStatus,
    p.superficie_mesuree_ha AS superficieMesureeHa, s.name AS siteName,
    pl.code AS planteurCode, pl.nom AS planteurNom, pl.prenoms AS planteurPrenoms
  FROM parcelles p
  LEFT JOIN sites s ON s.id = p.site_id
  LEFT JOIN planteurs pl ON pl.id = p.planteur_id
  WHERE p.status = 'active'
  ORDER BY p.code`;

export type SearchableCopy = { planters: SearchPlanter[]; plots: SearchPlot[] };

/** Below this, almost every planter matches. */
export const SEARCH_MIN_LETTERS = 2;

export const plotOwnerName = (plot: SearchPlot): string =>
  planterDisplayName({ code: plot.planteurCode, nom: plot.planteurNom, prenoms: plot.planteurPrenoms });

/**
 * Planters by name or code, plots by code, name or planter. Every word typed must be found, in any
 * order, ignoring case and accents. Null while there are too few letters to search.
 */
export function searchLocalCopy(copy: SearchableCopy, query: string): SearchableCopy | null {
  const typed = fold(query.trim());
  if (typed.length < SEARCH_MIN_LETTERS) return null;
  const words = typed.split(/\s+/);
  const matches = (...parts: Array<string | null>) => {
    const text = fold(parts.filter(Boolean).join(' '));
    return words.every((word) => text.includes(word));
  };
  return {
    planters: sortByPlanterName(copy.planters.filter((p) => matches(p.prenoms, p.nom, p.code))),
    plots: copy.plots.filter((p) => matches(p.code, p.name, p.planteurPrenoms, p.planteurNom, p.planteurCode)),
  };
}
