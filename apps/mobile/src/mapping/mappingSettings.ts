/**
 * Mapping settings of a cooperative (set by the admin, read by every phone), with the defaults
 * used before any setting is saved. Pure functions (tested with node:test).
 */

export type MappingSettings = {
  /** Accuracy levels, in metres: ≤ excellent, ≤ acceptable, ≤ weak (justified), beyond: blocked. */
  accuracyExcellentM: number;
  accuracyAcceptableM: number;
  accuracyWeakM: number;
  /** Walked contour: default rule for automatic points. */
  autoKind: 'distance' | 'time';
  autoDistanceM: number;
  autoIntervalS: number;
  /** Averaged point: minimum and maximum sampling time. */
  pointMinS: number;
  pointMaxS: number;
  /** Overlaps smaller than this share of the plot are ignored (GPS jitter along a shared edge). */
  overlapTolerancePct: number;
  /** Measured vs declared area gap shown to the validator. */
  areaGapPct: number;
  /**
   * External GNSS receivers (Bluetooth) reach Android as mock locations. When allowed, such
   * positions are accepted and marked as coming from an external receiver.
   */
  allowExternalGnss: boolean;
};

export const DEFAULT_MAPPING_SETTINGS: MappingSettings = {
  accuracyExcellentM: 5,
  accuracyAcceptableM: 10,
  accuracyWeakM: 20,
  autoKind: 'distance',
  autoDistanceM: 5,
  autoIntervalS: 10,
  pointMinS: 10,
  pointMaxS: 30,
  overlapTolerancePct: 2,
  areaGapPct: 30,
  allowExternalGnss: false,
};

const num = (v: unknown, fallback: number, min: number, max: number): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v.replace(',', '.')) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

/** Reads stored settings: unknown or out-of-range values fall back to sensible bounds. */
export function resolveMappingSettings(raw: unknown): MappingSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_MAPPING_SETTINGS;
  const excellent = num(r.accuracyExcellentM, d.accuracyExcellentM, 1, 30);
  const acceptable = num(r.accuracyAcceptableM, d.accuracyAcceptableM, excellent, 50);
  const weak = num(r.accuracyWeakM, d.accuracyWeakM, acceptable, 100);
  const pointMin = num(r.pointMinS, d.pointMinS, 5, 120);
  return {
    accuracyExcellentM: excellent,
    accuracyAcceptableM: acceptable,
    accuracyWeakM: weak,
    autoKind: r.autoKind === 'time' ? 'time' : r.autoKind === 'distance' ? 'distance' : d.autoKind,
    autoDistanceM: num(r.autoDistanceM, d.autoDistanceM, 1, 50),
    autoIntervalS: num(r.autoIntervalS, d.autoIntervalS, 1, 120),
    pointMinS: pointMin,
    pointMaxS: num(r.pointMaxS, d.pointMaxS, pointMin, 300),
    overlapTolerancePct: num(r.overlapTolerancePct, d.overlapTolerancePct, 0, 50),
    areaGapPct: num(r.areaGapPct, d.areaGapPct, 5, 200),
    allowExternalGnss: r.allowExternalGnss === true,
  };
}

export type AccuracyLevel = 'excellent' | 'acceptable' | 'weak' | 'blocked' | 'unknown';

export function accuracyLevel(
  accuracyM: number | null | undefined,
  s: Pick<MappingSettings, 'accuracyExcellentM' | 'accuracyAcceptableM' | 'accuracyWeakM'> = DEFAULT_MAPPING_SETTINGS
): AccuracyLevel {
  if (accuracyM == null || !Number.isFinite(accuracyM)) return 'unknown';
  if (accuracyM <= s.accuracyExcellentM) return 'excellent';
  if (accuracyM <= s.accuracyAcceptableM) return 'acceptable';
  if (accuracyM <= s.accuracyWeakM) return 'weak';
  return 'blocked';
}

export const ACCURACY_LEVEL_LABEL: Record<AccuracyLevel, string> = {
  excellent: 'Bonne précision',
  acceptable: 'Précision acceptable',
  weak: 'Précision faible : justification demandée',
  blocked: 'Précision trop faible : capture bloquée',
  unknown: 'Précision inconnue',
};

/** Reasons offered when a point is taken with a weak accuracy. */
export const WEAK_ACCURACY_REASONS = [
  'Couvert végétal dense',
  'Relief ou vallée encaissée',
  'Météo (nuages, pluie)',
  'Bâtiment ou obstacle proche',
] as const;
