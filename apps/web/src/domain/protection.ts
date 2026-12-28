// From its own file: the engine is a CommonJS package.
import {
  addMonths,
  deadlines,
  loadRemediationPolicy,
  needsSpecialisedCircuit,
  nextVisitWindow,
  questionsToAsk,
  severity,
  suggestRemediations,
  type CaseFact,
  type Deadline,
  type MeasureLevel,
  type OpenQuestion,
  type RemediationProposal,
  type ServiceKind,
} from '../../../../packages/clmrs-engine/src/individual/remediation';

/**
 * Child protection in the portal (migrations 024 and 029). Shapes returned by the web_protection_*
 * functions, French labels, and the small pure helpers the pages use. The detection (rules CM-PE), the
 * proposed measures and the deadlines come from packages/clmrs-engine/src/individual, never from here;
 * the figures, the allowed decisions and the closing rule come from the server.
 */
export { addMonths, nextVisitWindow };
export type { Deadline, MeasureLevel, OpenQuestion, RemediationProposal, ServiceKind };

export type Priority = 'IMMEDIATE' | 'ELEVEE' | 'SOUTIEN_SCOLAIRE' | 'AUCUNE';
export type WorkResult = 'INDICES_A_VERIFIER' | 'INDETERMINE' | 'AUCUN_INDICE_RELEVE' | 'NON_EVALUE';
export type Completeness = 'COMPLET' | 'PARTIEL' | 'NON_EVALUABLE' | 'NON_EVALUE';
export type CaseStatus = 'A_QUALIFIER' | 'EN_VERIFICATION' | 'CONFIRME' | 'EN_REMEDIATION' | 'EN_SUIVI' | 'RESOLU' | 'NON_CONFIRME' | 'CLOS';
/** TRAVAIL: a sign of work. PROTECTION: a danger, the child's part is not established. SOCIAL: another need. */
export type CaseCategory = 'TRAVAIL' | 'PROTECTION' | 'SOCIAL';
export type FollowupState = 'NORMAL' | 'SUIVI_IMPOSSIBLE' | 'TRANSFERE';
export type FollowupKind = 'VISITE' | 'SECURITE' | 'ORIENTATION' | 'SOUTIEN_SCOLAIRE' | 'AUTRE';
export type Finding = 'ABSENCE' | 'PERSISTE' | 'INDETERMINE';
export type MeasureStatus = 'PLANIFIEE' | 'EN_COURS' | 'BLOQUEE' | 'REALISEE' | 'VERIFIEE' | 'ECARTEE';
export type FactValue = 'OUI' | 'NON' | 'INCONNU';
export type FactOrigin = 'ENFANT' | 'ADULTE' | 'ECOLE' | 'OBSERVATION' | 'DOCUMENT' | 'COMITE' | 'AUTRE';

// Dashboard ------------------------------------------------------------------------------------------
export type BoardView =
  | 'A_CONFIRMER' | 'OUVERTS' | 'RESOLUS' | 'TOUS_CONFIRMES'
  | 'URGENCES' | 'SANS_PLAN' | 'RETARD' | 'PROTECTION' | 'SOCIAL' | 'A_REVOIR' | 'REPRISE' | 'NON_CONFIRMES';
export type BoardFilters = {
  /** Key of a zone, or « AUCUNE » (Zone à préciser). */
  zone: string | null;
  siteId: string | null;
  siteCooperativeId: string | null;
  campaignId: string | null;
  status: CaseStatus | null;
  rule: string | null;
  /** Account, or « AUCUN ». */
  assigneeId: string | null;
  late: boolean;
  q: string;
};
export type BoardQuery = { ref: string | null; from: string | null; to: string | null; view: BoardView; page: number; filters: BoardFilters };

export type BoardRow = {
  id: string;
  childRef: string;
  /** false: case of the specialised circuit. Only its reference, status and person in charge are sent. */
  canOpen: boolean;
  restricted: boolean;
  status: CaseStatus;
  priority: Priority | null;
  urgent: boolean;
  category: CaseCategory;
  zoneName: string | null;
  zoneSite: string | null;
  siteName: string | null;
  confirmedAt: string | null;
  statusAt: string | null;
  rules: string[];
  assigneeName: string | null;
  followupState: FollowupState;
  measuresTotal: number;
  measuresVerified: number;
  nextDue: string | null;
  late: boolean;
  review: boolean;
  createdAt: string;
};
export type ZoneOption = { key: string; kind: 'VILLAGE' | 'SECTEUR' | 'SITE'; name: string; siteName: string | null; region: string | null; department: string | null; district: string | null };
export type BoardZone = Omit<ZoneOption, 'key' | 'kind' | 'name'> & {
  zoneKey: string | null;
  kind: ZoneOption['kind'] | null;
  name: string | null;
  toConfirm: number;
  open: number;
  resolved: number;
  noPlan: number;
  late: number;
};
export type Stock = Record<
  'toConfirm' | 'open' | 'resolved' | 'unassigned' | 'urgent' | 'noPlan' | 'late' | 'protection' | 'social' | 'notConfirmed' | 'review' | 'recovery' | 'confirmedChildren' | 'children',
  number
