import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { teamProgress } from './teamProgress';
import type { FieldAssignment } from './siteAccessRules';

const chef: FieldAssignment = { profileId: 'chef', fullName: 'Chef', siteId: 'S', secteurId: 'S1', isChef: true, siteCooperativeIds: [] };
const agent: FieldAssignment = { profileId: 'a1', fullName: 'Agent 1', siteId: 'S', secteurId: 'S1', isChef: false, siteCooperativeIds: ['CA'] };
const coops = [
  { id: 'CA', name: 'Coop A' },
  { id: 'CB', name: 'Coop B' },
];
const planters = [
  { id: 'p1', secteurId: 'S1', siteCooperativeId: 'CA' },
  { id: 'p2', secteurId: 'S1', siteCooperativeId: 'CA' },
  { id: 'p3', secteurId: 'S1', siteCooperativeId: 'CB' },
  { id: 'p4', secteurId: 'S2', siteCooperativeId: 'CA' },
];
const annual = 'enquete-annuelle-exploitation';
const r = (accountId: string, targetId: string, status: string, updatedAt: string, campaignId: string | null = 'c26', templateKey = annual) => ({
  accountId,
  targetId,
  templateKey,
  status,
  updatedAt,
  campaignId,
});

describe("avancement de l'équipe du chef", () => {
  const result = teamProgress({
    members: [chef, agent],
    coops,
    planters,
    consentedPlanterIds: new Set(['p1', 'p3', 'p4']),
    responses: [
      r('a1', 'p1', 'submitted', '2026-12-18T10:00:00Z'),
      r('a1', 'p2', 'draft', '2026-12-19T09:00:00Z'),
      r('a1', 'p2', 'submitted', '2026-11-01T09:00:00Z', 'c25'),
      r('chef', 'p3', 'submitted', '2026-12-10T09:00:00Z'),
      r('chef', 'p4', 'submitted', '2026-12-11T09:00:00Z', 'c26', 'enquete-menage'),
    ],
    annualTemplateKey: annual,
    campaignId: 'c26',
  });

  it("compte les planteurs de l'agent : son secteur, ses coopératives", () => {
    const a = result.members.find((m) => m.member.profileId === 'a1')!;
    assert.deepEqual(a.cooperatives.map((c) => c.id), ['CA']);
    assert.equal(a.planters, 2);
    assert.equal(a.consented, 1);
    assert.equal(a.annualDone, 1, "p2 n'est finalisé que dans l'ancienne campagne");
    assert.equal(a.submittedByMember, 1);
    assert.equal(a.lastActivity, '2026-12-19T09:00:00Z');
  });

  it('le chef couvre toutes les coopératives de son secteur', () => {
    const c = result.members.find((m) => m.member.profileId === 'chef')!;
    assert.equal(c.cooperatives.length, 2);
    assert.equal(c.planters, 3, 'p4 est dans un autre secteur');
    assert.equal(c.consented, 2);
    assert.equal(c.annualDone, 2);
    assert.equal(c.submittedByMember, 2);
  });

  it('signale les coopératives sans agent', () => {
    assert.deepEqual(result.uncoveredCoops.map((c) => c.name), ['Coop B']);
  });
});
