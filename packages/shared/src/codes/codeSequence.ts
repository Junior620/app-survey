/**
 * Codes given automatically to new sites, sectors and cooperatives: a prefix and the next number
 * (SITE1, SITE2…, S1, S2…, COOP1, COOP2…). Shared by the phone and the web portal.
 */
export const CODE_PREFIX = {
  site: 'SITE',
  secteur: 'S',
  cooperative: 'COOP',
} as const;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * The code after the highest one already used with this prefix. Archived items count too, so a
 * code is never given twice. Codes typed by hand in another form (« C », « NORD ») are ignored.
 */
export function nextSequentialCode(prefix: string, existing: Iterable<string | null | undefined>): string {
  const pattern = new RegExp(`^${escapeRegExp(prefix)}[-_ ]?0*(\\d+)$`, 'i');
  let highest = 0;
  for (const code of existing) {
    const match = pattern.exec((code ?? '').trim());
    if (!match) continue;
    const n = Number(match[1]);
    if (Number.isSafeInteger(n) && n > highest) highest = n;
  }
  return `${prefix}${highest + 1}`;
}