>;
export type ProtectionBoard = {
  referenceDate: string;
  periodFrom: string;
  periodTo: string;
  today: string;
  /** false: no child survey was ever received. Figures are then unknown, not zero. */
  available: boolean;
  lastReceivedAt: string | null;
  stock: Stock;
  flows: { confirmed: number; resolved: number; reopened: number };
  /** Children under a survey: denominator of the percentages. */
  children: { evaluated: number; notEvaluable: number };
  zones: BoardZone[];
  coverage: { siteId: string; siteName: string; evaluated: number; cases: number; notEvaluated: number }[];
  total: number;
  page: number;
  pageSize: number;
  items: BoardRow[];
  options: Record<'sites' | 'cooperatives' | 'campaigns', { id: string; name: string }[]>;
  pending: { identities: number; links: number; divergences: number };
};

/** Figures with small numbers hidden by the server (null: hidden). */
export type ShareTable = {
  referenceDate: string;
  threshold: number;
  zones: { name: string; toConfirm: number | null; open: number | null; resolved: number | null }[];
  total: { toConfirm: number | null; open: number | null; resolved: number | null };
};

export const VIEWS: Record<BoardView, { label: string; count: keyof Stock | null; help: string }> = {
  A_CONFIRMER: { label: 'À confirmer', count: 'toConfirm', help: 'Une personne doit encore examiner les faits.' },
  OUVERTS: { label: 'Confirmés ouverts', count: 'open', help: 'Confirmés, en remédiation ou en suivi.' },
  RESOLUS: { label: 'Résolus vérifiés', count: 'resolved', help: 'Déclarés résolus après deux visites favorables.' },
  TOUS_CONFIRMES: { label: 'Tous les cas confirmés', count: null, help: 'Ouverts et résolus.' },
  URGENCES: { label: 'Urgences', count: 'urgent', help: 'Danger signalé et pas encore maîtrisé. Peut aussi figurer dans une autre liste.' },
  SANS_PLAN: { label: 'Confirmés sans plan', count: 'noPlan', help: 'Aucune mesure choisie pour le moment.' },
  RETARD: { label: 'Visites en retard', count: 'late', help: 'Une visite prévue est dépassée, ou plus de 6 mois sans visite.' },
  PROTECTION: { label: 'Dangers à vérifier', count: 'protection', help: 'Exposition à un danger, mais on ne sait pas si l’enfant travaille. Hors du compteur « À confirmer ».' },
  SOCIAL: { label: 'Besoins sociaux isolés', count: 'social', help: 'École, acte de naissance… sans indice de travail.' },
  A_REVOIR: { label: 'Nouveaux signaux à revoir', count: 'review', help: 'Une enquête inquiétante est arrivée après « résolu » ou « non confirmé ».' },
  REPRISE: { label: 'Suivi impossible ou transféré', count: 'recovery', help: 'Dossiers à reprendre : le cas reste ouvert.' },
  NON_CONFIRMES: { label: 'Non confirmés', count: 'notConfirmed', help: 'Examinés, sans travail confirmé.' },
};
export const viewCount = (s: Stock, v: BoardView): number => (v === 'TOUS_CONFIRMES' ? s.open + s.resolved : s[VIEWS[v].count!]);

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** The dashboard lives in the address: coming back from a case keeps the same list. */
export function readBoardQuery(p: URLSearchParams): BoardQuery {
  const text = (k: string) => p.get(k) || null;
  const date = (k: string) => (DAY.test(p.get(k) ?? '') ? p.get(k) : null);
  const view = p.get('vue') as BoardView | null;
  return {
    ref: date('date'),
    from: date('du'),
    to: date('au'),
    view: view && view in VIEWS ? view : 'OUVERTS',
    page: Math.max(1, Number.parseInt(p.get('page') ?? '1', 10) || 1),
    filters: {
      zone: text('zone'),
      siteId: text('site-enquete'),
      siteCooperativeId: text('cooperative'),
      campaignId: text('campagne-enquete'),
      status: text('statut') as CaseStatus | null,
      rule: text('motif'),
      assigneeId: text('responsable'),
      late: p.get('retard') === '1',
      q: p.get('ref') ?? '',
    },
  };
}
/** Same address with some values changed. Any change but the page itself goes back to page 1. */
export function boardSearch(current: URLSearchParams, change: Record<string, string | null>): string {
  const next = new URLSearchParams(current);
  if (!('page' in change)) next.delete('page');
  for (const [k, v] of Object.entries(change)) if (v) next.set(k, v);
  else next.delete(k);
  return next.toString();
}
/** Not « site » and « campagne »: those belong to the header and default to the current campaign. */
export const FILTER_KEYS = ['zone', 'site-enquete', 'cooperative', 'campagne-enquete', 'statut', 'motif', 'responsable', 'retard', 'ref'] as const;

