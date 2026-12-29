import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { teamProgress } from './teamProgress';
import type { FieldAssignment } from './siteAccessRules';

const adg: FieldAssignment = { profileId: 'adg', fullName: 'ADG', siteId: null, secteurId: null, isChef: true };
const agent: FieldAssignment = { profileId: 'a1', fullName: 'Agent 1', siteId: 'S', secteurId: 'S1', isChef: false };
const sectors = [
  { id: 'S1', name: 'Secteur 1' },
  { id: 'T1', name: 'Autre site' },
];
const planters = [
  { id: 'p1', secteurId: 'S1' },
  { id: 'p2', secteurId: 'S1' },
  { id: 'p3', secteurId: 'S1' },
  { id: 'p4', secteurId: 'T1' },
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

describe("avancement de l'équipe de l’ADG", () => {
  const result = teamProgress({
    members: [adg, agent],
    sectors,
    planters,
    consentedPlanterIds: new Set(['p1', 'p3', 'p4']),
    responses: [
      r('a1', 'p1', 'submitted', '2026-12-18T10:00:00Z'),
      r('a1', 'p2', 'draft', '2026-12-19T09:00:00Z'),
      r('a1', 'p2', 'submitted', '2026-11-01T09:00:00Z', 'c25'),
      r('adg', 'p3', 'submitted', '2026-12-10T09:00:00Z'),
      r('adg', 'p4', 'submitted', '2026-12-11T09:00:00Z', 'c26', 'enquete-menage'),
    ],
    annualTemplateKey: annual,
    campaignId: 'c26',
  });

  it("compte les planteurs du secteur de l'agent", () => {
    const a = result.members.find((m) => m.member.profileId === 'a1')!;
    assert.equal(a.planters, 3);
    assert.equal(a.consented, 2);
    assert.equal(a.annualDone, 2, "p2 n'est finalisé que dans l'ancienne campagne");
    assert.equal(a.submittedByMember, 1);
    assert.equal(a.lastActivity, '2026-12-19T09:00:00Z');
  });

  it("l'ADG couvre tous les sites", () => {
    const c = result.members.find((m) => m.member.profileId === 'adg')!;
    assert.equal(c.planters, 4);
    assert.equal(c.consented, 3);
    assert.equal(c.annualDone, 2);
    assert.equal(c.submittedByMember, 2);
  });

  it('signale les secteurs sans agent', () => {
    assert.deepEqual(result.uncoveredSectors.map((s) => s.name), ['Autre site']);
  });
});
