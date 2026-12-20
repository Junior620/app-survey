/**
 * Child protection in the portal (migration 024). Shapes returned by the web_protection_*
 * functions, French labels, and the small pure helpers the pages use.
 * The evaluation itself (rules CM-PE) is computed by packages/clmrs-engine/src/individual,
 * never here.
 */

export type Priority = 'IMMEDIATE' | 'ELEVEE' | 'SOUTIEN_SCOLAIRE' | 'AUCUNE';
export type WorkResult = 'INDICES_A_VERIFIER' | 'INDETERMINE' | 'AUCUN_INDICE_RELEVE' | 'NON_EVALUE';
export type Completeness = 'COMPLET' | 'PARTIEL' | 'NON_EVALUABLE' | 'NON_EVALUE';
export type CaseStatus = 'A_QUALIFIER' | 'EN_VERIFICATION' | 'CONFIRME' | 'NON_CONFIRME' | 'EN_SUIVI' | 'CLOS';
export type FollowupKind = 'VISITE' | 'ORIENTATION' | 'SOUTIEN_SCOLAIRE' | 'AUTRE';

export type ProtectionCaseRow = {
  id: string;
  childRef: string;
  siteId: string | null;
  siteName: string | null;
  status: CaseStatus;
  priority: Priority;
  resultat: WorkResult | null;
  completude: Completeness | null;
  divergence: boolean | null;
  ageAtVisit: number | null;
  evaluations: number;
  assigneeId: string | null;
  assigneeName: string | null;
  dueOn: string | null;
  createdAt: string;
  updatedAt: string;
  lastEvaluatedAt: string | null;
};

export type ProtectionCounters = {
  childrenWithIndices: number;
  immediate: number;
  toQualify: number;
  confirmedByPerson: number;
  schoolSupport: number;
  incompleteEvaluations: number;
  householdSignals: number;
  identityChecks: number;
  divergences: number;
};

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

export type Followup = { id: string; kind: FollowupKind; plannedOn: string | null; doneOn: string | null; note: string | null; by: string | null; createdAt: string };
export type CaseEvent = { kind: string; by: string | null; detail: Record<string, unknown>; at: string };

export type ProtectionCaseDetail = {
  id: string;
  childRef: string;
  memberRowId: string;
  householdResponseId: string;
  firstName: string | null;
  sex: string | null;
  ageAtHouseholdVisit: number | null;
  siteId: string | null;
  siteName: string | null;
  status: CaseStatus;
  priority: Priority;
  qualificationReason: string | null;
  qualifiedBy: string | null;
  qualifiedAt: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
  dueOn: string | null;
  createdAt: string;
  evaluations: EvaluationEntry[];
  householdSignals: string[];
  followups: Followup[];
  events: CaseEvent[];
};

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
  createdAt: string;
};

export type StaffMember = { id: string; fullName: string; role: string };
export type ProtectionFilters = { siteId: string | null; priority: Priority | null; status: CaseStatus | null; completude: Completeness | null };
export const NO_PROTECTION_FILTERS: ProtectionFilters = { siteId: null, priority: null, status: null, completude: null };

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
  A_QUALIFIER: 'À qualifier',
  EN_VERIFICATION: 'En vérification',
  CONFIRME: 'Confirmé',
  NON_CONFIRME: 'Non confirmé',
  EN_SUIVI: 'En suivi',
  CLOS: 'Clos',
};

export const FOLLOWUP_LABELS: Record<FollowupKind, string> = {
  VISITE: 'Visite de suivi',
  ORIENTATION: 'Orientation vers un service',
  SOUTIEN_SCOLAIRE: 'Soutien scolaire',
  AUTRE: 'Autre action',
};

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

export const SEX_LABELS: Record<string, string> = { '1': 'Garçon', '2': 'Fille' };

const PRIORITY_RANK: Record<Priority, number> = { IMMEDIATE: 3, ELEVEE: 2, SOUTIEN_SCOLAIRE: 1, AUCUNE: 0 };

/** Most urgent first, then cases nobody has looked at, then the nearest due date. */
export function compareCases(a: ProtectionCaseRow, b: ProtectionCaseRow): number {
  return (
    PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority] ||
    Number(b.status === 'A_QUALIFIER') - Number(a.status === 'A_QUALIFIER') ||
    (a.dueOn ?? '9999').localeCompare(b.dueOn ?? '9999') ||
    b.updatedAt.localeCompare(a.updatedAt)
  );
}

export function filterCases(rows: ProtectionCaseRow[], f: ProtectionFilters): ProtectionCaseRow[] {
  return rows
    .filter(
      (r) =>
        (!f.siteId || r.siteId === f.siteId) &&
        (!f.priority || r.priority === f.priority) &&
        (!f.status || r.status === f.status) &&
        (!f.completude || r.completude === f.completude)
    )
    .sort(compareCases);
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

export const QUALIFY_CHOICES: CaseStatus[] = ['EN_VERIFICATION', 'CONFIRME', 'NON_CONFIRME', 'EN_SUIVI', 'CLOS'];

/** Same rule as the server (web_protection_qualify): a written reason of 10 characters at least. */
export function reasonError(reason: string): string | null {
  return reason.trim().length < 10 ? 'Expliquez la décision (au moins 10 caractères).' : null;
}

export function eventLabel(e: CaseEvent): string {
  const d = e.detail as Record<string, string | boolean | null>;
  switch (e.kind) {
    case 'ouvert':
      return 'Dossier ouvert à partir d’une évaluation';
    case 'evaluation':
      return `Évaluation reçue (révision ${String(d.responseRevision ?? '?')}) : ${RESULT_LABELS[d.resultat as WorkResult] ?? d.resultat}, priorité ${PRIORITY_LABELS[d.priorite as Priority] ?? d.priorite}`;
    case 'divergence':
      return 'Écart entre le téléphone et le recalcul du serveur';
    case 'qualification':
      return `Décision : ${STATUS_LABELS[d.to as CaseStatus] ?? d.to}${d.reason ? ` — « ${String(d.reason)} »` : ''}`;
    case 'assignation':
      return 'Responsable ou échéance modifiés';
    case 'suivi':
      return `Suivi ajouté : ${FOLLOWUP_LABELS[d.kind as FollowupKind] ?? d.kind}`;
    default:
      return e.kind;
  }
}