/** Share of a total, or null when there is nothing to divide by (« — » on screen, never 0 %). */
export const share = (part: number, total: number): number | null => (total > 0 ? part / total : null);

export const zoneText = (z: { name: string | null; siteName?: string | null }) => (z.name ? [z.name, z.siteName && z.siteName !== z.name ? z.siteName : null].filter(Boolean).join(', ') : 'Zone à préciser');

// One case ---------------------------------------------------------------------------------------------
/** Same shape as Reason in packages/clmrs-engine/src/individual/types.ts. */
export type Reason = {
  regle: string;
  statut: 'ETABLI' | 'INCERTAIN';
  urgence: Priority;
  source: string;
  questionRef: string;
  ageAuxFaits: { min: number; max: number } | null;
  periode: { debut: string; fin: string } | null;
  fait: string;
  participation: string | null;
  activite: string | null;
};

/** The engine's ChildEvaluation, as stored (only the fields the portal reads). */
export type ChildEvaluationView = {
  memberRowId: string;
  ageAVisite: number | null;
  resultatTravail: WorkResult;
  prioriteProtection: Priority;
  completude: Completeness;
  motifs: Reason[];
  controlesNonResolus: string[];
  contradictions: string[];
  contexte: string[];
  action: string;
  ruleSetVersion: string;
  qualificationHumaine: null | unknown;
};

export type EvaluationEntry = {
  id: string;
  responseId: string;
  responseRevision: number;
  templateKey: string;
  templateVersion: string;
  visitDate: string | null;
  agentName: string | null;
  ruleSetVersion: string;
  engineVersion: string;
  resultat: WorkResult;
  priorite: Priority;
  completude: Completeness;
  mobile: ChildEvaluationView;
  server: ChildEvaluationView | null;
  divergence: boolean | null;
  divergenceDetail: Record<string, [string, string]> | null;
  createdAt: string;
};

export type Followup = {
  id: string;
  kind: FollowupKind;
  cycle: number;
  plannedOn: string | null;
  doneOn: string | null;
  inPerson: boolean | null;
  childInterviewed: boolean | null;
  finding: Finding | null;
  workElsewhere: boolean | null;
  dangerNow: boolean | null;
  needsOpen: boolean | null;
  contradiction: boolean | null;
  schooling: string | null;
  support: string | null;
  nextSteps: string | null;
  note: string | null;
  by: string | null;
  createdAt: string;
};
export type CaseMeasure = {
  id: string;
  code: string;
  title: string;
  reasons: string[];
  policyVersion: string;
  essential: boolean;
  cycle: number;
  status: MeasureStatus;
  ownerId: string | null;
  ownerName: string | null;
  beneficiary: string | null;
  objective: string | null;
  provider: string | null;
  dueOn: string | null;
  nextCheckOn: string | null;
  effectiveOn: string | null;
  costEstimated: number | null;
  costActual: number | null;
  result: string | null;
  blockReason: string | null;
  setAsideReason: string | null;
  replacement: string | null;
  by: string | null;
  createdAt: string;
  updatedAt: string;
};
export type StaffFact = { id: number; key: string; value: FactValue; factOn: string; origin: FactOrigin; note: string | null; by: string | null; at: string };
export type CaseLink = { id: string; status: 'A_VERIFIER' | 'MEME_DOSSIER' | 'AUTRE_EPISODE' | 'AUTRE_ENFANT'; note: string | null; otherId: string; otherRef: string; otherStatus: CaseStatus; canOpen: boolean; createdAt: string };
export type CaseEvent = { kind: string; by: string | null; detail: Record<string, unknown>; at: string };

export type ProtectionCaseDetail = {
  id: string;
  /** Sent back with every change: two people never overwrite each other. */
  version: number;
  today: string;
  childRef: string;
  memberRowId: string;
  householdResponseId: string;
  firstName: string | null;
  sex: string | null;
  ageAtHouseholdVisit: number | null;
  siteId: string | null;
  siteName: string | null;
  secteurName: string | null;
  /** Head of the household to visit. */
  planterCode: string | null;
  planterName: string | null;
  status: CaseStatus;
  priority: Priority;
  category: CaseCategory;
  urgent: boolean;
  late: boolean;
  nextDue: string | null;
  review: boolean;
  restricted: boolean;
  may: { qualify: boolean; support: boolean; close: boolean };
  qualificationReason: string | null;
  qualifiedBy: string | null;
  qualifiedAt: string | null;
  confirmedAt: string | null;
  confirmedBy: string | null;
  resolvedAt: string | null;
  resolvedBy: string | null;
  identifiedOn: string | null;
  complaintOn: string | null;
  auditLastDay: string | null;
  cycle: number;
  cycleStartedOn: string | null;
  followupState: FollowupState;
  followupStateNote: string | null;
  planViews: { child: string | null; adult: string | null; on: string } | null;
  assigneeId: string | null;
  assigneeName: string | null;
  dueOn: string | null;
  createdAt: string;
  /** What still prevents « résolu » (server rule). Filled in while the case is followed up. */
  blockers: string[];
  answers: { responseId: string | null; visitDate: string | null; values: Record<string, unknown> };
  zones: { zoneKey: string | null; name: string | null; siteName: string | null; otherPlaces: string | null; by: string | null; at: string }[];
  facts: StaffFact[];
  measures: CaseMeasure[];
  followups: Followup[];
  links: CaseLink[];
  evaluations: EvaluationEntry[];
  householdSignals: string[];
  events: CaseEvent[];
};

