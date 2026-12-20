import type { QuestionnaireDefinitionSnapshot } from '@appsurvey/shared';
import { buildAnnualExploitationSnapshot } from '@mobile-survey/annual/exploitationAgricole';
import { buildHouseholdSnapshot } from '@mobile-survey/household/householdSurvey';
import { buildEducationSnapshot } from '@mobile-survey/household/educationSurvey';
import { buildChildLabourSnapshot } from '@mobile-survey/household/childLabourSurvey';
import annualV3 from '@mobile-survey/annual/fixtures/enquete-annuelle-v3.json';
import annualV4 from '@mobile-survey/annual/fixtures/enquete-annuelle-v4.json';

/**
 * Questionnaire definitions by (questionnaire id, version number).
 *
 * The server keeps only the version number of a questionnaire version, not its content
 * (questionnairesRepository pushes { questionnaireId, versionNumber }). So the portal reads
 * the built-in questionnaires from the mobile code (current version) and the archived
 * snapshots kept in the repository (annual v3 and v4). A response whose version is not
 * here is shown raw, key by key: it is never read with another version.
 */

type Key = `${string}@${number}`;

const key = (questionnaireId: string, version: number): Key => `${questionnaireId}@${version}`;

let cache: Map<Key, QuestionnaireDefinitionSnapshot> | null = null;

export function builtInSnapshots(): QuestionnaireDefinitionSnapshot[] {
  return [
    annualV3 as unknown as QuestionnaireDefinitionSnapshot,
    annualV4 as unknown as QuestionnaireDefinitionSnapshot,
    buildAnnualExploitationSnapshot(),
    buildHouseholdSnapshot(),
    buildEducationSnapshot(),
    buildChildLabourSnapshot(),
  ];
}

function registry(): Map<Key, QuestionnaireDefinitionSnapshot> {
  if (!cache) {
    cache = new Map();
    for (const snapshot of builtInSnapshots()) cache.set(key(snapshot.questionnaireId, snapshot.versionNumber), snapshot);
  }
  return cache;
}

/** Adds snapshots read from the server (step 2: once versions carry their content). */
export function registerSnapshot(snapshot: QuestionnaireDefinitionSnapshot): void {
  registry().set(key(snapshot.questionnaireId, snapshot.versionNumber), snapshot);
}

/** The definition of exactly this version, or null. Never falls back to another version. */
export function snapshotFor(questionnaireId: string, version: string | number): QuestionnaireDefinitionSnapshot | null {
  const n = typeof version === 'number' ? version : Number.parseInt(version, 10);
  if (!Number.isFinite(n)) return null;
  return registry().get(key(questionnaireId, n)) ?? null;
}

export function knownVersions(questionnaireId: string): number[] {
  return [...registry().values()]
    .filter((s) => s.questionnaireId === questionnaireId)
    .map((s) => s.versionNumber)
    .sort((a, b) => a - b);
}

/** Questionnaire title for lists, from any known version. */
export function questionnaireTitle(questionnaireId: string): string {
  const snapshot = [...registry().values()].reverse().find((s) => s.questionnaireId === questionnaireId);
  if (!snapshot) return questionnaireId;
  return typeof snapshot.title === 'string' ? snapshot.title : snapshot.title.fr;
}

export function questionnaireIds(): string[] {
  return [...new Set([...registry().values()].map((s) => s.questionnaireId))];
}
