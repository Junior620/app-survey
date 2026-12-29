import { create } from 'zustand';
import { getDatabase } from './db';
import { useAuthStore } from '../stores/useAuthStore';
import { canActOnSite, type FieldAssignment } from './siteAccessRules';

const key = (accountId: string) => `my_sites:${accountId}`;
const teamKey = (accountId: string) => `field_team:${accountId}`;

/** Assigned field agents of the cooperative (migration 025, field_team()), as last received; null if never. */
export async function readFieldTeam(accountId: string): Promise<FieldAssignment[] | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ value: string }>(`SELECT value FROM meta WHERE key = ?`, [teamKey(accountId)]);
  if (!row?.value) return null;
  try {
    const parsed = JSON.parse(row.value) as unknown;
    return Array.isArray(parsed) ? (parsed as FieldAssignment[]) : null;
  } catch {
    return null;
  }
}

export async function saveFieldTeam(accountId: string, team: FieldAssignment[]): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    `INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [teamKey(accountId), JSON.stringify(team)]
  );
  useSiteAccess.setState({ accountId, team });
}

/** Normalises the field_team() reply; anything unexpected is dropped. */
export function parseFieldTeam(raw: unknown): FieldAssignment[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((r): FieldAssignment[] => {
    const o = (r ?? {}) as Record<string, unknown>;
    if (typeof o.profileId !== 'string') return [];
    const who = { profileId: o.profileId, fullName: typeof o.fullName === 'string' ? o.fullName : 'Agent' };
    // An ADG assigned before migration 033 still has a site there: it no longer counts.
    if (o.isChef === true) return [{ ...who, isChef: true, siteId: null, secteurId: null }];
    if (typeof o.siteId !== 'string' || typeof o.secteurId !== 'string') return [];
    return [{ ...who, isChef: false, siteId: o.siteId, secteurId: o.secteurId }];
  });
}

/** Sites the administrator assigned to this account (profile_sites), as last received; null if never. */
export async function readAssignedSiteIds(accountId: string): Promise<string[] | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ value: string }>(`SELECT value FROM meta WHERE key = ?`, [key(accountId)]);
  if (!row?.value) return null;
  try {
    const parsed = JSON.parse(row.value) as unknown;
    return Array.isArray(parsed) ? parsed.map(String) : null;
  } catch {
    return null;
  }
}

export async function saveAssignedSiteIds(accountId: string, siteIds: string[]): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    `INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key(accountId), JSON.stringify(siteIds)]
  );
  useSiteAccess.setState({ accountId, assignedSiteIds: siteIds });
}

type SiteAccessState = {
  accountId: string | null;
  assignedSiteIds: string[] | null;
  /** Sites created on this phone by this account (assigned to their creator on the server). */
  ownSiteIds: string[];
  /** Assigned field agents of the cooperative; null before the first sync with migration 025. */
  team: FieldAssignment[] | null;
  load: (accountId: string) => Promise<void>;
};

export const useSiteAccess = create<SiteAccessState>((set) => ({
  accountId: null,
  assignedSiteIds: null,
  ownSiteIds: [],
  team: null,
  load: async (accountId) => {
    const assigned = await readAssignedSiteIds(accountId).catch(() => null);
    const team = await readFieldTeam(accountId).catch(() => null);
    const db = await getDatabase();
    const own = await db
      .getAllAsync<{ id: string }>(`SELECT id FROM sites WHERE account_id = ?`, [accountId])
      .catch(() => [] as { id: string }[]);
    set({ accountId, assignedSiteIds: assigned, ownSiteIds: own.map((r) => r.id), team });
  },
}));

/** Can the signed-in user record or change data on this site? (Reading is always allowed.) */
export function useCanActOnSite(siteId: string | null | undefined): boolean {
  const role = useAuthStore((s) => s.userRole || s.profile?.role || null);
  const assignedSiteIds = useSiteAccess((s) => s.assignedSiteIds);
  const ownSiteIds = useSiteAccess((s) => s.ownSiteIds);
  const isAdg = useMyAssignment()?.isChef === true;
  return canActOnSite({ role, siteId, assignedSiteIds, siteCreatedByMe: !!siteId && ownSiteIds.includes(siteId), isAdg });
}

/** Same check outside React (navigation helpers). */
export function canActOnSiteNow(siteId: string | null | undefined): boolean {
  const { userRole, profile } = useAuthStore.getState();
  const { assignedSiteIds, ownSiteIds } = useSiteAccess.getState();
  return canActOnSite({
    role: userRole || profile?.role || null,
    siteId,
    assignedSiteIds,
    siteCreatedByMe: !!siteId && ownSiteIds.includes(siteId),
    isAdg: myAssignmentNow()?.isChef === true,
  });
}

/** The signed-in agent's assignment, if the administrator made one. */
export function useMyAssignment(): FieldAssignment | null {
  const accountId = useAuthStore((s) => s.user?.id ?? null);
  const team = useSiteAccess((s) => s.team);
  return (accountId && team?.find((m) => m.profileId === accountId)) || null;
}

export function myAssignmentNow(): FieldAssignment | null {
  const accountId = useAuthStore.getState().user?.id ?? null;
  return (accountId && useSiteAccess.getState().team?.find((m) => m.profileId === accountId)) || null;
}

/** Same check for a planter, on the site this phone knows for him. Unknown planter: the site given. */
export async function canActOnPlanterNow(planteurId: string | null | undefined, siteId: string | null | undefined): Promise<boolean> {
  if (!planteurId) return canActOnSiteNow(siteId);
  const db = await getDatabase();
  const row = await db
    .getFirstAsync<{ site_id: string }>(`SELECT site_id FROM planteurs WHERE id = ?`, [planteurId])
    .catch(() => null);
  return canActOnSiteNow(row?.site_id ?? siteId);
}

export const NOT_ASSIGNED_MESSAGE =
  'Vous pouvez consulter ce site, mais vous n’y êtes pas affecté : seules les personnes affectées peuvent y enregistrer des données.';

/** Names of the sites and sectors kept on this phone (administrator screens, « Mon équipe »). */
export async function loadPlaceNames(): Promise<{ sites: Map<string, string>; sectors: Map<string, string> }> {
  const db = await getDatabase();
  const [sites, sectors] = await Promise.all([
    db.getAllAsync<{ id: string; code: string; name: string }>(`SELECT id, code, name FROM sites`).catch(() => []),
    db.getAllAsync<{ id: string; code: string; name: string }>(`SELECT id, code, name FROM secteurs`).catch(() => []),
  ]);
  return {
    sites: new Map(sites.map((s) => [s.id, s.name || s.code])),
    sectors: new Map(sectors.map((s) => [s.id, s.name || s.code])),
  };
}