export type MeasureInput = Partial<{
  code: string; title: string; reasons: string[]; policyVersion: string; essential: boolean; status: MeasureStatus; ownerId: string; ownerName: string; beneficiary: string; objective: string;
  provider: string; dueOn: string; nextCheckOn: string; effectiveOn: string; costEstimated: string; costActual: string; result: string; blockReason: string; setAsideReason: string; replacement: string;
}>;
export type VisitInput = Partial<{
  kind: FollowupKind; plannedOn: string; doneOn: string; inPerson: boolean; childInterviewed: boolean; finding: Finding; workElsewhere: boolean; dangerNow: boolean; needsOpen: boolean;
  contradiction: boolean; schooling: string; support: string; nextSteps: string; note: string;
}>;
export type DetailsInput = Partial<{ identifiedOn: string; complaintOn: string; auditLastDay: string; followupState: FollowupState; followupStateNote: string; restricted: boolean }>;

/** Everything a person can change on a case. The server checks the right, the version and the rule. */
export type CaseAction =
  | { type: 'decide'; status: CaseStatus; reason: string; data?: { identifiedOn?: string; childView?: string; adultView?: string } }
  | { type: 'assign'; assigneeId: string | null; dueOn: string | null }
  | { type: 'zone'; zoneKey: string | null; other: string }
  | { type: 'fact'; data: { key: string; value: FactValue; factOn: string; origin: FactOrigin; note: string } }
  | { type: 'details'; data: DetailsInput }
  | { type: 'measure'; id: string | null; data: MeasureInput }
  | { type: 'visit'; id: string | null; data: VisitInput }
  | { type: 'link'; id: string; status: Exclude<CaseLink['status'], 'A_VERIFIER'>; note: string };

export type ProtectionService = { id: string; kind: ServiceKind; name: string; area: string | null; contact: string | null; checkedOn: string; checkedBy: string | null; active: boolean };
export type ServiceInput = { kind: ServiceKind; name: string; area: string; contact: string; checkedOn: string; active: boolean };

export type IdentityCheck = {
  id: string;
  siteId: string | null;
  siteName: string | null;
  responseId: string;
  responseRevision: number;
  memberRowId: string;
  motif: string;
  detail: string | null;
  status: 'A_VERIFIER' | 'RESOLU';
  resolution: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
  createdAt: string;
  secteurName: string | null;
  visitDate: string | null;
  agentName: string | null;
  /** Head of the household; livesWith (question A16) says whether the parents live with the child. */
  planterCode: string | null;
  planterName: string | null;
  childName: string | null;
  sex: string | null;
  age: number | null;
  livesWith: string | null;
  enrolled: boolean | null;
  classCode: string | null;
  /** A later version of the same survey evaluated this child: the check can be closed. */
  evaluatedSince: boolean;
};

export type StaffMember = { id: string; fullName: string; role: string };

export const PRIORITY_LABELS: Record<Priority, string> = {
  IMMEDIATE: 'Immédiate',
  ELEVEE: 'Élevée',
  SOUTIEN_SCOLAIRE: 'Soutien scolaire',
  AUCUNE: 'Aucune',
};

export const RESULT_LABELS: Record<WorkResult, string> = {
  INDICES_A_VERIFIER: 'Indices à vérifier',
  INDETERMINE: 'Indéterminé',
  AUCUN_INDICE_RELEVE: 'Aucun indice relevé',
  NON_EVALUE: 'Non évalué',
};

export const COMPLETENESS_LABELS: Record<Completeness, string> = {
  COMPLET: 'Complète',
  PARTIEL: 'Partielle',
  NON_EVALUABLE: 'Non évaluable',
  NON_EVALUE: 'Non évaluée',
};

