/**
 * Small French display helpers shared by the screens: decimal comma, plurals, status labels.
 * Pure functions (no locale store), so they are tested directly.
 */

/** 2.5 → « 2,5 ». */
export function decimalFr(value: number, digits: number): string {
  return value.toFixed(digits).replace('.', ',');
}

/** Distance or GPS precision: « 4,2 m » under 10 m, « 37 m » above; « — » when unknown. */
export function formatMeters(value: number | null | undefined): string {
  return value == null ? '—' : `${decimalFr(value, value < 10 ? 1 : 0)} m`;
}

/** File size: « 3,4 Mo » under 10 Mo, « 120 Mo » above. */
export function formatMegabytes(bytes: number): string {
  return `${decimalFr(bytes / 1_000_000, bytes < 10_000_000 ? 1 : 0)} Mo`;
}

/** Area in hectares with one decimal: « 2,0 ha ». */
export function formatHectares(value: number): string {
  return `${decimalFr(value, 1)} ha`;
}

/** « 1 planteur », « 3 planteurs », « 0 planteur » (French: 0 and 1 are singular). */
export function plural(count: number, singular: string, pluralForm?: string): string {
  return `${count} ${Math.abs(count) < 2 ? singular : pluralForm ?? `${singular}s`}`;
}

export type StatusKind = 'planteur' | 'seance' | 'secteur' | 'formation' | 'generic';

const LABELS: Record<StatusKind, Record<string, string>> = {
  planteur: { active: 'Actif', archived: 'Archivé', inactive: 'Inactif', deleted: 'Supprimé' },
  seance: { planned: 'Planifiée', in_progress: 'En cours', open: 'En cours', closed: 'Enregistrée', cancelled: 'Annulée' },
  secteur: { active: 'Actif', archived: 'Archivé', inactive: 'Inactif' },
  formation: {
    planned: 'En cours',
    in_progress: 'En cours',
    submitted: 'Soumise',
    completed: 'Soumise',
    closed: 'Soumise',
    cancelled: 'Annulée',
  },
  generic: {
    active: 'Actif',
    archived: 'Archivé',
    pending: 'En attente',
    draft: 'Brouillon',
    open: 'Ouvert',
    closed: 'Clôturé',
    resolved: 'Résolu',
    cancelled: 'Annulé',
    submitted: 'Soumis',
  },
};

/** French label of a stored status code; an unknown code is shown with a capital letter. */
export function statusLabel(kind: StatusKind, status: string | null | undefined): string {
  if (!status) return '—';
  const known = LABELS[kind][status] ?? LABELS.generic[status];
  if (known) return known;
  const text = status.replace(/_/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}
