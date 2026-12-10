import { getDatabase, nowIso } from '../../data/db';
import {
  buildChildLabourSnapshot,
  CHILD_LABOUR_QUESTIONNAIRE_ID,
  CHILD_LABOUR_TITLE,
  CHILD_LABOUR_VERSION,
} from './childLabourSurvey';
import {
  buildHouseholdSnapshot,
  EDUCATION_QUESTIONNAIRE_ID,
  HOUSEHOLD_QUESTIONNAIRE_ID,
  HOUSEHOLD_VERSION,
} from './householdSurvey';
import type { QuestionnaireDefinitionSnapshot } from '@appsurvey/shared/src/types/questionnaire';
import { freeBuiltInVersionSlot } from '../builtInVersionSlot';

/**
 * Same id on every phone, so the agents of a site share responses to these questionnaires.
 * (Before, ids carried the agent's account; local migration v10 rewrites them.)
 */
export function householdQuestionnaireId(_accountId?: string): string {
  return HOUSEHOLD_QUESTIONNAIRE_ID;
}

export function educationQuestionnaireId(_accountId?: string): string {
  return EDUCATION_QUESTIONNAIRE_ID;
}

async function publishIfMissing(
  accountId: string,
  siteId: string | null | undefined,
  stableId: string,
  version: number,
  title: string,
  category: string,
  snapshot: QuestionnaireDefinitionSnapshot
): Promise<void> {
  const db = await getDatabase();
  const questionnaireId = stableId;
  const versionId = `${questionnaireId}:v${version}`;
  const ts = nowIso();
  // An admin draft may hold this version number: move it so the built-in version is published.
  await freeBuiltInVersionSlot(db, questionnaireId, version, ts);
  const existing = await db.getFirstAsync<{ id: string }>(
    `SELECT id FROM questionnaire_versions
     WHERE questionnaire_id = ? AND version_number = ?`,
    [questionnaireId, version]
  );
  const questionnaire = await db.getFirstAsync<{ id: string; published_version: number | null }>(
    `SELECT id, published_version FROM questionnaires WHERE id = ?`,
    [questionnaireId]
  );
  if (!questionnaire) {
    await db.runAsync(
      `INSERT INTO questionnaires (
        id, account_id, title, description, usage, category, subject_type,
        instructions, confidentiality, status, published_version, draft_version_id,
        created_at, updated_at, revision
      ) VALUES (?, ?, ?, NULL, 'questionnaire', ?, 'planteur', NULL, 'standard', 'published', ?, NULL, ?, ?, 1)`,
      [questionnaireId, accountId, title, category, version, ts, ts]
    );
  } else if ((questionnaire.published_version ?? 0) < version) {
    await db.runAsync(
      `UPDATE questionnaires SET status = 'published', published_version = ?, updated_at = ? WHERE id = ?`,
      [version, ts, questionnaireId]
    );
  }
  if (!existing) {
    const body = { ...snapshot, questionnaireId };
    await db.runAsync(
      `INSERT INTO questionnaire_versions (
        id, questionnaire_id, account_id, version_number, state, definition_json, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'published', ?, NULL, ?, ?)`,
      [versionId, questionnaireId, accountId, version, JSON.stringify(body), ts, ts]
    );
  }
  await db.runAsync(
    `UPDATE questionnaire_assignments
     SET version_number = ?, updated_at = ?
     WHERE questionnaire_id = ? AND status = 'active' AND version_number < ?`,
    [version, ts, questionnaireId, version]
  );
  const sites = await db.getAllAsync<{ id: string }>(
    `SELECT id FROM sites WHERE status = 'active' OR id = ?`,
    [siteId ?? '']
  );
  if (siteId && !sites.some((site) => site.id === siteId)) sites.push({ id: siteId });
  for (const site of sites) {
    const assignmentId = `${questionnaireId}:${site.id}`;
    const found = await db.getFirstAsync<{ id: string }>(
      `SELECT id FROM questionnaire_assignments WHERE id = ?`,
      [assignmentId]
    );
    if (found) continue;
    await db.runAsync(
      `INSERT INTO questionnaire_assignments (
        id, account_id, questionnaire_id, version_number, site_id, secteur_id,
        campaign, starts_at, ends_at, frequency_rule, agent_scope, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, NULL, 'once_per_target_campaign', 'all_site', 'active', ?, ?)`,
      [assignmentId, accountId, questionnaireId, version, site.id, ts, ts, ts]
    );
  }
}

/**
 * Takes a built-in questionnaire off the planter pages (the « Scolarisation » questionnaire was
 * removed: schooling is asked per child in the household survey). Its responses are kept.
 */
async function retireQuestionnaire(questionnaireId: string): Promise<void> {
  const db = await getDatabase();
  const ts = nowIso();
  await db.runAsync(
    `UPDATE questionnaires SET status = 'archived', updated_at = ? WHERE id = ? AND status != 'archived'`,
    [ts, questionnaireId]
  );
  await db.runAsync(
    `UPDATE questionnaire_assignments SET status = 'archived', updated_at = ?
     WHERE questionnaire_id = ? AND status = 'active'`,
    [ts, questionnaireId]
  );
}

export async function ensureHouseholdSurveysPublished(
  accountId: string,
  siteId?: string | null
): Promise<void> {
  await publishIfMissing(
    accountId,
    siteId,
    HOUSEHOLD_QUESTIONNAIRE_ID,
    HOUSEHOLD_VERSION,
    'Enquête ménage',
    'menage',
    buildHouseholdSnapshot()
  );
  await retireQuestionnaire(EDUCATION_QUESTIONNAIRE_ID);
  await publishIfMissing(
    accountId,
    siteId,
    CHILD_LABOUR_QUESTIONNAIRE_ID,
    CHILD_LABOUR_VERSION,
    CHILD_LABOUR_TITLE,
    'protection_enfant',
    buildChildLabourSnapshot()
  );
}