export const STATUS_LABELS: Record<CaseStatus, string> = {
  A_QUALIFIER: 'À confirmer',
  EN_VERIFICATION: 'En vérification',
  CONFIRME: 'Confirmé',
  EN_REMEDIATION: 'En remédiation',
  EN_SUIVI: 'En suivi',
  RESOLU: 'Résolu vérifié',
  NON_CONFIRME: 'Non confirmé',
  CLOS: 'Clos (ancien statut)',
};
/** Decisions possible from each status, as the server allows them (web_protection_decide). */
export const NEXT_STATUS: Record<CaseStatus, CaseStatus[]> = {
  A_QUALIFIER: ['EN_VERIFICATION', 'CONFIRME', 'NON_CONFIRME'],
  EN_VERIFICATION: ['EN_VERIFICATION', 'CONFIRME', 'NON_CONFIRME'],
  CONFIRME: ['EN_REMEDIATION', 'EN_VERIFICATION'],
  EN_REMEDIATION: ['EN_SUIVI'],
  EN_SUIVI: ['RESOLU', 'EN_REMEDIATION'],
  RESOLU: ['CONFIRME'],
  NON_CONFIRME: ['EN_VERIFICATION'],
  CLOS: ['EN_VERIFICATION'],
};
export function decisionLabel(from: CaseStatus, to: CaseStatus): string {
  if (to === 'CONFIRME') return from === 'RESOLU' ? 'Rouvrir le cas' : 'Confirmer le cas';
  if (to === 'NON_CONFIRME') return 'Ne pas confirmer';
  if (to === 'EN_REMEDIATION') return from === 'EN_SUIVI' ? 'Revenir à la remédiation' : 'Valider le plan';
  if (to === 'EN_SUIVI') return 'Passer au suivi';
  if (to === 'RESOLU') return 'Déclarer le cas résolu';
  return from === 'EN_VERIFICATION' ? 'À compléter : continuer la vérification' : from === 'A_QUALIFIER' ? 'Commencer la vérification' : 'Reprendre la vérification';
}
export const isOpenConfirmed = (s: CaseStatus) => s === 'CONFIRME' || s === 'EN_REMEDIATION' || s === 'EN_SUIVI';

export const MEASURE_STATUS_LABELS: Record<MeasureStatus, string> = { PLANIFIEE: 'Planifiée', EN_COURS: 'En cours', BLOQUEE: 'Bloquée', REALISEE: 'Réalisée, à vérifier', VERIFIEE: 'Vérifiée', ECARTEE: 'Écartée' };
export const NEXT_MEASURE_STATUS: Record<MeasureStatus, MeasureStatus[]> = {
  PLANIFIEE: ['PLANIFIEE', 'EN_COURS', 'BLOQUEE', 'REALISEE', 'ECARTEE'],
  EN_COURS: ['EN_COURS', 'BLOQUEE', 'REALISEE', 'ECARTEE'],
  BLOQUEE: ['BLOQUEE', 'PLANIFIEE', 'EN_COURS', 'REALISEE', 'ECARTEE'],
  REALISEE: ['REALISEE', 'VERIFIEE', 'EN_COURS'],
  VERIFIEE: [],
  ECARTEE: [],
};
export const LEVEL_LABELS: Record<MeasureLevel, string> = { SECURITE: '1. Mettre l’enfant en sécurité', ARRET: '2. Arrêter le travail interdit', CAUSE: '3. Agir sur les causes', PREVENTION: '4. Prévenir' };
export const FOLLOWUP_LABELS: Record<FollowupKind, string> = {
  VISITE: 'Visite de suivi',
  SECURITE: 'Visite de sécurité',
  ORIENTATION: 'Orientation vers un service',
  SOUTIEN_SCOLAIRE: 'Soutien scolaire',
  AUTRE: 'Autre action',
};
export const FINDING_LABELS: Record<Finding, string> = { ABSENCE: 'Pas de travail constaté', PERSISTE: 'Le travail continue', INDETERMINE: 'Indéterminé' };
export const FOLLOWUP_STATE_LABELS: Record<FollowupState, string> = { NORMAL: 'Suivi normal', SUIVI_IMPOSSIBLE: 'Suivi impossible pour le moment', TRANSFERE: 'Dossier transféré' };
export const ORIGIN_LABELS: Record<FactOrigin, string> = {
  ENFANT: 'Dit par l’enfant',
  ADULTE: 'Dit par un adulte',
  ECOLE: 'Dit par l’école',
  OBSERVATION: 'Constaté sur place',
  DOCUMENT: 'Vu sur un document',
  COMITE: 'Décidé par le comité',
  AUTRE: 'Autre',
};
export const FACT_LABELS: Record<FactValue, string> = { OUI: 'Oui', NON: 'Non', INCONNU: 'Ne sait pas' };
export const LINK_LABELS: Record<CaseLink['status'], string> = { A_VERIFIER: 'À vérifier', MEME_DOSSIER: 'Même enfant, même épisode : réunir les dossiers', AUTRE_EPISODE: 'Même enfant, autre épisode : garder deux dossiers', AUTRE_ENFANT: 'Deux enfants différents' };
export const SERVICE_LABELS: Record<ServiceKind, string> = {
  PROTECTION: 'Protection spécialisée',
  SANTE: 'Santé',
  PSYCHOSOCIAL: 'Soutien psychosocial',
  ETAT_CIVIL: 'État civil',
  ECOLE: 'École',
  FORMATION: 'Formation',
  TRANSPORT: 'Transport',
  AIDE_SOCIALE: 'Aide sociale, fournitures ou bourse',
  ECONOMIE: 'Revenu et épargne',
  GARDE: 'Garde d’enfants',
  MAIN_OEUVRE: 'Équipe d’adultes',
};
export const CALENDAR_LABELS: Record<string, string> = { ICI: 'Repère ICI', RA: 'Repère Rainforest Alliance (plainte)', RA_AUDIT: 'Repère Rainforest Alliance (audit)' };

