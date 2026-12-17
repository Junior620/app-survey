/** Name shown in the lists: « Prénoms Nom », else the code. */
export function planterDisplayName(p: { prenoms?: string | null; nom?: string | null; code?: string | null }): string {
  const full = `${p.prenoms ?? ''} ${p.nom ?? ''}`.trim().replace(/\s+/g, ' ');
  return full || p.code || '';
}

/** One collator for every sort: building it on each comparison is very slow on the phone. */
let collator: Intl.Collator | null = null;
function compareNames(a: string, b: string): number {
  collator ??= new Intl.Collator('fr', { sensitivity: 'base', numeric: true });
  return collator.compare(a, b);
}

/** Alphabetical order of the shown name, ignoring case and accents (« émile » next to « Emile »). */
export function sortByPlanterName<T extends { prenoms?: string | null; nom?: string | null; code?: string | null }>(rows: T[]): T[] {
  // Each name is built once, not twice per comparison (900 planters: ~20 000 comparisons).
  const keyed = rows.map((row) => ({ row, name: planterDisplayName(row) }));
  keyed.sort((a, b) => compareNames(a.name, b.name));
  return keyed.map((k) => k.row);
}
