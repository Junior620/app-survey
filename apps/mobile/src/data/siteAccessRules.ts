/**
 * Field agents (and site managers) see every site of the cooperative but act only on the sites
 * the administrator assigned to them. Pure rules, tested with node:test.
 */
export const SITE_SCOPED_ROLES = ['AGENT_TERRAIN', 'RESPONSABLE_SITE'] as const;

export function isSiteScopedRole(role: string | null | undefined): boolean {
  return !role || (SITE_SCOPED_ROLES as readonly string[]).includes(role);
}

/**
 * Can this user record or change data on the site?
 * - roles not limited to sites (admin, sustainability, protection): yes;
 * - the auditor never writes;
 * - the ADG (migration 033): every site, also those created later;
 * - assigned sites not known yet (never synced): yes, the server still refuses foreign sites;
 * - otherwise only an assigned site, or a site this account created on the phone.
 */
export function canActOnSite(input: {
  role: string | null | undefined;
  siteId: string | null | undefined;
  assignedSiteIds: readonly string[] | null;
  siteCreatedByMe?: boolean;
  isAdg?: boolean;
}): boolean {
  if (input.role === 'AUDITEUR') return false;
  if (!isSiteScopedRole(input.role)) return true;
  if (input.isAdg) return true;
  if (!input.siteId) return true;
  if (input.siteCreatedByMe) return true;
  if (input.assignedSiteIds == null) return true;
  return input.assignedSiteIds.includes(input.siteId);
}

/**
 * Assignment of a field agent (field_team()): an ADG (isChef, the server's older name) works on every
 * site and has no site nor sector of his own; an agent works on his whole site, and his sector is
 * only where he mostly works (proposed first, counted in « Mon équipe »).
 */
export type FieldAssignment = {
  profileId: string;
  fullName: string;
} & ({ isChef: true; siteId: null; secteurId: null } | { isChef: false; siteId: string; secteurId: string });
