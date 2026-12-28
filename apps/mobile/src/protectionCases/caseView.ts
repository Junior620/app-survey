import { needsSpecialisedCircuit, loadRemediationPolicy, questionsToAsk, type CaseFact, type OpenQuestion } from '@appsurvey/clmrs-engine/src/individual/remediation';
import {
  FACT_LABELS,
  FINDING_LABELS,
  FOLLOWUP_LABELS,
  FOLLOWUP_STATE_LABELS,
  MEASURE_STATUS_LABELS,
  ORIGIN_LABELS,
  STATUS_LABELS,
} from '@appsurvey/shared/src/protection/followup';
import type { EntryContent, EntryStatus, FieldCase, FieldEntry } from './types';

/** What the screens say about a case. The questions come from the same engine as the portal. */
const POLICY = loadRemediationPolicy();
export const questionText = (key: string): string => POLICY.questions[key] ?? key;
/** « Oui » to these sends the case to the specialised circuit (server rule, same list). */
export const restrictsAccess = (key: string): boolean => POLICY.circuitSpecialise.constats.includes(key);

export const ENTRY_STATUS_LABELS: Record<EntryStatus, string> = {
  A_ENVOYER: 'En attente d’envoi',
  EN_ENVOI: 'Envoi à vérifier',
  CONFLIT: 'Le dossier a changé : à décider',
  REFUSE: 'Refusée par le serveur',
  PLUS_CONFIE: 'Dossier retiré : non envoyée',
};
export const isWaiting = (e: Pick<FieldEntry, 'status'>) => e.status === 'A_ENVOYER' || e.status === 'EN_ENVOI';

/** « 28/12/2026 ». */
export const frenchDay = (iso: string | null | undefined): string => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—');

/** First name and reference: what the person needs to find the right child on site. */
export const caseTitle = (c: FieldCase): string => [c.firstName ?? 'Prénom non connu', c.childRef].join(' · ');
export const casePlace = (c: FieldCase): string => [c.planterName ?? c.planterCode, c.siteName, c.secteurName].filter(Boolean).join(' · ');

const RANK: Record<FieldCase['priority'], number> = { IMMEDIATE: 0, ELEVEE: 1, SOUTIEN_SCOLAIRE: 2, AUCUNE: 3 };
/** Immediate danger, then what is late, then the priority and the nearest date. */
export const sortCases = (cases: readonly FieldCase[]): FieldCase[] => {
  const order = (c: FieldCase) => [c.urgent || c.priority === 'IMMEDIATE' ? 0 : 1, c.late ? 0 : 1, RANK[c.priority]];
  return [...cases].sort((a, b) => {
    const [x, y] = [order(a), order(b)];
    const i = x.findIndex((v, n) => v !== y[n]);
    return i >= 0 ? x[i]! - y[i]! : (a.nextDue ?? '9999').localeCompare(b.nextDue ?? '9999') || a.childRef.localeCompare(b.childRef);
  });
};

export function entryTitle(e: EntryContent, c: FieldCase | null): string {
  if (e.type === 'fact') return `${questionText(e.data.key)} ${FACT_LABELS[e.data.value]}`;
  if (e.type === 'visit') return `${FOLLOWUP_LABELS[e.data.kind]} du ${frenchDay(e.data.doneOn)}${e.data.finding ? ` : ${FINDING_LABELS[e.data.finding].toLowerCase()}` : ''}`;
  const m = c?.measures.find((x) => x.id === e.itemId);
  return `${m ? m.title : 'Mesure du plan'} : ${MEASURE_STATUS_LABELS[e.data.status].toLowerCase()}`;
}

/** Questions of a visit, asked and read back with the same words (same as the portal). */
export const VISIT_QUESTIONS = {
  inPerson: 'La visite a-t-elle eu lieu en personne ?',
  childInterviewed: 'L’enfant a-t-il été entendu en personne ?',
  workElsewhere: 'Travaille-t-il sur un autre site ou à une autre tâche ?',
  dangerNow: 'Est-il en danger maintenant ?',
  needsOpen: 'Reste-t-il un besoin non traité ?',
  contradiction: 'Y a-t-il une contradiction importante, par exemple avec une enquête ?',
} as const;
const TEXTS: Record<string, string> = {
  schooling: 'École', support: 'Aide vraiment reçue', nextSteps: 'Prochaines étapes', note: 'Note', result: 'Résultat constaté',
  blockReason: 'Ce qui bloque', setAsideReason: 'Pourquoi la mesure est écartée', replacement: 'Solution sûre qui la remplace',
};

/** Everything the person wrote, in words. */
export function entryLines(e: EntryContent, c: FieldCase | null): string[] {
  const texts = Object.entries(TEXTS).flatMap(([k, label]) => {
    const v = (e.data as Record<string, unknown>)[k];
    return typeof v === 'string' && v !== '' ? [`${label} : ${v}`] : [];
  });
  if (e.type === 'fact') return [`${questionText(e.data.key)} ${FACT_LABELS[e.data.value]}`, `Origine : ${ORIGIN_LABELS[e.data.origin].toLowerCase()}`, `Date du constat : ${frenchDay(e.data.factOn)}`, ...texts];
  if (e.type === 'measure') {
    const { effectiveOn, nextCheckOn } = e.data;
    return [entryTitle(e, c), ...(effectiveOn ? [`Date où l’action a vraiment eu lieu : ${frenchDay(effectiveOn)}`] : []), ...(nextCheckOn ? [`Prochain contrôle : ${frenchDay(nextCheckOn)}`] : []), ...texts];
  }
  const v = e.data;
  const answers = (Object.keys(VISIT_QUESTIONS) as (keyof typeof VISIT_QUESTIONS)[]).flatMap((k) => (typeof v[k] === 'boolean' ? [`${VISIT_QUESTIONS[k]} ${v[k] ? 'Oui' : 'Non'}`] : []));
  return [FOLLOWUP_LABELS[v.kind], `Date réelle : ${frenchDay(v.doneOn)}`, ...answers, ...(v.finding ? [`Constat : ${FINDING_LABELS[v.finding].toLowerCase()}`] : []), ...texts];
}

