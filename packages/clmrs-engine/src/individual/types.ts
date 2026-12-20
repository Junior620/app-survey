/**
 * Individual child-protection evaluation (« Protection de l'enfant », rule set CM-PE).
 * One evaluation per child and per visit, built from facts ("episodes") that each carry their
 * source, period and the child's age at the time. No points, no average: every reason is kept
 * and the highest urgency wins. Shared by the phone (provisional) and the server (replay).
 */

/** Three-valued answer: unknown is never « no ». */
export type Tri = 'VRAI' | 'FAUX' | 'INCONNU';

export type FactSource = 'declaration_enfant' | 'declaration_adulte' | 'observation_agent' | 'contexte_menage';

/** Task done by the child, mere presence, or exposure to a danger without doing the task. */
export type Participation = 'tache_realisee' | 'presence' | 'exposition' | 'inconnue';

/** Why a value is missing: these are different situations and are kept apart. */
export type MissingReason = 'inconnu' | 'refuse' | 'non_applicable' | 'indisponible';

export type Period = { debut: string; fin: string };

/** Completed-years interval of the child's age during the period. `null` when the age is unknown. */
export type AgeRange = { min: number; max: number } | null;

export type ChemicalUse = 'melange' | 'epandage' | 'nettoyage' | 'proximite';

export type Episode = {
  memberRowId: string;
  /** Opaque activity code of the questionnaire (H-K, PHY…), kept as a string. */
  activite: string;
  /** Plain-French label of the activity, for « Pourquoi ce signal ? ». */
  libelle: string;
  participation: Participation;
  source: FactSource;
  periode: Period;
  ageAuxFaits: AgeRange;
  /** Questionnaire key the fact comes from (stable key, not a question number). */
  questionRef: string;
  /** Hazardous according to the rule set (pesticides, machete, fire, night work…). */
  dangereuse: boolean;
  /** Productive work (field, trade, paid): what PE04 looks at. Household chores are not. */
  economique: boolean;
  enCours: Tri;
  produits: ChemicalUse[];
  /** Grave danger happening now, seen by the agent (PE01). */
  dangerActuel: boolean;
  /** Declared weekly hours and load, only when the questionnaire asks them comparably. */
  heuresSemaine: number | null;
  chargeKg: number | null;
  /** The option itself states that a limit is exceeded (v5 « longues heures », « charges lourdes »). */
  limiteDeclaree: 'heures' | 'charge' | null;
};

export type SchoolFact = {
  memberRowId: string;
  /** The activity explicitly prevented school, homework, exams or rest. */
  empecheParActivite: Tri;
  /** Missed school or out of school, with no established link to an activity. */
  difficulteSansLien: boolean;
  questionRef: string;
  source: FactSource;
  detail: string;
};

export type ChildFacts = {
  memberRowId: string;
  /** Real child id (planter's household member code) when uniquely matched, else null. */
  enfantId: string | null;
  ageAVisite: number | null;
  /** The child's own interview: refused or stopped means NOT evaluated, never « no ». */
  entretien: 'mene' | 'refuse' | 'arrete' | 'inconnu';
  /** Was the activity question answered (an explicit « none » counts as answered). */
  activitesRenseignees: MissingReason | 'oui';
  /** Explicit « none of these activities » from a declaration. */
  aucuneActiviteDeclaree: boolean;
  /** Agent observation branch: observed something, saw nothing, or did not observe. */
  observation: 'constat' | 'constat_negatif' | 'non_observe' | 'indisponible';
  episodes: Episode[];
  ecole: SchoolFact[];
  contrainte: Tri | 'indisponible';
  contrainteRef: string | null;
  /** Facts the questionnaire version cannot collect: they block a reassuring result. */
  nonCollecte: string[];
};

export type RuleCode = 'PE01' | 'PE02' | 'PE03' | 'PE04' | 'PE05' | 'PE06' | 'PE07' | 'PE08' | 'PE09' | 'PE10';

export type RuleState = 'ACTIVABLE' | 'EN_ATTENTE';

