/** Test helpers only (node --test, also used by apps/web/rls). Never imported by the app. */
import { DatabaseSync } from 'node:sqlite';
import { createSerializedDatabase } from '../data/sqliteQueue';
import type { FieldDb } from './store';
import type { FieldCase, VisitData } from './types';

/** Real SQLite, in memory, behind the same queue as on the phone. */
export function memoryDb(): FieldDb & { raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  return createSerializedDatabase({
    raw,
    execAsync: async (sql: string) => raw.exec(sql),
    runAsync: async (sql: string, params: (string | number | null)[]) => raw.prepare(sql).run(...params),
    getFirstAsync: async <T>(sql: string, params: (string | number | null)[]) => (raw.prepare(sql).get(...params) as T | undefined) ?? null,
    getAllAsync: async <T>(sql: string, params: (string | number | null)[]) => raw.prepare(sql).all(...params) as T[],
  });
}

/** Fictional case. */
export const fieldCase = (over: Partial<FieldCase> = {}): FieldCase => ({
  id: 'case-1', version: 3, childRef: 'PE-TEST-1', firstName: 'Prénom fictif', sex: '01', ageAtHouseholdVisit: 12,
  siteName: 'Site fictif', secteurName: null, zoneName: 'Zone A', planterCode: 'PL-1', planterName: 'Planteur fictif',
  status: 'EN_REMEDIATION', priority: 'ELEVEE', category: 'TRAVAIL', urgent: false, late: false, nextDue: '2027-01-10', dueOn: null,
  restricted: false, may: { qualify: true, support: true }, identifiedOn: '2026-10-01', cycle: 1, cycleStartedOn: null, followupState: 'NORMAL',
  householdSignals: [], motifs: [{ regle: 'PE02', activite: null, on: '2026-10-01' }], facts: [],
  measures: [
    { id: 'm-1', code: 'T01', title: 'Arrêter la tâche dangereuse', essential: true, status: 'EN_COURS', ownerName: null, objective: null, provider: null, dueOn: '2027-01-10', nextCheckOn: null, effectiveOn: null, result: null, blockReason: null },
  ],
  followups: [{ id: 'f-1', kind: 'VISITE', plannedOn: '2026-12-20', doneOn: null, inPerson: null, childInterviewed: null, finding: null, dangerNow: null }],
  ...over,
});

export const visitData = (over: Partial<VisitData> = {}): VisitData => ({
  kind: 'VISITE', doneOn: '2026-12-20', inPerson: true, childInterviewed: true, workElsewhere: false, dangerNow: false, needsOpen: false, contradiction: false, finding: 'ABSENCE', ...over,
});
