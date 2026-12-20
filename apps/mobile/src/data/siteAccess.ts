import { useCallback } from 'react';
import { create } from 'zustand';
import { getDatabase } from './db';
import { useAuthStore } from '../stores/useAuthStore';
import { accessFor, canActOnSite, type AccessReason, type ActScope, type FieldAssignment } from './siteAccessRules';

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
  return raw.flatMap((r) => {
    const o = (r ?? {}) as Record<string, unknown>;
    if (typeof o.profileId !== 'string' || typeof o.siteId !== 'string' || typeof o.secteurId !== 'string') return [];
    return [
      {
        profileId: o.profileId,
        fullName: typeof o.fullName === 'string' ? o.fullName : 'Agent',
        siteId: o.siteId,
        secteurId: o.secteurId,
        isChef: o.isChef === true,
        siteCooperativeIds: Array.isArray(o.siteCooperativeIds) ? o.siteCooperativeIds.map(String) : [],
      },
    ];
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
  return canActOnSite({ role, siteId, assignedSiteIds, siteCreatedByMe: !!siteId && ownSiteIds.includes(siteId) });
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
  });
}

/** The signed-in agent's sector and cooperatives, if the administrator assigned them. */
export function useMyAssignment(): FieldAssignment | null {
  const accountId = useAuthStore((s) => s.user?.id ?? null);
  const team = useSiteAccess((s) => s.team);
  return (accountId && team?.find((m) => m.profileId === accountId)) || null;
}

export function myAssignmentNow(): FieldAssignment | null {
  const accountId = useAuthStore.getState().user?.id ?? null;
  return (accountId && useSiteAccess.getState().team?.find((m) => m.profileId === accountId)) || null;
}

/** The access check for any planter or cooperative, kept current with the stores. */
export function useAccessChecker(): (scope: ActScope) => AccessReason {
  const role = useAuthStore((s) => s.userRole || s.profile?.role || null);
  const assignedSiteIds = useSiteAccess((s) => s.assignedSiteIds);
  const ownSiteIds = useSiteAccess((s) => s.ownSiteIds);
  const assignment = useMyAssignment();
  return useCallback(
    (scope: ActScope) =>
      accessFor({
        role,
        scope,
        assignedSiteIds,
        siteCreatedByMe: !!scope.siteId && ownSiteIds.includes(scope.siteId),
        assignment,
      }),
    [role, assignedSiteIds, ownSiteIds, assignment]
  );
}

/** Why the signed-in user may only read this planter or cooperative ('ok' when he can act). */
export function useAccessReason(scope: ActScope | null | undefined): AccessReason {
  const check = useAccessChecker();
  return scope ? check(scope) : 'ok';
}

/**
 * Trainings: one of a cooperative follows that cooperative; one without cooperative (older ones,
 * or a site list) only the site rule (same as the server, can_act_on_formation).
 */
export function useTrainingAccess(siteId: string | null | undefined, siteCooperativeId: string | null | undefined): AccessReason {
  const check = useAccessChecker();
  const siteOk = useCanActOnSite(siteId);
  if (siteCooperativeId) return check({ siteId, siteCooperativeId });
  return siteOk ? 'ok' : 'site';
}

/** Can the signed-in user record data for this planter (site, sector, cooperative)? */
export function useCanActOnPlanter(scope: ActScope | null | undefined): boolean {
  return useAccessReason(scope) === 'ok';
}

/** Same check outside React. */
export function accessReasonNow(scope: ActScope): AccessReason {
  const { userRole, profile } = useAuthStore.getState();
  const { assignedSiteIds, ownSiteIds } = useSiteAccess.getState();
  return accessFor({
    role: userRole || profile?.role || null,
    scope,
    assignedSiteIds,
    siteCreatedByMe: !!scope.siteId && ownSiteIds.includes(scope.siteId),
    assignment: myAssignmentNow(),
  });
}

/** Planter read from this phone's database, then the same check. Unknown planter: the site rule. */
export async function accessReasonForPlanterNow(planteurId: string | null | undefined, siteId: string | null | undefined): Promise<AccessReason> {
  if (!planteurId) return accessReasonNow({ siteId });
  const db = await getDatabase();
  const row = await db
    .getFirstAsync<{ site_id: string; secteur_id: string | null; site_cooperative_id: string | null }>(
      `SELECT site_id, secteur_id, site_cooperative_id FROM planteurs WHERE id = ?`,
      [planteurId]
    )
    .catch(() => null);
  if (!row) return accessReasonNow({ siteId });
  return accessReasonNow({ siteId: row.site_id, secteurId: row.secteur_id, siteCooperativeId: row.site_cooperative_id });
}

export const NOT_ASSIGNED_MESSAGE =
  'Vous pouvez consulter ce site, mais vous n’y êtes pas affecté : seules les personnes affectées peuvent y enregistrer des données.';

export const OTHER_SECTOR_MESSAGE =
  'Vous pouvez consulter ce planteur, mais il est dans un autre secteur que le vôtre : seuls les agents de son secteur peuvent enregistrer pour lui.';
export const OTHER_COOPERATIVE_MESSAGE =
  'Vous pouvez consulter, mais vous n’êtes pas affecté à cette coopérative : seuls ses agents peuvent y enregistrer des données.';

/** The « Consultation seule » explanation for a reason. */
export function readOnlyMessage(reason: AccessReason): string {
  if (reason === 'sector') return OTHER_SECTOR_MESSAGE;
  if (reason === 'cooperative') return OTHER_COOPERATIVE_MESSAGE;
  return NOT_ASSIGNED_MESSAGE;
}

/** Names of the sectors and cooperatives kept on this phone (for the administrator screens). */
export async function loadPlaceNames(): Promise<{ sectors: Map<string, string>; cooperatives: Map<string, string> }> {
  const db = await getDatabase();
  const [sectors, coops] = await Promise.all([
    db.getAllAsync<{ id: string; code: string; name: string }>(`SELECT id, code, name FROM secteurs`).catch(() => []),
    db.getAllAsync<{ id: string; code: string; name: string }>(`SELECT id, code, name FROM site_cooperatives`).catch(() => []),
  ]);
  return {
    sectors: new Map(sectors.map((s) => [s.id, s.name || s.code])),
    cooperatives: new Map(coops.map((c) => [c.id, c.name || c.code])),
  };
}
