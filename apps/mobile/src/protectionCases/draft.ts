import type { FactOrigin, FactValue, Finding, FollowupKind, MeasureStatus } from '@appsurvey/shared/src/protection/followup';
import { frenchDay } from './caseView';
import { cleanEntry, entryError, findingAllowed, parseFrenchDay } from './entryRules';
import type { EntryContent, FieldCase, FieldEntry } from './types';

/** What is on screen in the entry form: dates as typed, any answer possibly missing. */
export type Draft = {
  kind: FollowupKind;
  doneOn: string;
  inPerson?: boolean;
  childInterviewed?: boolean;
  workElsewhere?: boolean;
  dangerNow?: boolean;
  needsOpen?: boolean;
  contradiction?: boolean;
  finding?: Finding;
  schooling: string;
  support: string;
  nextSteps: string;
  note: string;
  value?: FactValue;
  origin?: FactOrigin;
  factOn: string;
  status?: MeasureStatus;
  effectiveOn: string;
  nextCheckOn: string;
  result: string;
  blockReason: string;
  setAsideReason: string;
  replacement: string;
};
export type EntryTarget = { type: 'visit'; itemId: string | null } | { type: 'fact'; key: string } | { type: 'measure'; itemId: string };

const typed = (iso: string | undefined): string => (iso ? frenchDay(iso) : '');
/** A day that cannot be read stays as typed: the rules then refuse it. */
const day = (text: string): string => (text.trim() === '' ? '' : (parseFrenchDay(text) ?? text.trim()));

/** Empty form, or the entry being corrected. Never the answers already in the case. */
export function startDraft(target: EntryTarget, c: FieldCase, today: string, entry?: FieldEntry): Draft {
  const planned = target.type === 'visit' ? c.followups.find((f) => f.id === target.itemId) : undefined;
  const empty: Draft = {
    kind: planned?.kind ?? 'VISITE', doneOn: frenchDay(today), factOn: frenchDay(today), effectiveOn: '', nextCheckOn: '',
    schooling: '', support: '', nextSteps: '', note: '', result: '', blockReason: '', setAsideReason: '', replacement: '',
  };
  if (!entry) return empty;
  const d = { ...empty, ...entry.data } as Draft;
  if (entry.type === 'visit') return { ...d, doneOn: typed(entry.data.doneOn) };
  if (entry.type === 'fact') return { ...d, factOn: typed(entry.data.factOn) };
  return { ...d, effectiveOn: typed(entry.data.effectiveOn), nextCheckOn: typed(entry.data.nextCheckOn) };
}

/** One answer changed: a finding it no longer allows is taken away, never replaced by another one. */
export function changeDraft(d: Draft, change: Partial<Draft>): Draft {
  const next = { ...d, ...change };
  return next.finding && !findingAllowed(next.finding, next) ? { ...next, finding: undefined } : next;
}

/** Fields asked for each state of a measure; what was typed for another state is not sent. */
export const MEASURE_FIELDS: Record<MeasureStatus, readonly ('effectiveOn' | 'nextCheckOn' | 'result' | 'blockReason' | 'setAsideReason' | 'replacement')[]> = {
  PLANIFIEE: ['nextCheckOn'],
  EN_COURS: ['nextCheckOn'],
  BLOQUEE: ['blockReason', 'nextCheckOn'],
  REALISEE: ['effectiveOn', 'result', 'nextCheckOn'],
  VERIFIEE: ['effectiveOn', 'result'],
  ECARTEE: ['setAsideReason', 'replacement'],
};

export function draftEntry(target: EntryTarget, d: Draft, c: FieldCase, today: string): { content: EntryContent } | { error: string } {
  let content: EntryContent;
  if (target.type === 'fact') {
    content = { type: 'fact', itemId: null, data: { key: target.key, value: d.value!, origin: d.origin!, factOn: day(d.factOn), note: d.note } };
  } else if (target.type === 'visit') {
    const { kind, inPerson, childInterviewed, workElsewhere, dangerNow, needsOpen, contradiction, finding, schooling, support, nextSteps, note } = d;
    content = { type: 'visit', itemId: target.itemId, data: { kind, doneOn: day(d.doneOn), inPerson, childInterviewed, workElsewhere, dangerNow, needsOpen, contradiction, finding, schooling, support, nextSteps, note } };
  } else {
    if (!d.status) return { error: 'Indiquez où en est la mesure.' };
    const values = { ...d, effectiveOn: day(d.effectiveOn), nextCheckOn: day(d.nextCheckOn) };
    content = { type: 'measure', itemId: target.itemId, data: { status: d.status, ...Object.fromEntries(MEASURE_FIELDS[d.status].map((k) => [k, values[k]])) } };
  }
  const clean = cleanEntry(content);
  const error = entryError(clean, c, today);
  if (error) return { error };
  if (clean.type === 'measure' && Object.keys(clean.data).length === 1 && c.measures.some((m) => m.id === clean.itemId && m.status === clean.data.status)) {
    return { error: 'Rien n’a changé pour cette mesure.' };
  }
  return { content: clean };
}
