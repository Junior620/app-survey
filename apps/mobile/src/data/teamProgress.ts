import type { FieldAssignment } from './siteAccessRules';

/** What the chef's « Mon équipe » screen counts, from this phone's copy of the cooperative. */
export type TeamPlanter = { id: string; secteurId: string; siteCooperativeId: string | null };
export type TeamResponse = {
  accountId: string;
  targetId: string | null;
  templateKey: string;
  status: string;
  updatedAt: string;
  campaignId: string | null;
};
export type TeamCoop = { id: string; name: string };

export type MemberProgress = {
  member: FieldAssignment;
  /** Cooperatives the member works on (all of them for the chef). */
  cooperatives: TeamCoop[];
  /** Planters of the sector in those cooperatives. */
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
  coops: readonly TeamCoop[];
  planters: readonly TeamPlanter[];
  consentedPlanterIds: ReadonlySet<string>;
  responses: readonly TeamResponse[];
  annualTemplateKey: string;
  campaignId: string | null;
}): { members: MemberProgress[]; uncoveredCoops: TeamCoop[] } {
  const inCampaign = (r: TeamResponse) => !input.campaignId || r.campaignId === input.campaignId;
  const annualDone = new Set(
    input.responses
      .filter((r) => r.templateKey === input.annualTemplateKey && r.status === 'submitted' && r.targetId && inCampaign(r))
      .map((r) => r.targetId as string)
  );

  const members = input.members.map((member) => {
    const cooperatives = member.isChef ? [...input.coops] : input.coops.filter((c) => member.siteCooperativeIds.includes(c.id));
    const coopIds = new Set(cooperatives.map((c) => c.id));
    const mine = input.planters.filter(
      (p) => p.secteurId === member.secteurId && (member.isChef || (p.siteCooperativeId != null && coopIds.has(p.siteCooperativeId)))
    );
    const own = input.responses.filter((r) => r.accountId === member.profileId);
    const last = own.reduce<string | null>((max, r) => (max == null || r.updatedAt > max ? r.updatedAt : max), null);
    return {
      member,
      cooperatives,
      planters: mine.length,
      consented: mine.filter((p) => input.consentedPlanterIds.has(p.id)).length,
      annualDone: mine.filter((p) => annualDone.has(p.id)).length,
      submittedByMember: own.filter((r) => r.status === 'submitted' && inCampaign(r)).length,
      lastActivity: last,
    };
  });

  // Cooperatives no (non chef) agent works on: only the chef covers them.
  const covered = new Set(input.members.filter((m) => !m.isChef).flatMap((m) => m.siteCooperativeIds));
  const uncoveredCoops = input.coops.filter((c) => !covered.has(c.id));
  return { members, uncoveredCoops };
}
