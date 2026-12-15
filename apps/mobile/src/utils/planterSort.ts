/** Name shown in the lists: « Prénoms Nom », else the code. */
export function planterDisplayName(p: { prenoms?: string | null; nom?: string | null; code?: string | null }): string {
  const full = `${p.prenoms ?? ''} ${p.nom ?? ''}`.trim().replace(/\s+/g, ' ');
  return full || p.code || '';
}

/** Alphabetical order of the shown name, ignoring case and accents (« émile » next to « Emile »). */
export function sortByPlanterName<T extends { prenoms?: string | null; nom?: string | null; code?: string | null }>(rows: T[]): T[] {
  return [...rows].sort((a, b) =>
    planterDisplayName(a).localeCompare(planterDisplayName(b), 'fr', { sensitivity: 'base', numeric: true })
  );
}
