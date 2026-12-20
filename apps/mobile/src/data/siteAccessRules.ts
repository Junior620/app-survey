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

/**
 * Sector and cooperatives of a field agent (migration 025, field_team()). A chef works on every
 * cooperative of the site; an agent only on siteCooperativeIds.
 */
export type FieldAssignment = {
  profileId: string;
  fullName: string;
  siteId: string;
  secteurId: string;
  isChef: boolean;
  siteCooperativeIds: string[];
};

/** Where a planter (or a cooperative, without sector) sits. */
export type ActScope = {
  siteId: string | null | undefined;
  secteurId?: string | null;
  siteCooperativeId?: string | null;
};

/** 'ok', or why the agent may only read: not his site, another sector, not his cooperative. */
export type AccessReason = 'ok' | 'site' | 'sector' | 'cooperative';

/**
 * Same rule as the server (can_act_on_cooperative, migration 025):
 * - the site rule above first;
 * - no assignment (or one on another site): the site rule is enough;
 * - a planter of another sector of the agent's site: read only;
 * - chef: every cooperative; agent: his cooperatives (a planter without cooperative: read only).
 * A cooperative screen passes no sector: only the cooperative counts.
 */
export function accessFor(input: {
  role: string | null | undefined;
  scope: ActScope;
  assignedSiteIds: readonly string[] | null;
  siteCreatedByMe?: boolean;
  assignment: FieldAssignment | null;
}): AccessReason {
  const { role, scope, assignment } = input;
  if (!canActOnSite({ role, siteId: scope.siteId, assignedSiteIds: input.assignedSiteIds, siteCreatedByMe: input.siteCreatedByMe })) {
    return 'site';
  }
  if (!isSiteScopedRole(role) || !assignment || !scope.siteId || scope.siteId !== assignment.siteId) return 'ok';
  if (scope.secteurId && scope.secteurId !== assignment.secteurId) return 'sector';
  if (assignment.isChef) return 'ok';
  return scope.siteCooperativeId && assignment.siteCooperativeIds.includes(scope.siteCooperativeId) ? 'ok' : 'cooperative';
}

/** Cooperatives of the site this assignment covers (all of them for a chef). */
export function assignedCooperativeIds(assignment: FieldAssignment | null, siteId: string, siteCooperativeIds: readonly string[]): string[] | null {
  if (!assignment || assignment.siteId !== siteId) return null;
  return assignment.isChef ? [...siteCooperativeIds] : siteCooperativeIds.filter((id) => assignment.siteCooperativeIds.includes(id));
}

/** The agents of the chef's sector (himself excluded), chefs first. */
export function sectorTeam(team: readonly FieldAssignment[], chef: FieldAssignment): FieldAssignment[] {
  return team.filter((member) => member.secteurId === chef.secteurId && member.profileId !== chef.profileId);
}
