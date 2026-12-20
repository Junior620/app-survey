/**
 * Phones on which the app runs (migration 023): what the portal shows and how it sorts them.
 * Pure functions, tested in devices.test.ts.
 */
import { displayLogin } from './admin';

export type DeviceRow = {
  installationId: string;
  accountId: string | null;
  fullName: string | null;
  role: string | null;
  siteNames: string[];
  platform: string | null;
  osVersion: string | null;
  brand: string | null;
  model: string | null;
  appVersion: string | null;
  buildNumber: string | null;
  pendingCount: number;
  firstSeenAt: string;
  lastSeenAt: string;
  lastSyncAt: string | null;
  /** Login identifier of the account, joined in the portal from the accounts list (not sent by web_devices). */
  login?: string | null;
};

/**
 * Adds each phone's login identifier. The server keeps the last account signed in on a phone,
 * so a phone belongs to one identifier, and an identifier can have several phones.
 */
export function attachLogins(rows: DeviceRow[], users: Array<{ id: string; email: string }>): DeviceRow[] {
  const logins = new Map(users.map((u) => [u.id, displayLogin(u.email)]));
  return rows.map((r) => ({ ...r, login: r.accountId ? (logins.get(r.accountId) ?? null) : null }));
}

/** Number of phones per account id, for the accounts list. */
export function countByAccount(rows: DeviceRow[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const r of rows) if (r.accountId) counts.set(r.accountId, (counts.get(r.accountId) ?? 0) + 1);
  return counts;
}

/** A phone not seen online for this many days is flagged: lost, broken, or the agent stopped. */
export const SILENT_DAYS = 7;

export type DeviceState = 'active' | 'silent' | 'outdated';

const DAY_MS = 24 * 60 * 60 * 1000;

export function daysSince(iso: string | null, now: Date): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : Math.max(0, Math.floor((now.getTime() - t) / DAY_MS));
}

/** « 1.2.10 » > « 1.2.9 »; the build number breaks ties. Unknown versions sort first. */
export function compareVersions(a: Pick<DeviceRow, 'appVersion' | 'buildNumber'>, b: Pick<DeviceRow, 'appVersion' | 'buildNumber'>): number {
  const parts = (v: string | null) => (v ?? '').split(/[.-]/).map((p) => Number.parseInt(p, 10) || 0);
  const pa = parts(a.appVersion);
  const pb = parts(b.appVersion);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return (Number.parseInt(a.buildNumber ?? '', 10) || 0) - (Number.parseInt(b.buildNumber ?? '', 10) || 0);
}

/** The newest app version seen on any phone: the one the others should be updated to. */
export function latestVersion(rows: DeviceRow[]): Pick<DeviceRow, 'appVersion' | 'buildNumber'> | null {
  const known = rows.filter((r) => r.appVersion);
  if (known.length === 0) return null;
  return known.reduce((best, r) => (compareVersions(r, best) > 0 ? r : best));
}

export function versionLabel(row: Pick<DeviceRow, 'appVersion' | 'buildNumber'>): string {
  if (!row.appVersion) return 'Version inconnue';
  return row.buildNumber ? `${row.appVersion} (${row.buildNumber})` : row.appVersion;
}

export function deviceState(row: DeviceRow, latest: Pick<DeviceRow, 'appVersion' | 'buildNumber'> | null, now: Date): DeviceState {
  const silent = (daysSince(row.lastSeenAt, now) ?? 0) >= SILENT_DAYS;
  if (silent) return 'silent';
  if (latest && row.appVersion && compareVersions(row, latest) < 0) return 'outdated';
  return 'active';
}

export function deviceName(row: Pick<DeviceRow, 'brand' | 'model' | 'platform'>): string {
  const brand = row.brand ? row.brand.charAt(0).toUpperCase() + row.brand.slice(1) : '';
  const model = row.model ?? '';
  const name = model.toLowerCase().startsWith(brand.toLowerCase()) ? model : `${brand} ${model}`.trim();
  return name || (row.platform === 'ios' ? 'iPhone' : row.platform === 'android' ? 'Téléphone Android' : 'Appareil inconnu');
}

export function systemLabel(row: Pick<DeviceRow, 'platform' | 'osVersion'>): string {
  if (row.platform === 'android') {
    // Platform.Version on Android is the API level (34 = Android 14).
    const api = Number.parseInt(row.osVersion ?? '', 10);
    const release = ANDROID_RELEASES[api];
    return release ? `Android ${release}` : row.osVersion ? `Android (API ${row.osVersion})` : 'Android';
  }
  if (row.platform === 'ios') return row.osVersion ? `iOS ${row.osVersion}` : 'iOS';
  return row.platform ?? 'Système inconnu';
}

const ANDROID_RELEASES: Record<number, string> = {
  26: '8', 27: '8.1', 28: '9', 29: '10', 30: '11', 31: '12', 32: '12L', 33: '13', 34: '14', 35: '15', 36: '16', 37: '17',
};

export type DeviceSummary = { total: number; active: number; silent: number; outdated: number; pending: number };

export function summarize(rows: DeviceRow[], now: Date): DeviceSummary {
  const latest = latestVersion(rows);
  const states = rows.map((r) => deviceState(r, latest, now));
  return {
    total: rows.length,
    active: states.filter((s) => s === 'active').length,
    silent: states.filter((s) => s === 'silent').length,
    outdated: states.filter((s) => s === 'outdated').length,
    pending: rows.reduce((n, r) => n + (r.pendingCount > 0 ? 1 : 0), 0),
  };
}

export function matchesDevice(row: DeviceRow, search: string): boolean {
  const q = search.trim().toLocaleLowerCase('fr');
  if (!q) return true;
  return [row.fullName, row.login, deviceName(row), row.appVersion, ...row.siteNames].some((v) => (v ?? '').toLocaleLowerCase('fr').includes(q));
}
