import type { FieldAssignment } from './siteAccessRules';

/**
 * What the administrator screens of the phone show about the field agents (migrations 025 and 033):
 * who works on a sector, the assignment of an account, the accounts list.
 * Pure: names come from this phone's copy of the sites and sectors.
 */

/** Agents of a sector. The ADG is on every one: he is not repeated there. */
export function agentsOfSector(team: readonly FieldAssignment[], secteurId: string): FieldAssignment[] {
  return team.filter((m) => m.secteurId === secteurId).sort((a, b) => a.fullName.localeCompare(b.fullName, 'fr'));
}

/** « Marie, Paul » — or the text for nobody. */
export function agentNames(agents: readonly FieldAssignment[], nobody = 'Aucun agent affecté'): string {
  return agents.length === 0 ? nobody : agents.map((a) => a.fullName).join(', ');
}

export type PlaceNames = { sites: ReadonlyMap<string, string>; sectors: ReadonlyMap<string, string> };

/** « ADG · Tous les sites » or « Nkongsamba · Secteur principal ». */
export function describeAssignment(member: FieldAssignment, names: PlaceNames): string {
  if (member.isChef) return 'ADG · Tous les sites';
  return `${names.sites.get(member.siteId) ?? 'Site'} · ${names.sectors.get(member.secteurId) ?? 'Secteur'}`;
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
