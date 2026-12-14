/**
 * The agent's work waiting in the outbox, read as a day report (« 3 enquêtes terminées »…).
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
};

export type PendingCategory = { key: string; count: number; label: string };

type CategoryDef = { key: string; one: string; other: string };

const CATEGORIES: CategoryDef[] = [
  { key: 'survey_done', one: 'enquête terminée', other: 'enquêtes terminées' },
  { key: 'survey_open', one: 'enquête en cours', other: 'enquêtes en cours' },
  { key: 'formation', one: 'formation', other: 'formations' },
  { key: 'seance', one: 'séance de formation', other: 'séances de formation' },
  { key: 'participation', one: 'présence à une séance', other: 'présences aux séances' },
  { key: 'planteur', one: 'planteur', other: 'planteurs' },
  { key: 'survey_consent', one: 'consentement', other: 'consentements' },
  { key: 'parcelle', one: 'parcelle', other: 'parcelles' },
  { key: 'geometry_version', one: 'relevé GPS de parcelle', other: 'relevés GPS de parcelle' },
  { key: 'map_feature', one: 'infrastructure', other: 'infrastructures' },
  { key: 'attachment', one: 'photo ou fichier', other: 'photos ou fichiers' },
  { key: 'other', one: 'autre élément', other: 'autres éléments' },
];

export function categoryOf(record: Pick<PendingRecord, 'entityType' | 'status'>): string {
  if (record.entityType === 'survey_response') {
    return record.status === 'submitted' ? 'survey_done' : 'survey_open';
  }
  return CATEGORIES.some((c) => c.key === record.entityType) ? record.entityType : 'other';
}

/** Counts per category, in the report order, without the empty ones. */
export function summarizePending(records: PendingRecord[]): PendingCategory[] {
  const counts = new Map<string, number>();
  for (const r of records) {
    const key = categoryOf(r);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return CATEGORIES.filter((c) => counts.has(c.key)).map((c) => {
    const count = counts.get(c.key)!;
    return { key: c.key, count, label: plural(count, c.one, c.other) };
  });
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
): Array<Omit<PendingRecord, 'name' | 'status'>> {
  const byKey = new Map<string, Omit<PendingRecord, 'name' | 'status'>>();
  for (const row of rows) {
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
