import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { accessFor, assignedCooperativeIds, canActOnSite, sectorTeam, type ActScope, type FieldAssignment } from './siteAccessRules';

describe('actions limitées au site affecté', () => {
  it('lets an agent act on an assigned site only', () => {
    const assignedSiteIds = ['A'];
    assert.equal(canActOnSite({ role: 'AGENT_TERRAIN', siteId: 'A', assignedSiteIds }), true);
    assert.equal(canActOnSite({ role: 'AGENT_TERRAIN', siteId: 'B', assignedSiteIds }), false);
    assert.equal(canActOnSite({ role: 'RESPONSABLE_SITE', siteId: 'B', assignedSiteIds }), false);
  });

  it('keeps the cooperative-wide roles free and the auditor read-only', () => {
    assert.equal(canActOnSite({ role: 'ADMIN', siteId: 'B', assignedSiteIds: ['A'] }), true);
    assert.equal(canActOnSite({ role: 'RESPONSABLE_DURABILITE', siteId: 'B', assignedSiteIds: [] }), true);
    assert.equal(canActOnSite({ role: 'AUDITEUR', siteId: 'A', assignedSiteIds: ['A'] }), false);
  });

  it('does not block before the first sync, nor on a site made on this phone', () => {
    assert.equal(canActOnSite({ role: 'AGENT_TERRAIN', siteId: 'B', assignedSiteIds: null }), true);
    assert.equal(canActOnSite({ role: 'AGENT_TERRAIN', siteId: 'B', assignedSiteIds: ['A'], siteCreatedByMe: true }), true);
  });
});

describe('affectation par secteur et coopératives', () => {
  const agent: FieldAssignment = { profileId: 'a', fullName: 'Agent', siteId: 'S', secteurId: 'S1', isChef: false, siteCooperativeIds: ['CA'] };
  const chef: FieldAssignment = { ...agent, profileId: 'c', fullName: 'Chef', isChef: true, siteCooperativeIds: [] };
  const run = (assignment: FieldAssignment | null, scope: ActScope, role = 'AGENT_TERRAIN') =>
    accessFor({ role, scope, assignedSiteIds: ['S'], assignment });

  it("un agent n'enregistre que pour sa coopérative et son secteur", () => {
    assert.equal(run(agent, { siteId: 'S', secteurId: 'S1', siteCooperativeId: 'CA' }), 'ok');
    assert.equal(run(agent, { siteId: 'S', secteurId: 'S1', siteCooperativeId: 'CB' }), 'cooperative');
    assert.equal(run(agent, { siteId: 'S', secteurId: 'S2', siteCooperativeId: 'CA' }), 'sector');
    assert.equal(run(agent, { siteId: 'S', secteurId: 'S1', siteCooperativeId: null }), 'cooperative');
    // A cooperative screen has no sector: only the cooperative counts.
    assert.equal(run(agent, { siteId: 'S', siteCooperativeId: 'CA' }), 'ok');
    assert.equal(run(agent, { siteId: 'X' }), 'site');
  });

  it('un chef couvre toutes les coopératives de son secteur', () => {
    assert.equal(run(chef, { siteId: 'S', secteurId: 'S1', siteCooperativeId: 'CB' }), 'ok');
    assert.equal(run(chef, { siteId: 'S', secteurId: 'S1', siteCooperativeId: null }), 'ok');
    assert.equal(run(chef, { siteId: 'S', secteurId: 'S2', siteCooperativeId: 'CA' }), 'sector');
  });

  it("sans affectation, ou pour l'administrateur, la règle du site suffit", () => {
    assert.equal(run(null, { siteId: 'S', secteurId: 'S2', siteCooperativeId: 'CB' }), 'ok');
    assert.equal(run(agent, { siteId: 'S', secteurId: 'S2', siteCooperativeId: 'CB' }, 'ADMIN'), 'ok');
    assert.equal(run(agent, { siteId: 'S', siteCooperativeId: 'CA' }, 'AUDITEUR'), 'site');
  });

  it("coopératives couvertes et équipe du chef", () => {
    assert.deepEqual(assignedCooperativeIds(agent, 'S', ['CA', 'CB']), ['CA']);
    assert.deepEqual(assignedCooperativeIds(chef, 'S', ['CA', 'CB']), ['CA', 'CB']);
    assert.equal(assignedCooperativeIds(agent, 'X', ['CA']), null);
    const other = { ...agent, profileId: 'o', secteurId: 'S2' };
    assert.deepEqual(sectorTeam([chef, agent, other], chef).map((m) => m.profileId), ['a']);
  });
});