export const SOURCE_LABELS: Record<string, string> = {
  declaration_enfant: 'Déclaré par l’enfant',
  declaration_adulte: 'Déclaré par un adulte',
  observation_agent: 'Constaté par l’agent',
  contexte_menage: 'Contexte du ménage',
};

export const PARTICIPATION_LABELS: Record<string, string> = {
  tache_realisee: 'Tâche réalisée',
  presence: 'Présence seule',
  exposition: 'Exposition sans tâche',
  inconnue: 'Participation inconnue',
};

export const RULE_TITLES: Record<string, string> = {
  PE01: 'Danger grave en cours',
  PE02: 'Tâche ou exposition dangereuse',
  PE03: 'Contrainte liée au travail',
  PE04: 'Activité économique avant 14 ans',
  PE05: 'Activité qui empêche l’école ou le repos',
  PE06: 'Limite d’horaires ou de charges',
  PE07: 'Soutien scolaire',
  PE08: 'Présence seule',
  PE09: 'Danger, âge à vérifier',
  PE10: 'Aucun indice relevé',
};

export const IDENTITY_LABELS: Record<string, string> = {
  MENAGE_INDISPONIBLE: 'Enquête ménage absente : l’âge et l’identité ne peuvent pas être vérifiés.',
  MEMBRE_ABSENT_DU_MENAGE: 'Enfant absent de la liste du ménage.',
  CORRESPONDANCE_AMBIGUE: 'Plusieurs membres du ménage correspondent.',
  MEMBRE_INACTIF: 'Membre retiré de la liste du ménage.',
  DIVERGENCE_SERVEUR: 'Enfant évalué par le serveur mais pas par le téléphone.',
};

export const HOUSEHOLD_SIGNAL_LABELS: Record<string, string> = {
  CHOC_TRAVAIL_ENFANT: 'Choc : enfants mis au travail pour faire face',
  CHOC_DESCOLARISATION: 'Choc : enfants retirés de l’école',
  DIFFICULTE_FRAIS_SCOLAIRES: 'Difficulté à payer les frais scolaires',
  DIFFICULTE_FOURNITURES: 'Difficulté à payer les fournitures scolaires',
};

/** The household survey stores « 01 » and « 02 »; « 1 » and « 2 » are read too. */
export function sexLabel(code: string | null): string | null {
  const n = code == null ? NaN : Number(code);
  return n === 1 ? 'Garçon' : n === 2 ? 'Fille' : null;
}

/** Answers of the child survey (cl_class, cl_parents). */
const CLASS_LABELS = ['Maternelle', 'CP1', 'CP2', 'CE1', 'CE2', 'CM1', 'CM2', '6ème', '5ème', '4ème', '3ème', '2nde', '1ère', 'Terminale', '1ère année BTS', '2ème année BTS', 'Université'];
const LIVES_WITH_LABELS: Record<string, string> = {
  '1': 'Vit avec ses deux parents',
  '2': 'Vit avec sa mère',
  '3': 'Vit avec son père',
  '4': 'Ne vit avec aucun de ses parents',
};
export const livesWithLabel = (code: string | null) => (code && LIVES_WITH_LABELS[code]) || null;

/** « Scolarisé, CM1 », « Non scolarisé », « — » when nobody asked. */
export function schoolingLabel(i: Pick<IdentityCheck, 'enrolled' | 'classCode'>): string {
  if (i.enrolled == null) return '—';
  if (!i.enrolled) return 'Non scolarisé';
  const label = i.classCode ? CLASS_LABELS[Number(i.classCode) - 1] : undefined;
  return label ? `Scolarisé, ${label}` : 'Scolarisé';
}

/** « 12 à 13 ans », « 13 ans », « âge inconnu ». */
export function ageRangeLabel(range: { min: number; max: number } | null | undefined): string {
  if (!range) return 'âge inconnu';
  return range.min === range.max ? `${range.min} ans` : `${range.min} à ${range.max} ans`;
}

/** Readable unresolved check: « PE06.heures » → « Heures de travail de la dernière semaine non comparables ». */
export function unresolvedLabel(code: string): string {
  const known: Record<string, string> = {
    'PE06.heures': 'Heures de travail de la dernière semaine inconnues ou incomplètes',
    'PE06.charge': 'Poids des charges portées inconnu',
    'observation.non_renseignee': 'L’agent n’a pas indiqué s’il a pu observer l’enfant',
    'activites.non_renseignees': 'Activités des 12 derniers mois non renseignées',
    'activites.refus': 'Réponse refusée sur les activités',
  };
  if (known[code]) return known[code];
  if (code.startsWith('PE06.parametre.')) {
    const p = code.slice('PE06.parametre.'.length);
    if (p.includes('heures')) return 'Limite d’heures de travail par âge pas encore validée (règle en attente)';
    if (p.includes('charge')) return 'Limite de poids des charges par âge et sexe pas encore validée (règle en attente)';
    return `Paramètre légal pas encore validé : ${p} (règle en attente)`;
  }
  if (code.startsWith('non_collecte.')) return `Non demandé par cette version du questionnaire : ${code.slice('non_collecte.'.length).replace(/_/g, ' ')}`;
  if (code.startsWith('poursuite.')) return `On ne sait pas si l’activité ${code.slice('poursuite.'.length)} continue`;
  return code;
}