export type RuleDefinition = {
  code: RuleCode;
  titre: string;
  /** 'IMMEDIATE' | 'ELEVEE' | 'SOUTIEN_SCOLAIRE' | 'AUCUNE' */
  urgence: ProtectionPriority;
  source: string;
  champ: string;
  conditions: string;
  dateEffet: string;
  /** ACTIVABLE: logic and parameters known, still to be signed off. EN_ATTENTE: a parameter is missing. */
  etat: RuleState;
  parametresManquants: string[];
};

export type RuleSet = {
  id: string;
  version: string;
  pays: string;
  /** DRAFT: tests and fictional data only. PUBLISHED needs the protection team's sign-off. */
  statut: 'DRAFT' | 'PUBLISHED' | 'RETIRED';
  dateEffet: string;
  ageMinimumEmploi: number;
  ageMajorite: number;
  /** Validated limits (null until validated: PE06 stays unresolved). */
  limites: { heuresSemaineParAge: Record<string, number> | null; chargeKgParAgeEtSexe: Record<string, number> | null };
  regles: RuleDefinition[];
  references: string[];
};

export type ProtectionPriority = 'IMMEDIATE' | 'ELEVEE' | 'SOUTIEN_SCOLAIRE' | 'AUCUNE';

export type WorkResult = 'INDICES_A_VERIFIER' | 'INDETERMINE' | 'AUCUN_INDICE_RELEVE' | 'NON_EVALUE';

export type Completeness = 'COMPLET' | 'PARTIEL' | 'NON_EVALUABLE' | 'NON_EVALUE';

export type Reason = {
  regle: RuleCode;
  /** ETABLI: the facts meet the rule. INCERTAIN: the facts may meet it (age or period to check). */
  statut: 'ETABLI' | 'INCERTAIN';
  urgence: ProtectionPriority;
  source: FactSource;
  questionRef: string;
  ageAuxFaits: AgeRange;
  periode: Period | null;
  fait: string;
  participation: Participation | null;
  activite: string | null;
};

export type ChildEvaluation = {
  memberRowId: string;
  enfantId: string | null;
  /** Completed years at the visit, from the household roster (null when unknown). */
  ageAVisite: number | null;
  responseId: string;
  responseRevision: number;
  templateKey: string;
  templateVersion: string;
  ruleSetVersion: string;
  engineVersion: string;
  resultatTravail: WorkResult;
  prioriteProtection: ProtectionPriority;
  completude: Completeness;
  motifs: Reason[];
  controlesNonResolus: string[];
  contradictions: string[];
  /** Context to verify (never a reason): e.g. famlab_chem names this member. */
  contexte: string[];
  action: string;
  qualificationHumaine: null;
  inputHash: string;
};

export type HouseholdSignal = {
  code: 'CHOC_TRAVAIL_ENFANT' | 'CHOC_DESCOLARISATION' | 'DIFFICULTE_FRAIS_SCOLAIRES' | 'DIFFICULTE_FOURNITURES';
  questionRef: string;
  /** Household-level by design: never copied onto a child. */
  portee: 'menage';
};

export type IdentityCheck = {
  memberRowId: string | null;
  motif: 'MEMBRE_ABSENT_DU_MENAGE' | 'MENAGE_INDISPONIBLE' | 'CORRESPONDANCE_AMBIGUE' | 'MEMBRE_INACTIF';
  detail: string;
};

export type VisitEvaluation = {
  responseId: string;
  responseRevision: number;
  templateKey: string;
  templateVersion: string;
  ruleSetVersion: string;
  engineVersion: string;
  /** NON_EVALUABLE when the questionnaire cannot document any activity (education-only). */
  diagnostic: { evaluable: boolean; message: string | null; faitsManquants: string[] };
  enfants: ChildEvaluation[];
  signauxMenage: HouseholdSignal[];
  verificationsIdentite: IdentityCheck[];
  /** Frozen inputs, so the server can replay the exact same computation. */
  factsSnapshot: { visitDate: string; children: ChildFacts[] };
};
