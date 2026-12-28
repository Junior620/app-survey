import type { FieldAssignment } from './siteAccessRules';

/**
 * What the administrator screens of the phone show about the field agents (migration 025):
 * who records on a cooperative or a sector, the assignment of an account, the accounts list.
 * Pure: names come from this phone's copy of the sites, sectors and cooperatives.
 */

const chefFirst = (a: FieldAssignment, b: FieldAssignment) =>
  Number(b.isChef) - Number(a.isChef) || a.fullName.localeCompare(b.fullName, 'fr');

/** Agents who record for a cooperative: the chefs of its site and its own agents. */
export function agentsOfCooperative(team: readonly FieldAssignment[], siteId: string, cooperativeId: string): FieldAssignment[] {
  return team.filter((m) => m.siteId === siteId && (m.isChef || m.siteCooperativeIds.includes(cooperativeId))).sort(chefFirst);
}

/** Agents of a sector, chef first. */
export function agentsOfSector(team: readonly FieldAssignment[], secteurId: string): FieldAssignment[] {
  return team.filter((m) => m.secteurId === secteurId).sort(chefFirst);
}

/** « Marie (chef), Paul » — or the text for nobody. */
export function agentNames(agents: readonly FieldAssignment[], nobody = 'Aucun agent affecté'): string {
  return agents.length === 0 ? nobody : agents.map((a) => (a.isChef ? `${a.fullName} (chef)` : a.fullName)).join(', ');
}

export type PlaceNames = { sectors: ReadonlyMap<string, string>; cooperatives: ReadonlyMap<string, string> };

/** « Secteur principal · Agent chef » or « Secteur principal · Coop A, Coop B ». */
export function describeAssignment(member: FieldAssignment, names: PlaceNames): string {
  const sector = names.sectors.get(member.secteurId) ?? 'Secteur';
  if (member.isChef) return `${sector} · Agent chef`;
  const coops = member.siteCooperativeIds.map((id) => names.cooperatives.get(id) ?? 'Coopérative inconnue');
  return `${sector} · ${coops.join(', ') || 'Aucune coopérative'}`;
}

export type RoleFilter = 'all' | 'AGENT_TERRAIN' | 'RESPONSABLE_DURABILITE' | 'AUDITEUR' | 'ADMIN' | 'unassigned';

export type ListedUser = { id: string; fullName: string; email: string; role: string; region?: string | null };

/** Text compared without case nor accents. */
export const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/**
 * The accounts list: role tab, then the search on name, identifier, region and assignment.
 * « unassigned »: field agents without sector (only when the server knows assignments).
 */
export function filterUsers<U extends ListedUser>(
  users: readonly U[],
  opts: { role: RoleFilter; search: string; team: readonly FieldAssignment[] | null; describe: (id: string) => string }
): U[] {
  const q = fold(opts.search.trim());
  const assigned = new Set((opts.team ?? []).map((m) => m.profileId));
  return users.filter((u) => {
    if (opts.role === 'unassigned') {
      if (!(opts.team && u.role === 'AGENT_TERRAIN' && !assigned.has(u.id))) return false;
    } else if (opts.role !== 'all' && u.role !== opts.role) return false;
    if (!q) return true;
    return fold(`${u.fullName} ${u.email} ${u.region ?? ''} ${opts.describe(u.id)}`).includes(q);
  });
}

/** Field agents with no sector yet (null when the server does not know assignments). */
export function unassignedAgents(users: readonly ListedUser[], team: readonly FieldAssignment[] | null): number | null {
  if (!team) return null;
  const assigned = new Set(team.map((m) => m.profileId));
  return users.filter((u) => u.role === 'AGENT_TERRAIN' && !assigned.has(u.id)).length;
}
