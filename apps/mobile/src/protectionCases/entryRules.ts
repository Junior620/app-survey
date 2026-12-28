import { NEXT_MEASURE_STATUS, type Finding } from '@appsurvey/shared/src/protection/followup';
import type { EntryContent, FactData, FieldCase, FieldMeasure, MeasureData, VisitData } from './types';

/**
 * The rules of the server (web_protection_visit_save, _fact_save and _measure_save, migration 029),
 * checked when the person writes: a visit made far from the network must not be refused days later.
 * The server checks them again. apps/web/rls/protection_field.rls.test.ts compares both.
 */
const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const isDay = (v: string | null | undefined): v is string => {
  if (!v || !DAY.test(v)) return false;
  const at = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === v;
};

/** « 5/1/2027 » or « 05/01/2027 » → « 2027-01-05 »; null when it is not a day. */
export function parseFrenchDay(typed: string): string | null {
  const m = /^\s*(\d{1,2})[/. -](\d{1,2})[/. -](\d{4})\s*$/.exec(typed);
  const iso = m ? `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}` : null;
  return isDay(iso) ? iso : null;
}

/** Digits typed on the number pad become « 05/01/2027 »; the bars never block the delete key. */
export function typeDay(text: string): string {
  const whole = parseFrenchDay(text);
  if (whole) return `${whole.slice(8)}/${whole.slice(5, 7)}/${whole.slice(0, 4)}`;
  const d = text.replace(/\D/g, '').slice(0, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join('/');
}

/** Today in Douala (UTC+1, no summer time), as the server counts days. */
export const doualaToday = (now: Date = new Date()): string => new Date(now.getTime() + 3_600_000).toISOString().slice(0, 10);

const long = (v: string | null | undefined, min = 10) => (v ?? '').trim().length >= min;
const DAY_ERROR = 'Indiquez une date valable (jour, mois, année).';

/** « Pas de travail constaté » needs a talk in person with the child, and no work elsewhere. */
export function findingAllowed(finding: Finding, v: Pick<VisitData, 'inPerson' | 'childInterviewed' | 'workElsewhere'>): boolean {
  return finding !== 'ABSENCE' || (v.inPerson === true && v.childInterviewed === true && v.workElsewhere === false);
}

export function visitError(v: VisitData, c: Pick<FieldCase, 'identifiedOn' | 'cycleStartedOn'>, today: string): string | null {
  if (!isDay(v.doneOn)) return DAY_ERROR;
  if (v.doneOn > today) return 'Une visite faite ne peut pas être dans le futur.';
  if (v.kind !== 'VISITE' && v.kind !== 'SECURITE') return null;
  const start = c.cycleStartedOn ?? c.identifiedOn;
  if (start && v.doneOn < start) return 'Une visite de suivi ne peut pas être antérieure à l’identification du cas.';
  const answers = [v.inPerson, v.childInterviewed, v.workElsewhere, v.dangerNow, v.needsOpen, v.contradiction];
  if (answers.some((a) => typeof a !== 'boolean') || !v.finding) return 'Répondez à toutes les questions de la visite.';
  if (v.finding === 'ABSENCE' && !(v.inPerson && v.childInterviewed)) return 'Sans entretien en personne avec l’enfant, le constat est « indéterminé ».';
  if (v.finding === 'ABSENCE' && v.workElsewhere) return 'Un travail sur un autre site ou une autre tâche compte : le constat est « le travail continue ».';
  return null;
}

export function factError(f: Partial<FactData>, today: string): string | null {
  if (!f.key || !/^[a-z_]{3,40}$/.test(f.key) || !f.value || !f.origin) return 'Indiquez la réponse et d’où elle vient.';
  if (!isDay(f.factOn)) return DAY_ERROR;
  if (f.factOn > today) return 'La date du constat ne peut pas être dans le futur.';
  return null;
}

/** `m` is the measure as downloaded: a date or a result already there does not have to be typed again. */
export function measureError(d: MeasureData, m: FieldMeasure, today: string): string | null {
  if (!NEXT_MEASURE_STATUS[m.status].includes(d.status)) return 'Ce changement d’état n’est pas possible pour cette mesure.';
  const effectiveOn = d.effectiveOn ?? m.effectiveOn ?? '';
  if (effectiveOn !== '' && !isDay(effectiveOn)) return DAY_ERROR;
  if (d.nextCheckOn && !isDay(d.nextCheckOn)) return DAY_ERROR;
  if (d.status === 'BLOQUEE' && !long(d.blockReason ?? m.blockReason)) return 'Expliquez ce qui bloque (au moins 10 caractères).';
  if ((d.status === 'REALISEE' || d.status === 'VERIFIEE') && effectiveOn === '') return 'Indiquez la date à laquelle l’action a vraiment eu lieu.';
  if (effectiveOn > today) return 'La date de réalisation ne peut pas être dans le futur.';
  if (d.status === 'VERIFIEE' && !long(d.result ?? m.result)) return 'Décrivez le résultat constaté (au moins 10 caractères).';
  if (d.status === 'ECARTEE' && !long(d.setAsideReason)) return 'Expliquez pourquoi la mesure est écartée (au moins 10 caractères).';
  if (d.status === 'ECARTEE' && m.essential && !long(d.replacement)) return 'Cette action est essentielle : décrivez la solution sûre qui la remplace (au moins 10 caractères).';
  return null;
}

/** Same rule for a new entry and for one that is kept after a conflict. */
export function entryError(entry: EntryContent, c: FieldCase, today: string): string | null {
  if (entry.type === 'fact') return c.may.qualify ? factError(entry.data, today) : 'Votre rôle ne permet pas de répondre aux questions.';
  if (!c.may.support) return 'Votre rôle ne permet pas cette action.';
  if (entry.type === 'visit') {
    const planned = entry.itemId ? c.followups.find((f) => f.id === entry.itemId) : undefined;
    if (entry.itemId && (!planned || planned.doneOn)) return 'Cette visite est déjà enregistrée. Ajoutez une nouvelle visite.';
    return visitError(entry.data, c, today);
  }
  const m = c.measures.find((x) => x.id === entry.itemId);
  return m ? measureError(entry.data, m, today) : 'Cette mesure n’est plus dans le plan.';
}

/** What the server is sent: trimmed, nothing empty, and no answers that do not belong to the type. */
export function cleanEntry(entry: EntryContent): EntryContent {
  const trimmed = Object.fromEntries(
    Object.entries(entry.data)
      .map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v])
      .filter(([, v]) => v !== undefined && v !== '')
  );
  if (entry.type === 'visit' && entry.data.kind !== 'VISITE' && entry.data.kind !== 'SECURITE') {
    const { kind, doneOn, nextSteps, note } = trimmed as VisitData;
    return { ...entry, data: { kind, doneOn, ...(nextSteps ? { nextSteps } : {}), ...(note ? { note } : {}) } };
  }
  return { ...entry, data: trimmed } as EntryContent;
}
