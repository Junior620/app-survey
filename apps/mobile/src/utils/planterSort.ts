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

/** First letter of the shown name, without accent (« É » → « E »); « # » for a digit or a sign. */
export function planterInitial(p: { prenoms?: string | null; nom?: string | null; code?: string | null }): string {
  const first = planterDisplayName(p).normalize('NFD').replace(/[̀-ͯ]/g, '').charAt(0).toUpperCase();
  return /[A-Z]/.test(first) ? first : '#';
}

/**
 * Planters sorted by shown name and cut into letter groups (A, B, C…) for long lists:
 * with 100 planters the agent sees where they are and jumps by letter.
 */
export function groupByInitial<T extends { prenoms?: string | null; nom?: string | null; code?: string | null }>(
  rows: T[]
): Array<{ title: string; data: T[] }> {
  const groups: Array<{ title: string; data: T[] }> = [];
  for (const row of sortByPlanterName(rows)) {
    const title = planterInitial(row);
    const last = groups[groups.length - 1];
    if (last && last.title === title) last.data.push(row);
    else groups.push({ title, data: [row] });
  }
  // « # » (names starting with a digit or a sign) goes last.
  return [...groups.filter((g) => g.title !== '#'), ...groups.filter((g) => g.title === '#')];
}
