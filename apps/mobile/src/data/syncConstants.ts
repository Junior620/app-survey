export const DEFAULT_COOPERATIVE_ID = 'scpb-default';
export const ATTACHMENTS_BUCKET = 'attachments';

/** Maps outbox entity_type → remote mirror table name. */
export const MIRROR_TABLE_BY_ENTITY: Record<string, string> = {
  site: 'sites',
  secteur: 'secteurs',
  village: 'villages',
  planteur: 'planteurs',
  parcelle: 'parcelles',
  formation: 'formations',
  seance: 'seances',
  participation: 'participations',
  mission: 'missions',
  survey_response: 'survey_responses_remote',
  questionnaire: 'questionnaires_remote',
  questionnaire_version: 'questionnaire_versions_remote',
  questionnaire_assignment: 'questionnaire_assignments_remote',
  attachment: 'attachments_meta',
  geometry_version: 'geometry_versions_remote',
  campaign: 'campaigns',
  survey_consent: 'survey_consents_remote',
  map_feature: 'map_features',
  mapping_settings: 'mapping_settings',
  site_cooperative: 'site_cooperatives',
};

export const PULL_MIRROR_TABLES = [
  // FK order: parents before children (local SQLite enforces REFERENCES)
  'campaigns',
  'mapping_settings',
  'sites',
  'site_cooperatives',
  'villages',
  'secteurs',
  'planteurs',
  'survey_consents_remote',
  'parcelles',
  'formations',
  'seances',
  'participations',
  'missions',
  'survey_responses_remote',
  'questionnaires_remote',
  'questionnaire_versions_remote',
  'questionnaire_assignments_remote',
  'attachments_meta',
  'geometry_versions_remote',
  'map_features',
] as const;

/** Server tables added by a recent migration: a server not migrated yet is skipped quietly. */
export const OPTIONAL_PULL_TABLES: ReadonlySet<string> = new Set([
  'mapping_settings',
  'map_features',
  'site_cooperatives',
]);

export type PullMirrorTable = (typeof PULL_MIRROR_TABLES)[number];
