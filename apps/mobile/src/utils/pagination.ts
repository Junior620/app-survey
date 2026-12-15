/** Planters shown per page in the long lists. */
export const PAGE_SIZE = 20;

/**
 * One page of a list: the rows to show, the page number kept within bounds (a search that
 * leaves fewer rows brings the agent back to the last page) and the « 21–40 sur 100 » range.
 */
export function paginate<T>(rows: readonly T[], page: number, size = PAGE_SIZE) {
  const pageCount = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(Math.max(1, Math.floor(page) || 1), pageCount);
  const start = (current - 1) * size;
  const items = rows.slice(start, start + size);
  return {
    items,
    page: current,
    pageCount,
    from: items.length ? start + 1 : 0,
    to: start + items.length,
    total: rows.length,
  };
}
