import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { agentNames, agentsOfSector, describeAssignment, filterUsers, unassignedAgents } from './fieldTeamView';
import type { FieldAssignment } from './siteAccessRules';

const adg: FieldAssignment = { profileId: 'c', fullName: 'Awa', siteId: null, secteurId: null, isChef: true };
const paul: FieldAssignment = { profileId: 'p', fullName: 'Paul', siteId: 'S', secteurId: 'S1', isChef: false };
const zoe: FieldAssignment = { profileId: 'z', fullName: 'Zoé', siteId: 'S', secteurId: 'S2', isChef: false };
const team = [paul, zoe, adg];
const names = { sites: new Map([['S', 'Nkongsamba']]), sectors: new Map([['S1', 'Secteur principal']]) };

describe('écrans administrateur : agents par secteur', () => {
  it('un secteur : ses agents, sans répéter l’ADG', () => {
    assert.equal(agentNames(agentsOfSector(team, 'S1')), 'Paul');
    assert.equal(agentNames(agentsOfSector(team, 'S3')), 'Aucun agent affecté');
  });

  it("résume l'affectation d'un compte", () => {
    assert.equal(describeAssignment(adg, names), 'ADG · Tous les sites');
    assert.equal(describeAssignment(paul, names), 'Nkongsamba · Secteur principal');
    assert.equal(describeAssignment(zoe, names), 'Nkongsamba · Secteur');
  });
});

describe('liste des comptes : filtres et recherche', () => {
  const users = [
    { id: 'c', fullName: 'Awa', email: 'awa@agent.scpb.invalid', role: 'AGENT_TERRAIN' },
    { id: 'n', fullName: 'Nouvel Agent', email: 'nouvel@agent.scpb.invalid', role: 'AGENT_TERRAIN' },
    { id: 'a', fullName: 'Admin Élodie', email: 'admin@x.cm', role: 'ADMIN' },
  ];
  const describe_ = (id: string) => (id === 'c' ? 'ADG · Tous les sites' : '');

  it('filtre par rôle, et les agents sans secteur', () => {
    const run = (role: Parameters<typeof filterUsers>[1]['role'], t: FieldAssignment[] | null = team) =>
      filterUsers(users, { role, search: '', team: t, describe: describe_ }).map((u) => u.id);
    assert.deepEqual(run('all'), ['c', 'n', 'a']);
    assert.deepEqual(run('ADMIN'), ['a']);
    assert.deepEqual(run('unassigned'), ['n']);
    assert.deepEqual(run('unassigned', null), [], 'serveur sans affectations : rien à signaler');
    assert.equal(unassignedAgents(users, team), 1);
    assert.equal(unassignedAgents(users, null), null);
  });

  it('cherche sans accents dans le nom, l’identifiant et l’affectation', () => {
    const find = (search: string) => filterUsers(users, { role: 'all', search, team, describe: describe_ }).map((u) => u.id);
    assert.deepEqual(find('elodie'), ['a']);
    assert.deepEqual(find('adg'), ['c']);
    assert.deepEqual(find('nouvel@'), ['n']);
  });
});
