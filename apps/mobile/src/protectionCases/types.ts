import type {
  CaseCategory,
  CaseStatus,
  FactOrigin,
  FactValue,
  Finding,
  FollowupKind,
  FollowupState,
  MeasureStatus,
  Priority,
} from '@appsurvey/shared/src/protection/followup';

/**
 * Child-protection cases on the phone (migration 032): only those given to the signed-in person, with
 * what a visit needs. No GPS point, telephone number, survey answer, note or history is ever sent here.
 */
export type FieldMeasure = {
  id: string;
  code: string;
  title: string;
  essential: boolean;
  status: MeasureStatus;
  ownerName: string | null;
  objective: string | null;
  provider: string | null;
  dueOn: string | null;
  nextCheckOn: string | null;
  effectiveOn: string | null;
  result: string | null;
  blockReason: string | null;
};
export type FieldFollowup = {
  id: string;
  kind: FollowupKind;
  plannedOn: string | null;
  doneOn: string | null;
  inPerson: boolean | null;
  childInterviewed: boolean | null;
  finding: Finding | null;
  dangerNow: boolean | null;
};
export type FieldFact = { key: string; value: FactValue; factOn: string; origin: FactOrigin };
export type FieldMotif = { regle: string; activite: string | null; on: string };

export type FieldCase = {
  id: string;
  version: number;
  childRef: string;
  firstName: string | null;
  sex: string | null;
  ageAtHouseholdVisit: number | null;
  siteName: string | null;
  secteurName: string | null;
  zoneName: string | null;
  planterCode: string | null;
  planterName: string | null;
  status: CaseStatus;
  priority: Priority;
  category: CaseCategory | null;
  urgent: boolean | null;
  late: boolean | null;
  nextDue: string | null;
  dueOn: string | null;
  restricted: boolean;
  may: { qualify: boolean; support: boolean };
  identifiedOn: string | null;
  cycle: number;
  cycleStartedOn: string | null;
  followupState: FollowupState;
  householdSignals: string[];
  motifs: FieldMotif[];
  facts: FieldFact[];
  measures: FieldMeasure[];
  followups: FieldFollowup[];
};

/** What the person writes. Same keys as the functions of migration 029. */
export type VisitData = {
  kind: FollowupKind;
  doneOn: string;
  inPerson?: boolean;
  childInterviewed?: boolean;
  workElsewhere?: boolean;
  dangerNow?: boolean;
  needsOpen?: boolean;
  contradiction?: boolean;
  finding?: Finding;
  schooling?: string;
  support?: string;
  nextSteps?: string;
  note?: string;
};
export type FactData = { key: string; value: FactValue; factOn: string; origin: FactOrigin; note?: string };
/** Only what changed, so that nothing else of the measure is touched. */
export type MeasureData = {
  status: MeasureStatus;
  effectiveOn?: string;
  nextCheckOn?: string;
  result?: string;
  blockReason?: string;
  setAsideReason?: string;
  replacement?: string;
};
export type EntryContent =
  | { type: 'visit'; /** The visit planned earlier, or null. */ itemId: string | null; data: VisitData }
  | { type: 'fact'; itemId: null; data: FactData }
  | { type: 'measure'; itemId: string; data: MeasureData };

/**
 * A_ENVOYER: waiting for the network. EN_ENVOI: sent, no answer received yet (the same entry is sent
 * again, the server records it once). CONFLIT: the case changed, nothing was written, a person decides.
 * REFUSE: the server explained why. PLUS_CONFIE: the case is no longer given to this person.
 */
export type EntryStatus = 'A_ENVOYER' | 'EN_ENVOI' | 'CONFLIT' | 'REFUSE' | 'PLUS_CONFIE';

export type FieldEntry = EntryContent & {
  /** Made once on the phone: what makes sending twice harmless. */
  key: string;
  caseId: string;
  childRef: string;
  baseVersion: number;
  status: EntryStatus;
  /** Why the server refused it. */
  message: string | null;
  /** What changed in the case meanwhile, in words. */
  changes: string[];
  createdAt: string;
};
