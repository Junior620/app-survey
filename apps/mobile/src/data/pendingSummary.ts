/**
 * The agent's work waiting in the outbox, read as a short day report (« 1 planteur créé »…).
 * Pure functions, no database: the rows come from loadPendingWork().
 */
import { activityAction } from './activityLabels';
import { plural } from '../utils/format';

/** One queued record (all its outbox rows merged), with the names read on the phone. */
export type PendingRecord = {
  entityType: string;
  entityId: string;
  /** First operation queued for this record: « create » when it was made since the last send. */
  operation: string;
  firstAt: string;
  lastAt: string;
  rowCount: number;
  lastError: string | null;
  /** Readable name: planter, plot, training title, questionnaire… */
  name: string | null;
  /** Business status when it matters (survey « submitted », session « closed »). */
  status: string | null;
  /** Training theme of a session, questionnaire title of a survey: groups the day report. */
  topic?: string | null;
};

/** One line of the day report: « 1 planteur créé », « 2 formations effectuées sur le thème « Taille » ». */
export type ReportLine = { key: string; count: number; label: string };

type Words = { one: string; other: string };

const W = {
  planterNew: { one: 'planteur créé', other: 'planteurs créés' },
  planterEdit: { one: 'planteur modifié', other: 'planteurs modifiés' },
  parcelNew: { one: 'parcelle ajoutée', other: 'parcelles ajoutées' },
  parcelEdit: { one: 'parcelle modifiée', other: 'parcelles modifiées' },
  mapping: { one: 'cartographie effectuée', other: 'cartographies effectuées' },
  trainingDone: { one: 'formation effectuée', other: 'formations effectuées' },
  trainingOpen: { one: 'formation en cours', other: 'formations en cours' },
  programNew: { one: 'programme de formation créé', other: 'programmes de formation créés' },
  programEdit: { one: 'programme de formation modifié', other: 'programmes de formation modifiés' },
  surveyDone: { one: 'enquête terminée', other: 'enquêtes terminées' },
  surveyOpen: { one: 'enquête en cours', other: 'enquêtes en cours' },
  infraNew: { one: 'infrastructure ajoutée', other: 'infrastructures ajoutées' },
  infraEdit: { one: 'infrastructure modifiée', other: 'infrastructures modifiées' },
} satisfies Record<string, Words>;

type LineDef = { order: number; words: Words; topic: string | null; suffix: (topic: string) => string };

const onTheme = (topic: string) => ` sur le thème « ${topic} »`;
const named = (topic: string) => ` : ${topic}`;

/**
 * Where a record goes in the day report, or null when it is part of other work and not shown
 * on its own (presences, consents, photos are sent with the training, survey or planter).
 */
function lineOf(r: PendingRecord): LineDef | null {
  const created = r.operation === 'create';
  const topic = r.topic?.trim() || null;
  const none = () => '';
  switch (r.entityType) {
    case 'planteur':
      return { order: 1, words: created ? W.planterNew : W.planterEdit, topic: null, suffix: none };
    case 'parcelle':
      return { order: 2, words: created ? W.parcelNew : W.parcelEdit, topic: null, suffix: none };
    case 'geometry_version':
      return { order: 3, words: W.mapping, topic: null, suffix: none };
    case 'seance':
      return { order: 4, words: r.status === 'closed' ? W.trainingDone : W.trainingOpen, topic, suffix: onTheme };
    case 'formation':
      return { order: 5, words: created ? W.programNew : W.programEdit, topic: null, suffix: none };
    case 'survey_response':
      return r.status === 'submitted'
        ? { order: 6, words: W.surveyDone, topic, suffix: named }
        : { order: 7, words: W.surveyOpen, topic: null, suffix: none };
    case 'map_feature':
      return { order: 8, words: created ? W.infraNew : W.infraEdit, topic: null, suffix: none };
    default:
      return null;
  }
}

/** The day report in a few plain lines, grouped by action (and by theme for trainings and surveys). */
export function summarizePending(records: PendingRecord[]): ReportLine[] {
  const lines = new Map<string, { def: LineDef; count: number }>();
  for (const r of records) {
    const def = lineOf(r);
    if (!def) continue;
    const key = `${def.order}|${def.words.one}|${def.topic ?? ''}`;
    const hit = lines.get(key);
    if (hit) hit.count += 1;
    else lines.set(key, { def, count: 1 });
  }
  return [...lines.entries()]
    .sort(([, a], [, b]) => a.def.order - b.def.order || (a.def.topic ?? '').localeCompare(b.def.topic ?? '', 'fr'))
    .map(([key, { def, count }]) => ({
      key,
      count,
      label: plural(count, def.words.one, def.words.other) + (def.topic ? def.suffix(def.topic) : ''),
    }));
}

/** « Enquête terminée », « Planteur créé », « Séance modifiée »… */
export function pendingTitle(record: Pick<PendingRecord, 'entityType' | 'operation' | 'status'>): string {
  if (record.entityType === 'survey_response') {
    return record.status === 'submitted' ? 'Enquête terminée' : 'Enquête en cours';
  }
  if (record.entityType === 'seance' && record.status === 'closed') return 'Séance enregistrée';
  return activityAction(record.entityType, record.operation);
}

/** Merge outbox rows (oldest first) into one record per entity, newest activity first. */
export function groupOutboxRows(
  rows: Array<{
    entity_type: string;
    entity_id: string;
    operation: string;
    created_at: string;
    last_error: string | null;
  }>
): Array<Omit<PendingRecord, 'name' | 'status' | 'topic'>> {
  const byKey = new Map<string, Omit<PendingRecord, 'name' | 'status' | 'topic'>>();
  for (const row of rows) {
    // Protection entries are sent quietly: the agent's list shows only the survey itself.
    if (row.entity_type === 'child_protection') continue;
    const key = `${row.entity_type}:${row.entity_id}`;
    const hit = byKey.get(key);
    if (!hit) {
      byKey.set(key, {
        entityType: row.entity_type,
        entityId: row.entity_id,
        operation: row.operation,
        firstAt: row.created_at,
        lastAt: row.created_at,
        rowCount: 1,
        lastError: row.last_error,
      });
    } else {
      hit.rowCount += 1;
      if (row.created_at > hit.lastAt) hit.lastAt = row.created_at;
      if (row.created_at < hit.firstAt) {
        hit.firstAt = row.created_at;
        hit.operation = row.operation;
      }
      hit.lastError = row.last_error ?? hit.lastError;
    }
  }
  return [...byKey.values()].sort((a, b) => (a.lastAt < b.lastAt ? 1 : -1));
}