/** The evaluation the portal trusts: the server's when it has replayed, else the phone's. */
export function effectiveEvaluation(e: EvaluationEntry): ChildEvaluationView {
  return e.server ?? e.mobile;
}

/** Same rule as the server (web_protection_decide): a written reason of 10 characters at least. */
export function reasonError(reason: string): string | null {
  return reason.trim().length < 10 ? 'Expliquez la décision (au moins 10 caractères).' : null;
}

// What the engine needs, read from the case ----------------------------------------------------------------
export const POLICY = loadRemediationPolicy();

const codesOf = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : v == null || v === '' ? [] : [String(v)]);

/** Facts of the case with their origin: survey reasons (latest version of each survey), answers, staff. */
export function caseFacts(c: ProtectionCaseDetail): CaseFact[] {
  const surveys = new Map<string, EvaluationEntry>();
  for (const e of c.evaluations) {
    const known = surveys.get(e.responseId);
    if (!known || e.responseRevision > known.responseRevision) surveys.set(e.responseId, e);
  }
  const motifs = [...surveys.values()].flatMap((e) =>
    effectiveEvaluation(e)
      .motifs.filter((m) => m.regle !== 'PE08' && m.regle !== 'PE10')
      .map((m): CaseFact => ({
        kind: 'motif', regle: m.regle, activite: m.activite, questionRef: m.questionRef, ref: e.id, on: e.visitDate ?? e.createdAt,
        origin: SOURCE_LABELS[m.source] ?? m.source, label: `${RULE_TITLES[m.regle] ?? m.regle} (${m.regle}) : ${m.fait}`,
      }))
  );
  const { responseId, visitDate, values } = c.answers;
  const answers = Object.entries(values).map(([question, v]): CaseFact => ({
    kind: 'reponse', question, valeurs: codesOf(v), ref: `${responseId}#${question}`, on: visitDate ?? c.createdAt, origin: 'Réponse à l’enquête', label: ANSWER_LABELS[question] ?? question,
  }));
  // Oldest first: when two answers have the same date, the last one entered counts.
  const staff = [...c.facts].reverse().map((f): CaseFact => ({
    kind: 'constat', key: f.key, value: f.value, ref: `fait-${f.id}`, on: f.factOn, origin: ORIGIN_LABELS[f.origin], label: `${POLICY.questions[f.key] ?? f.key} ${FACT_LABELS[f.value]}`,
  }));
  return [...motifs, ...answers, ...staff];
}
const ANSWER_LABELS: Record<string, string> = {
  cl_school_now: 'L’enfant n’est pas à l’école en ce moment',
  cl_noschool_why: 'Raison déclarée de ne pas aller à l’école',
  cl_missed_why: 'Raison déclarée des absences à l’école',
  cl_items: 'Matériel scolaire déclaré',
};

const day = (iso: string | null | undefined) => iso?.slice(0, 10) ?? null;
const isDone = (m: CaseMeasure) => m.status === 'REALISEE' || m.status === 'VERIFIEE';

export function proposalsFor(c: ProtectionCaseDetail, services: readonly ProtectionService[]): RemediationProposal[] {
  if (['RESOLU', 'NON_CONFIRME', 'CLOS'].includes(c.status)) return [];
  const latest = c.evaluations[0];
  return suggestRemediations(
    caseFacts(c),
    {
      caseRef: c.childRef,
      confirmed: isOpenConfirmed(c.status),
      socialOnly: c.category === 'SOCIAL',
      age: (latest && effectiveEvaluation(latest).ageAVisite) ?? c.ageAtHouseholdVisit,
      plan: c.measures.filter((m) => m.code !== 'AUTRE').map((m) => ({ code: m.code, status: m.status, decidedOn: (m.status === 'VERIFIEE' && m.effectiveOn) || m.updatedAt })),
    },
    services.filter((s) => s.active).map((s) => s.kind)
  );
}
export const openQuestions = (c: ProtectionCaseDetail): OpenQuestion[] => questionsToAsk(caseFacts(c), c.householdSignals);
export const severityOf = (c: ProtectionCaseDetail) => severity(caseFacts(c));
export const isSpecialised = (c: ProtectionCaseDetail) => c.restricted || needsSpecialisedCircuit(caseFacts(c));