const caseFacts = (c: FieldCase, entries: readonly FieldEntry[]): CaseFact[] => [
  ...c.motifs.map((m, i): CaseFact => ({ kind: 'motif', regle: m.regle, activite: m.activite, questionRef: '', ref: `motif-${i}`, on: m.on, origin: '', label: m.regle })),
  ...c.facts.map((f): CaseFact => ({ kind: 'constat', key: f.key, value: f.value, ref: `fait-${f.key}`, on: f.factOn, origin: f.origin, label: f.key })),
  // An answer waiting on the phone counts for the questions left to ask, whatever its date.
  ...entries.flatMap((e): CaseFact[] =>
    e.type === 'fact' && e.caseId === c.id && isWaiting(e) ? [{ kind: 'constat', key: e.data.key, value: e.data.value, ref: e.key, on: '9999-12-31', origin: e.data.origin, label: e.data.key }] : []
  ),
];

/** Questions still to ask, those already answered on the phone left out. */
export const openQuestions = (c: FieldCase, entries: readonly FieldEntry[] = []): OpenQuestion[] => {
  const waiting = new Set(entries.flatMap((e) => (e.type === 'fact' && e.caseId === c.id ? [e.data.key] : [])));
  return questionsToAsk(caseFacts(c, entries), c.householdSignals).filter((q) => !waiting.has(q.key));
};

/** Same words as the plan in the portal. */
export const SPECIALISED_CIRCUIT =
  'Circuit spécialisé. Ne confrontez pas l’auteur présumé, ne prévenez pas la famille automatiquement et ne répétez pas les entretiens. Vérifiez d’abord qu’un adulte sûr peut être contacté.';

/** Contact with the family may put the child at risk: the specialised circuit decides first. */
export function contactAtRisk(c: FieldCase, entries: readonly FieldEntry[] = []): boolean {
  const facts = caseFacts(c, entries);
  const safe = facts.filter((f) => f.kind === 'constat' && f.key === 'contact_sur').at(-1);
  return (c.restricted || needsSpecialisedCircuit(facts)) && !(safe?.kind === 'constat' && safe.value === 'OUI');
}

/** The entry of this phone that already concerns this visit, question or measure, if any. */
export const entryFor = (entries: readonly FieldEntry[], caseId: string, type: FieldEntry['type'], item: string): FieldEntry | undefined =>
  entries.find((e) => e.caseId === caseId && e.type === type && (e.type === 'fact' ? e.data.key : e.itemId) === item);

/** What changed between two versions of a case, in words, for the person who wrote something on the older one. */
export function caseChanges(before: FieldCase, after: FieldCase): string[] {
  const out: string[] = [];
  if (before.status !== after.status) out.push(`État du cas : ${STATUS_LABELS[before.status].toLowerCase()} → ${STATUS_LABELS[after.status].toLowerCase()}`);
  if (before.followupState !== after.followupState) out.push(`Suivi : ${FOLLOWUP_STATE_LABELS[after.followupState].toLowerCase()}`);
  if (!before.restricted && after.restricted) out.push('Accès limité au circuit de protection spécialisée');
  if (before.cycle !== after.cycle) out.push('Le cas a été rouvert : les anciennes visites ne comptent plus');
  if (before.zoneName !== after.zoneName) out.push(`Zone des faits : ${after.zoneName ?? 'à préciser'}`);
  if (before.dueOn !== after.dueOn) out.push(`À examiner avant le : ${frenchDay(after.dueOn)}`);
  for (const f of after.facts) {
    const old = before.facts.find((x) => x.key === f.key);
    if (!old || old.value !== f.value || old.factOn !== f.factOn || old.origin !== f.origin) out.push(`Réponse : ${questionText(f.key)} ${FACT_LABELS[f.value]}`);
  }
  for (const m of after.measures) {
    const old = before.measures.find((x) => x.id === m.id);
    if (!old) out.push(`Mesure ajoutée : ${m.title}`);
    else if (old.status !== m.status) out.push(`Mesure « ${m.title} » : ${MEASURE_STATUS_LABELS[old.status].toLowerCase()} → ${MEASURE_STATUS_LABELS[m.status].toLowerCase()}`);
    else if (JSON.stringify(old) !== JSON.stringify(m)) out.push(`Mesure modifiée : ${m.title}`);
  }
  for (const m of before.measures) if (!after.measures.some((x) => x.id === m.id)) out.push(`Mesure écartée : ${m.title}`);
  for (const v of after.followups) {
    const old = before.followups.find((x) => x.id === v.id);
    if (v.doneOn && !old?.doneOn) out.push(`${FOLLOWUP_LABELS[v.kind]} faite le ${frenchDay(v.doneOn)}${v.finding ? ` : ${FINDING_LABELS[v.finding].toLowerCase()}` : ''}`);
    else if (!old || old.plannedOn !== v.plannedOn) out.push(`${FOLLOWUP_LABELS[v.kind]} prévue le ${frenchDay(v.plannedOn)}`);
  }
  const rules = (c: FieldCase) => c.motifs.map((m) => `${m.regle}|${m.activite}|${m.on}`).sort().join();
  if (rules(before) !== rules(after)) out.push('Une nouvelle enquête a été reçue');
  return out;
}
/** Said when the version moved without anything this phone shows. */
export const HIDDEN_CHANGE = 'Une information qui n’est pas affichée sur le téléphone a été modifiée sur le portail';
