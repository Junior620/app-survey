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
 * - assigned sites not known yet (never synced): yes, the server still refuses foreign sites;
 * - otherwise only an assigned site, or a site this account created on the phone.
 */
export function canActOnSite(input: {
  role: string | null | undefined;
  siteId: string | null | undefined;
  assignedSiteIds: readonly string[] | null;
  siteCreatedByMe?: boolean;
}): boolean {
  if (input.role === 'AUDITEUR') return false;
  if (!isSiteScopedRole(input.role)) return true;
  if (!input.siteId) return true;
  if (input.siteCreatedByMe) return true;
  if (input.assignedSiteIds == null) return true;
  return input.assignedSiteIds.includes(input.siteId);
}
