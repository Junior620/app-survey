import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { agentNames, agentsOfCooperative, agentsOfSector, describeAssignment, filterUsers, unassignedAgents } from './fieldTeamView';
import type { FieldAssignment } from './siteAccessRules';

const chef: FieldAssignment = { profileId: 'c', fullName: 'Chef Awa', siteId: 'S', secteurId: 'S1', isChef: true, siteCooperativeIds: [] };
const paul: FieldAssignment = { profileId: 'p', fullName: 'Paul', siteId: 'S', secteurId: 'S1', isChef: false, siteCooperativeIds: ['CA'] };
const zoe: FieldAssignment = { profileId: 'z', fullName: 'Zoé', siteId: 'S', secteurId: 'S2', isChef: false, siteCooperativeIds: ['CB'] };
const team = [paul, zoe, chef];
const names = { sectors: new Map([['S1', 'Secteur principal']]), cooperatives: new Map([['CA', 'SOCOPROCATO']]) };

describe('écrans administrateur : agents par coopérative et par secteur', () => {
  it('une coopérative : le chef du site puis ses agents', () => {
    assert.deepEqual(agentsOfCooperative(team, 'S', 'CA').map((m) => m.profileId), ['c', 'p']);
    assert.deepEqual(agentsOfCooperative(team, 'S', 'CB').map((m) => m.profileId), ['c', 'z']);
    assert.deepEqual(agentsOfCooperative(team, 'X', 'CA'), []);
    assert.equal(agentNames(agentsOfCooperative(team, 'S', 'CA')), 'Chef Awa (chef), Paul');
    assert.equal(agentNames([]), 'Aucun agent affecté');
  });

  it('un secteur : ses agents, chef en tête', () => {
    assert.deepEqual(agentsOfSector(team, 'S1').map((m) => m.profileId), ['c', 'p']);
  });

  it("résume l'affectation d'un compte", () => {
    assert.equal(describeAssignment(chef, names), 'Secteur principal · Agent chef');
    assert.equal(describeAssignment(paul, names), 'Secteur principal · SOCOPROCATO');
    assert.equal(describeAssignment(zoe, names), 'Secteur · Coopérative inconnue');
  });
});

describe('liste des comptes : filtres et recherche', () => {
  const users = [
    { id: 'c', fullName: 'Chef Awa', email: 'awa@agent.scpb.invalid', role: 'AGENT_TERRAIN' },
    { id: 'n', fullName: 'Nouvel Agent', email: 'nouvel@agent.scpb.invalid', role: 'AGENT_TERRAIN' },
    { id: 'a', fullName: 'Admin Élodie', email: 'admin@x.cm', role: 'ADMIN' },
  ];
  const describe_ = (id: string) => (id === 'c' ? 'Secteur principal · Agent chef' : '');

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
    assert.deepEqual(find('agent chef'), ['c']);
    assert.deepEqual(find('nouvel@'), ['n']);
  });
});
