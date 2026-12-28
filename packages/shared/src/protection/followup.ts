/**
 * Words and small rules of the child-protection follow-up (migrations 024, 029 and 032) used by both
 * the portal and the phone, so that a status or an answer is never named in two ways. The detection,
 * the questions and the measures come from packages/clmrs-engine; the decisions come from the server.
 */
export type Priority = 'IMMEDIATE' | 'ELEVEE' | 'SOUTIEN_SCOLAIRE' | 'AUCUNE';
export type CaseStatus = 'A_QUALIFIER' | 'EN_VERIFICATION' | 'CONFIRME' | 'EN_REMEDIATION' | 'EN_SUIVI' | 'RESOLU' | 'NON_CONFIRME' | 'CLOS';
/** TRAVAIL: a sign of work. PROTECTION: a danger, the child's part is not established. SOCIAL: another need. */
export type CaseCategory = 'TRAVAIL' | 'PROTECTION' | 'SOCIAL';
export type FollowupState = 'NORMAL' | 'SUIVI_IMPOSSIBLE' | 'TRANSFERE';
export type FollowupKind = 'VISITE' | 'SECURITE' | 'ORIENTATION' | 'SOUTIEN_SCOLAIRE' | 'AUTRE';
export type Finding = 'ABSENCE' | 'PERSISTE' | 'INDETERMINE';
export type MeasureStatus = 'PLANIFIEE' | 'EN_COURS' | 'BLOQUEE' | 'REALISEE' | 'VERIFIEE' | 'ECARTEE';
export type FactValue = 'OUI' | 'NON' | 'INCONNU';
export type FactOrigin = 'ENFANT' | 'ADULTE' | 'ECOLE' | 'OBSERVATION' | 'DOCUMENT' | 'COMITE' | 'AUTRE';

export const PRIORITY_LABELS: Record<Priority, string> = {
  IMMEDIATE: 'Immédiate',
  ELEVEE: 'Élevée',
  SOUTIEN_SCOLAIRE: 'Soutien scolaire',
  AUCUNE: 'Aucune',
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
export const MEASURE_STATUS_LABELS: Record<MeasureStatus, string> = { PLANIFIEE: 'Planifiée', EN_COURS: 'En cours', BLOQUEE: 'Bloquée', REALISEE: 'Réalisée, à vérifier', VERIFIEE: 'Vérifiée', ECARTEE: 'Écartée' };
/** Changes the server allows (web_protection_measure_save). */
export const NEXT_MEASURE_STATUS: Record<MeasureStatus, MeasureStatus[]> = {
  PLANIFIEE: ['PLANIFIEE', 'EN_COURS', 'BLOQUEE', 'REALISEE', 'ECARTEE'],
  EN_COURS: ['EN_COURS', 'BLOQUEE', 'REALISEE', 'ECARTEE'],
  BLOQUEE: ['BLOQUEE', 'PLANIFIEE', 'EN_COURS', 'REALISEE', 'ECARTEE'],
  REALISEE: ['REALISEE', 'VERIFIEE', 'EN_COURS'],
  VERIFIEE: [],
  ECARTEE: [],
};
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

/** The household survey stores « 01 » and « 02 »; « 1 » and « 2 » are read too. */
export function sexLabel(code: string | null): string | null {
  const n = code == null ? NaN : Number(code);
  return n === 1 ? 'Garçon' : n === 2 ? 'Fille' : null;
}
