import type { AgeRange, Period } from './types';

const YEAR_MS = 365.2425 * 24 * 60 * 60 * 1000;

function years(fromIso: string, toIso: string): number {
  return (Date.parse(toIso) - Date.parse(fromIso)) / YEAR_MS;
}

/**
 * Age in completed years during a period, from the age (completed years) declared at the visit.
 * Someone aged A at visit V was born in (V − (A+1) y, V − A y]; at a moment t their exact age is
 * in [A − (V−t), A + 1 − (V−t)). Over the whole period [debut, fin] the completed age is between
 * floor(A − (V−debut)) and ceil(A + 1 − (V−fin)) − 1. Unknown age gives null (never « adult »).
 */
export function ageRangeDuring(ageAtVisit: number | null, visitDate: string, period: Period): AgeRange {
  if (ageAtVisit == null || !Number.isFinite(ageAtVisit) || ageAtVisit < 0) return null;
  const lower = ageAtVisit - years(period.debut, visitDate);
  const upper = ageAtVisit + 1 - years(period.fin, visitDate);
  const min = Math.max(0, Math.floor(lower + 1e-9));
  const max = Math.max(min, Math.ceil(upper - 1e-9) - 1);
  return { min, max };
}

/** VRAI: under the limit for the whole period. INCONNU: possibly. FAUX: never. */
export function underAge(range: AgeRange, limit: number): 'VRAI' | 'INCONNU' | 'FAUX' {
  if (!range) return 'INCONNU';
  if (range.max < limit) return 'VRAI';
  if (range.min < limit) return 'INCONNU';
  return 'FAUX';
}

export function shiftDays(iso: string, days: number): string {
  return new Date(Date.parse(iso) + days * 24 * 60 * 60 * 1000).toISOString();
}

/** The questionnaire period « au cours des 12 derniers mois » ending on the visit day. */
export function last12Months(visitDate: string): Period {
  return { debut: shiftDays(visitDate, -365), fin: visitDate };
}
