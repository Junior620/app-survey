/**
 * French formats for the portal. Every date and time is shown in Africa/Douala,
 * whatever the time zone of the browser.
 */

export const TIME_ZONE = 'Africa/Douala';

const dateFmt = new Intl.DateTimeFormat('fr-FR', {
  timeZone: TIME_ZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

const timeFmt = new Intl.DateTimeFormat('fr-FR', {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const dayKeyFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function toDate(value: string | Date | null | undefined): Date | null {
  if (value == null || value === '') return null;
  const date = typeof value === 'string' ? new Date(value) : value;
  return Number.isNaN(date.getTime()) ? null : date;
}

/** JJ/MM/AAAA, or « — » when unknown. */
export function formatDate(value: string | Date | null | undefined): string {
  const date = toDate(value);
  return date ? dateFmt.format(date) : '—';
}

/** JJ/MM/AAAA à HH:MM (heure de Douala). */
export function formatDateTime(value: string | Date | null | undefined): string {
  const date = toDate(value);
  return date ? `${dateFmt.format(date)} à ${timeFmt.format(date)}` : '—';
}

/** HH:MM (heure de Douala). */
export function formatTime(value: string | Date | null | undefined): string {
  const date = toDate(value);
  return date ? timeFmt.format(date) : '—';
}

/** Calendar day (AAAA-MM-JJ) in Douala, used to group by day. */
export function doualaDay(value: string | Date): string {
  const date = toDate(value);
  return date ? dayKeyFmt.format(date) : '';
}

/** AAAA-MM-JJ → JJ/MM/AAAA without going through a time zone. */
export function formatDayKey(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : day;
}

const numberFmt = (digits: number) =>
  new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: digits });

/** Narrow no-break spaces from Intl become ordinary no-break spaces, for stable tests and fonts. */
function nbsp(text: string): string {
  return text.replace(/\u202f/g, '\u00a0');
}

export function formatNumber(value: number, digits = 0): string {
  return nbsp(numberFmt(digits).format(value));
}

/** 0.625 → « 62,5 % ». */
export function formatPercent(ratio: number, digits = 1): string {
  return `${formatNumber(Math.round(ratio * 100 * 10 ** digits) / 10 ** digits, digits)}\u00a0%`;
}

export function formatFcfa(value: number): string {
  return `${formatNumber(Math.round(value))}\u00a0FCFA`;
}

export function formatKg(value: number): string {
  return `${formatNumber(value, 1)}\u00a0kg`;
}

export function formatHa(value: number): string {
  return `${formatNumber(value, 2)}\u00a0ha`;
}