/** Deadlines of the calendars, with what the file proves was done. Never a reason to wait. */
export function caseDeadlines(c: ProtectionCaseDetail): Deadline[] {
  if (['RESOLU', 'NON_CONFIRME', 'CLOS'].includes(c.status)) return [];
  const first = (keep: (m: CaseMeasure) => boolean) => c.measures.filter((m) => isDone(m) && m.effectiveOn && keep(m)).map((m) => m.effectiveOn!).sort()[0] ?? null;
  const planned = c.events.filter((e) => e.kind === 'qualification' && e.detail.to === 'EN_REMEDIATION').map((e) => e.at).sort()[0];
  const lastVisit = c.followups.filter((f) => f.cycle === c.cycle && f.kind === 'VISITE' && f.doneOn && f.inPerson && f.childInterviewed).map((f) => f.doneOn!).sort().at(-1) ?? null;
  return deadlines({
    today: c.today,
    // The ICI calendar starts once a child is identified in child labour: a confirmed case.
    identifiedOn: isOpenConfirmed(c.status) ? c.identifiedOn : null,
    cycleStartedOn: isOpenConfirmed(c.status) ? c.cycleStartedOn : null,
    complaintOn: c.complaintOn,
    auditLastDay: c.auditLastDay,
    lastVisitOn: lastVisit,
    done: {
      ICI_SENSIBILISATION: first((m) => m.code === 'M01'),
      // Collective actions and awareness alone are not a support received by this child.
      ICI_SOUTIEN: first((m) => m.code !== 'M01' && !m.code.startsWith('C')),
      ICI_VISITE: null,
      RA_4S: day(c.confirmedAt),
      RA_12S: day(planned),
      RA_52S: null,
      RA_AUDIT_50S: null,
    },
  });
}

/** The one thing to do next, in plain words. */
export function nextStep(c: ProtectionCaseDetail): string {
  switch (c.status) {
    case 'A_QUALIFIER':
      return c.category === 'SOCIAL' ? 'Répondre au besoin signalé. Aucun indice de travail n’a été relevé.' : 'Examiner les faits, puis confirmer, ne pas confirmer ou compléter.';
    case 'EN_VERIFICATION':
      return 'Répondre aux questions ouvertes, puis décider si le cas est confirmé.';
    case 'CONFIRME': {
      const plan = c.measures.filter((m) => m.cycle === c.cycle && m.status !== 'ECARTEE');
      if (!plan.length) return 'Choisir les mesures de remédiation ci-dessous.';
      return plan.every((m) => (m.ownerId || m.ownerName) && m.dueOn) ? 'Recueillir l’avis de l’enfant, puis valider le plan.' : 'Compléter les responsables et les échéances, puis valider le plan.';
    }
    case 'EN_REMEDIATION':
      return 'Réaliser les actions, les vérifier, puis passer au suivi.';
    case 'EN_SUIVI':
      return c.blockers.length ? 'Continuer les visites de suivi.' : 'Les conditions sont réunies : une personne habilitée peut déclarer le cas résolu.';
    case 'RESOLU':
      return 'Revenir au cycle normal de visites. Le cas peut être rouvert si un nouveau fait est confirmé.';
    default:
      return 'Aucune action attendue. Une vérification peut être reprise.';
  }
}

export function eventLabel(e: CaseEvent): string {
  const d = e.detail as Record<string, string | boolean | null>;
  const why = d.reason ? ` — « ${String(d.reason)} »` : '';
  switch (e.kind) {
    case 'ouvert':
      return 'Dossier ouvert à partir d’une évaluation';
    case 'evaluation':
      return `Évaluation reçue (révision ${String(d.responseRevision ?? '?')}) : ${RESULT_LABELS[d.resultat as WorkResult] ?? d.resultat}, priorité ${PRIORITY_LABELS[d.priorite as Priority] ?? d.priorite}`;
    case 'divergence':
      return 'Écart entre le téléphone et le recalcul du serveur';
    case 'qualification':
      return `Décision : ${decisionLabel(d.from as CaseStatus, d.to as CaseStatus)}${why}`;
    case 'assignation':
      return 'Responsable ou échéance modifiés';
    case 'suivi':
      return `${FOLLOWUP_LABELS[d.kind as FollowupKind] ?? d.kind}${d.doneOn ? ' enregistrée' : ' prévue'}${d.finding ? ` : ${FINDING_LABELS[d.finding as Finding]}` : ''}`;
    case 'mesure':
      return `Mesure ${d.code} ${(MEASURE_STATUS_LABELS[d.to as MeasureStatus] ?? String(d.to)).toLowerCase()} : ${d.title}${why}`;
    case 'zone':
      return `Zone des faits : ${d.zone ?? 'à préciser'}`;
    case 'fait':
      return `Réponse notée : ${POLICY.questions[d.key as string] ?? d.key} ${FACT_LABELS[d.value as FactValue] ?? ''}`;
    case 'dossier':
      return 'Dates ou état du suivi modifiés';
    case 'lien':
      return `Rapprochement avec ${d.ref} : ${LINK_LABELS[d.to as CaseLink['status']] ?? d.to}${why}`;
    default:
      return e.kind;
  }
}
