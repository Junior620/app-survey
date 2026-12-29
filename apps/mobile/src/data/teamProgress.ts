import type { FieldAssignment } from './siteAccessRules';

/** What the ADG's « Mon équipe » screen counts, from this phone's copy of every site. */
export type TeamPlanter = { id: string; secteurId: string };
export type TeamResponse = {
  accountId: string;
  targetId: string | null;
  templateKey: string;
  status: string;
  updatedAt: string;
  campaignId: string | null;
};
export type TeamSector = { id: string; name: string };

export type MemberProgress = {
  member: FieldAssignment;
  /** Planters of his usual sector (of every site for an ADG). */
  planters: number;
  /** ...whose consent was taken (accepted). */
  consented: number;
  /** ...whose annual survey is finalized (this campaign, when there is one). */
  annualDone: number;
  /** Surveys the member finalized himself (this campaign, when there is one). */
  submittedByMember: number;
  /** Last survey the member saved, on this phone's copy. */
  lastActivity: string | null;
};

export function teamProgress(input: {
  members: readonly FieldAssignment[];
  sectors: readonly TeamSector[];
  planters: readonly TeamPlanter[];
  consentedPlanterIds: ReadonlySet<string>;
  responses: readonly TeamResponse[];
  annualTemplateKey: string;
  campaignId: string | null;
}): { members: MemberProgress[]; uncoveredSectors: TeamSector[] } {
  const inCampaign = (r: TeamResponse) => !input.campaignId || r.campaignId === input.campaignId;
  const annualDone = new Set(
    input.responses
      .filter((r) => r.templateKey === input.annualTemplateKey && r.status === 'submitted' && r.targetId && inCampaign(r))
      .map((r) => r.targetId as string)
  );

  const members = input.members.map((member) => {
    const mine = input.planters.filter((p) => member.isChef || p.secteurId === member.secteurId);
    const own = input.responses.filter((r) => r.accountId === member.profileId);
    const last = own.reduce<string | null>((max, r) => (max == null || r.updatedAt > max ? r.updatedAt : max), null);
    return {
      member,
      planters: mine.length,
      consented: mine.filter((p) => input.consentedPlanterIds.has(p.id)).length,
      annualDone: mine.filter((p) => annualDone.has(p.id)).length,
      submittedByMember: own.filter((r) => r.status === 'submitted' && inCampaign(r)).length,
      lastActivity: last,
    };
  });

  // Sectors with no agent: only the ADG covers them.
  const covered = new Set(input.members.map((m) => m.secteurId));
  return { members, uncoveredSectors: input.sectors.filter((s) => !covered.has(s.id)) };
}
