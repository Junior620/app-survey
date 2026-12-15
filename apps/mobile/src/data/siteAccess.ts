import { create } from 'zustand';
import { getDatabase } from './db';
import { useAuthStore } from '../stores/useAuthStore';
import { canActOnSite } from './siteAccessRules';

const key = (accountId: string) => `my_sites:${accountId}`;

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
  load: (accountId: string) => Promise<void>;
};

export const useSiteAccess = create<SiteAccessState>((set) => ({
  accountId: null,
  assignedSiteIds: null,
  ownSiteIds: [],
  load: async (accountId) => {
    const assigned = await readAssignedSiteIds(accountId).catch(() => null);
    const db = await getDatabase();
    const own = await db
      .getAllAsync<{ id: string }>(`SELECT id FROM sites WHERE account_id = ?`, [accountId])
      .catch(() => [] as { id: string }[]);
    set({ accountId, assignedSiteIds: assigned, ownSiteIds: own.map((r) => r.id) });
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

export const NOT_ASSIGNED_MESSAGE =
  'Vous pouvez consulter ce site, mais vous n’y êtes pas affecté : seules les personnes affectées peuvent y enregistrer des données.';
