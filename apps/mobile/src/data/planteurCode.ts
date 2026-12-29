/**
 * Automatic codes on the planter form: planters are numbered per site (NKG-0001, NKG-0002…)
 * and their plots are named P1, P2, P3… The agent no longer types them.
 */

/** Site code reduced to letters and digits, used as the planter code prefix. */
export function planteurCodePrefix(siteCode: string): string {
  const clean = siteCode.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return clean || 'P';
}

/** Next free number after the highest one already used with this prefix. */
export function nextPlanteurCode(siteCode: string, existingCodes: string[]): string {
  const prefix = planteurCodePrefix(siteCode);
  const pattern = new RegExp(`^${prefix}-([0-9]+)$`, 'i');
  let max = 0;
  for (const code of existingCodes) {
    const m = pattern.exec(code.trim());
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix}-${String(max + 1).padStart(4, '0')}`;
}

/** Plot name from its position: P1 for the first, P2 for the second… */
export function parcelleName(index: number): string {
  return `P${index + 1}`;
}

/** Plot code, unique for the account: the planter code followed by the plot name. */
export function parcelleCode(planteurCode: string, index: number): string {
  return `${planteurCode.trim()}-${parcelleName(index)}`;
}

/** Position (0-based) of the next plot after the highest P-number already used: P1, P2 → 2, i.e. P3. */
export function nextParcelleIndex(existingNames: string[]): number {
  let max = 0;
  for (const name of existingNames) {
    const m = /^P([0-9]+)$/i.exec(name.trim());
    if (m) max = Math.max(max, Number(m[1]));
  }
  return Math.max(max, existingNames.length);
}

/** 'M' / 'F' from the stored sex (« M », « Masculin », « Homme », « F », « Féminin », « Femme »…). */
export function planterSexCode(value: unknown): 'M' | 'F' | null {
  const v = String(value ?? '').trim().toUpperCase();
  if (!v) return null;
  if (v === 'M' || v.startsWith('MASC') || v.startsWith('HOM')) return 'M';
  if (v === 'F' || v.startsWith('FEM') || v.startsWith('FÉM')) return 'F';
  return null;
}

/** Year of birth on 4 digits giving an age between 10 and 110, or null. */
export function parseBirthYear(value: string, thisYear = new Date().getFullYear()): number | null {
  const t = value.trim();
  if (!/^\d{4}$/.test(t)) return null;
  const age = thisYear - Number(t);
  return age >= 10 && age <= 110 ? Number(t) : null;
}

/**
 * National identity card number typed by the agent, cleaned (capitals, no space, dot or dash), or
 * null when it does not look like one: 6 to 30 letters and digits, with at least one digit.
 */
export function cleanIdNumber(value: string): string | null {
  const t = value.replace(/[\s.\-/]/g, '').toUpperCase();
  return /^[A-Z0-9]{6,30}$/.test(t) && /\d/.test(t) ? t : null;
}

/**
 * Phone number typed by the agent, cleaned (spaces, dots and dashes removed, « + » kept in
 * front), or null when it does not look like a phone number (8 to 15 digits).
 */
export function cleanPhoneNumber(value: string): string | null {
  const trimmed = value.trim();
  const plus = trimmed.startsWith('+') || trimmed.startsWith('00');
  const digits = trimmed.replace(/^00/, '').replace(/[^0-9]/g, '');
  if (digits.length < 8 || digits.length > 15) return null;
  return plus ? `+${digits}` : digits;
}
