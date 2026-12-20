/**
 * Minimal reader of the stored hierarchical response (meta.answers / meta.rosters of the
 * payload, see apps/mobile/src/survey/responseTree.ts). Only active answers are read: a hidden
 * branch or a removed roster row never feeds a rule.
 */
export type StoredAnswerLike = { value: unknown; activity?: { active: boolean } };
export type RowLike = {
  rowId: string;
  sourceValue?: string;
  activity?: { active: boolean };
  answers: Record<string, StoredAnswerLike>;
  rosters?: Record<string, RowLike[]>;
};
export type TreeLike = { answers: Record<string, StoredAnswerLike>; rosters: Record<string, RowLike[]> };

const isActive = (a: { activity?: { active: boolean } } | undefined) => a?.activity?.active !== false;

/** Reads the tree out of a stored payload (`{ ...flat, meta: { responseShape, answers, rosters } }`). */
export function treeFromPayload(payload: unknown): TreeLike | null {
  if (!payload || typeof payload !== 'object') return null;
  const p = payload as Record<string, unknown>;
  const meta = (p.meta ?? null) as Record<string, unknown> | null;
  if (meta && typeof meta.answers === 'object' && typeof meta.rosters === 'object') {
    return { answers: meta.answers as TreeLike['answers'], rosters: meta.rosters as TreeLike['rosters'] };
  }
  if (typeof p.answers === 'object' && typeof p.rosters === 'object') return p as unknown as TreeLike;
  return null;
}

export function activeRows(tree: TreeLike | RowLike, rosterKey: string): RowLike[] {
  return (tree.rosters?.[rosterKey] ?? []).filter((row) => isActive(row));
}

export function allRows(tree: TreeLike | RowLike, rosterKey: string): RowLike[] {
  return tree.rosters?.[rosterKey] ?? [];
}

/** The active value, or undefined when the question was not answered or its branch is hidden. */
export function value(holder: { answers: Record<string, StoredAnswerLike> }, key: string): unknown {
  const a = holder.answers[key];
  if (!a || !isActive(a)) return undefined;
  const v = a.value;
  if (v === null || v === '' || (Array.isArray(v) && v.length === 0)) return undefined;
  return v;
}

export function codes(holder: { answers: Record<string, StoredAnswerLike> }, key: string): string[] {
  const v = value(holder, key);
  if (v === undefined) return [];
  return (Array.isArray(v) ? v : [v]).map(String);
}

export function code(holder: { answers: Record<string, StoredAnswerLike> }, key: string): string | null {
  const v = value(holder, key);
  if (v === undefined || Array.isArray(v)) return Array.isArray(v) && v.length ? String(v[0]) : null;
  return String(v);
}

export function num(holder: { answers: Record<string, StoredAnswerLike> }, key: string): number | null {
  const v = value(holder, key);
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

export function text(holder: { answers: Record<string, StoredAnswerLike> }, key: string): string | null {
  const v = value(holder, key);
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}
