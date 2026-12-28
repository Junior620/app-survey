/**
 * What follows the detection: measures PROPOSED for one case, questions still to ask, deadlines.
 * Deterministic, explainable, no free-text search, no network. The catalogue was approved in writing on
 * 2026-12-28 (docs/protection-enfant/REMEDIATION.md): any change needs a new version and a new approval. A person keeps, adapts or sets aside each
 * proposal (portal, migration 029): this file never confirms, notifies, sanctions or closes anything.
 * Not exported by ./index on purpose: the survey does not need it. The portal uses all of it; the phone
 * only asks the open questions of the cases given to the person (apps/mobile/src/protectionCases).
 */
import catalogue from '../../packs/cm_pe_remediation_2026.json';

export type ServiceKind =
  | 'PROTECTION' | 'SANTE' | 'PSYCHOSOCIAL' | 'ETAT_CIVIL' | 'ECOLE' | 'FORMATION'
  | 'TRANSPORT' | 'AIDE_SOCIALE' | 'ECONOMIE' | 'GARDE' | 'MAIN_OEUVRE';
export type MeasureLevel = 'SECURITE' | 'ARRET' | 'CAUSE' | 'PREVENTION';

/** One validated fact of the case, with its origin. `ref` finds it again (evaluation, survey, entry). */
export type CaseFact = { ref: string; on: string; origin: string; label: string } & (
  | { kind: 'motif'; regle: string; activite: string | null; questionRef: string }
  | { kind: 'reponse'; question: string; valeurs: string[] }
  | { kind: 'constat'; key: string; value: 'OUI' | 'NON' | 'INCONNU' }
);

type MotifTrigger = { regles?: string[]; activites?: string[]; saufActivites?: string[]; questions?: string[] };
export type RemediationMeasure = {
  code: string;
  niveau: MeasureLevel;
  /** Cannot be set aside without a safe replacement. */
  essentielle: boolean;
  /** Involves the family or the farm: suspended while a contact may put the child at risk. */
  contact: boolean;
  /** Outside service it depends on, null when the team can do it alone. */
  service: ServiceKind | null;
  ageMin?: number;
  /** « Ne sait pas » is enough to propose it. */
  inconnuSuffit?: boolean;
  besoin: string;
  action: string;
  pilote: string;
  controle: string;
  verifier: string[];
  sources: string[];
  avertissement: string | null;
  si: { constats?: string[]; motifs?: MotifTrigger[]; reponses?: { question: string; valeurs: string[] }[] };
};
type Shift = { mois?: number; jours?: number };
export type RemediationPolicy = {
  id: string;
  version: string;
  statut: 'DRAFT' | 'PUBLISHED' | 'RETIRED';
  sources: Record<string, { titre: string; url: string | null }>;
  questions: Record<string, string>;
  gravite: string[];
  circuitSpecialise: { regles: string[]; constats: string[] };
  calendriers: { code: string; calendrier: 'ICI' | 'RA' | 'RA_AUDIT'; depuis: 'identification' | 'visite' | 'plainte' | 'audit'; aPartirDe?: Shift; ajout: Shift; titre: string; source: string; lu: boolean }[];
  mesures: RemediationMeasure[];
  revue: RemediationMeasure;
};

export type PlannedMeasure = { code: string; status: string; /** Day of the refusal or of the check. */ decidedOn: string };
export type CaseState = {
  caseRef: string;
  /** A person confirmed the case (or it is being remedied or followed). */
  confirmed: boolean;
  /** A need without any sign of work: helped without opening a work case. */
  socialOnly: boolean;
  age: number | null;
  plan: PlannedMeasure[];
};

export type RemediationProposal = {
  code: string;
  caseRef: string;
  measure: RemediationMeasure;
  /** Why: the facts themselves, never a deduction. */
  reasons: { ref: string; label: string; on: string; origin: string }[];
  priority: 'URGENTE' | 'HAUTE' | 'NORMALE';
  proposedOwnerRole: string;
  /** Conditions to check with the person in charge, as questions. */
  prerequisites: string[];
  expectedOutcome: string;
  /** null: no outside service needed. false: « Partenaire à rechercher ». */
  serviceAvailable: boolean | null;
  /** The contact may put the child at risk: evaluate it before doing anything. */
  suspended: boolean;
  /** Already done or refused earlier, proposed again because of a newer fact. */
  renewed: boolean;
  state: 'PROPOSEE';
  policyVersion: string;
};
export type OpenQuestion = { key: string; text: string; answer: 'INCONNU' | null; measures: string[]; first: boolean };

export function loadRemediationPolicy(): RemediationPolicy {
  return catalogue as RemediationPolicy;
}

const PRIORITY: Record<MeasureLevel, RemediationProposal['priority']> = { SECURITE: 'URGENTE', ARRET: 'HAUTE', CAUSE: 'NORMALE', PREVENTION: 'NORMALE' };
const LEVELS: MeasureLevel[] = ['SECURITE', 'ARRET', 'CAUSE', 'PREVENTION'];
const day = (iso: string) => iso.slice(0, 10);

const matches = (t: MotifTrigger, f: Extract<CaseFact, { kind: 'motif' }>) =>
  (!t.regles || t.regles.includes(f.regle)) &&
  (!t.activites || (f.activite != null && t.activites.includes(f.activite))) &&
  !(f.activite != null && t.saufActivites?.includes(f.activite)) &&
  (!t.questions || t.questions.includes(f.questionRef));

/** Latest answer of the staff for each question. `facts` may come in any order. */
function latestAnswers(facts: readonly CaseFact[]) {
  const out = new Map<string, Extract<CaseFact, { kind: 'constat' }>>();
  for (const f of facts) {
    if (f.kind !== 'constat') continue;
    const seen = out.get(f.key);
    if (!seen || f.on >= seen.on) out.set(f.key, f);
  }
  return out;
}

/** Suspected constraint, trafficking or violence: only the specialised circuit may read and act. */
export function needsSpecialisedCircuit(facts: readonly CaseFact[], policy: RemediationPolicy = loadRemediationPolicy()): boolean {
  const answers = latestAnswers(facts);
  return (
    facts.some((f) => f.kind === 'motif' && policy.circuitSpecialise.regles.includes(f.regle)) ||
    policy.circuitSpecialise.constats.some((k) => answers.get(k)?.value === 'OUI')
  );
}

function reasonsFor(m: RemediationMeasure, facts: readonly CaseFact[], answers: ReturnType<typeof latestAnswers>): CaseFact[] {
  const said = (m.si.constats ?? []).map((k) => answers.get(k)).filter((f) => f !== undefined);
  const yes = said.filter((f) => f.value === 'OUI' || (m.inconnuSuffit && f.value === 'INCONNU'));
  // « Non », checked by a person, answers what the surveys had signalled up to that day.
  const no = said.filter((f) => f.value === 'NON').map((f) => day(f.on)).sort().at(-1);
  const signalled = facts.filter(
    (f) =>
      ((f.kind === 'motif' && m.si.motifs?.some((t) => matches(t, f))) ||
        (f.kind === 'reponse' && m.si.reponses?.some((t) => t.question === f.question && t.valeurs.some((v) => f.valeurs.includes(v))))) &&
      !(no && day(f.on) <= no)
  );
  return [...yes, ...signalled];
}

/** Measures that answer the facts of this case, most urgent first. */
export function suggestRemediations(facts: readonly CaseFact[], state: CaseState, availableServices: readonly ServiceKind[], policy: RemediationPolicy = loadRemediationPolicy()): RemediationProposal[] {
  const answers = latestAnswers(facts);
  const contactAtRisk = needsSpecialisedCircuit(facts, policy) && answers.get('contact_sur')?.value !== 'OUI';
  const found = policy.mesures
    .filter((m) => m.ageMin == null || state.age == null || state.age >= m.ageMin)
    .map((m) => ({ m, why: reasonsFor(m, facts, answers) }));

  // A forbidden task that no « stop the work » measure answers: never left without an action.
  const stops = policy.mesures.filter((m) => m.niveau === 'ARRET').flatMap((m) => m.si.motifs ?? []);
  const uncovered = facts.filter((f) => f.kind === 'motif' && ['PE02', 'PE04', 'PE06', 'PE09'].includes(f.regle) && f.activite !== 'BLESSURE' && !stops.some((t) => matches(t, f)));
  found.push({ m: policy.revue, why: uncovered });

  return found
    .filter(({ m, why }) => why.length > 0 && (state.confirmed || m.niveau === 'SECURITE' || (state.socialOnly && m.niveau === 'CAUSE')))
    .flatMap(({ m, why }) => {
      // The plan already decided stays: same need, same code, only new reasons bring it back.
      const past = state.plan.filter((p) => p.code === m.code);
      if (past.some((p) => !['VERIFIEE', 'ECARTEE'].includes(p.status))) return [];
      const decided = past.map((p) => day(p.decidedOn)).sort().at(-1);
      const reasons = decided ? why.filter((f) => day(f.on) > decided) : why;
      if (!reasons.length) return [];
      return [{
        code: m.code,
        caseRef: state.caseRef,
        measure: m,
        reasons: reasons.map(({ ref, label, on, origin }) => ({ ref, label, on, origin })),
        priority: PRIORITY[m.niveau],
        proposedOwnerRole: m.pilote,
        prerequisites: [
          ...(m.ageMin != null && state.age == null ? [`L'enfant a-t-il au moins ${m.ageMin} ans ?`] : []),
          ...m.verifier.filter((k) => (answers.get(k)?.value ?? 'INCONNU') === 'INCONNU').map((k) => policy.questions[k] ?? k),
        ],
        expectedOutcome: m.controle,
        serviceAvailable: m.service === null ? null : availableServices.includes(m.service),
        suspended: contactAtRisk && m.contact,
        renewed: decided !== undefined,
        state: 'PROPOSEE' as const,
        policyVersion: policy.version,
      }];
    })
    .sort((a, b) => LEVELS.indexOf(a.measure.niveau) - LEVELS.indexOf(b.measure.niveau) || a.code.localeCompare(b.code));
}

/** Needs the surveys do not collect, or left unknown: questions for the authorised staff. */
export function questionsToAsk(facts: readonly CaseFact[], householdSignals: readonly string[], policy: RemediationPolicy = loadRemediationPolicy()): OpenQuestion[] {
  const answers = latestAnswers(facts);
  // Safety first; then what a signal of the household suggests, without ever copying it onto the child.
  const first = new Set(['danger_en_cours', 'blessure', 'contrainte', 'contact_sur']);
  for (const f of facts) if (f.kind === 'motif' && ['PE02', 'PE04', 'PE05', 'PE06', 'PE09'].includes(f.regle)) first.add('manque_main_oeuvre');
  if (householdSignals.some((s) => s.startsWith('DIFFICULTE_'))) first.add('materiel_manquant').add('difficulte_economique');
  if (householdSignals.includes('CHOC_DESCOLARISATION')) first.add('non_scolarise');
  if (householdSignals.includes('CHOC_TRAVAIL_ENFANT')) first.add('revenu_dependant');
  return Object.entries(policy.questions)
    .filter(([key]) => !policy.gravite.includes(key) && (answers.get(key)?.value ?? 'INCONNU') === 'INCONNU')
    .map(([key, text]) => ({
      key,
      text,
      answer: answers.has(key) ? ('INCONNU' as const) : null,
      measures: policy.mesures.filter((m) => m.si.constats?.includes(key)).map((m) => m.code),
      first: first.has(key),
    }))
    .sort((a, b) => Number(b.first) - Number(a.first));
}

/** Rainforest Alliance severity test: one « oui » is enough; an unknown without any « oui » is not a « non ». */
export function severity(facts: readonly CaseFact[], policy: RemediationPolicy = loadRemediationPolicy()): 'GRAVE' | 'NON_GRAVE' | 'A_COMPLETER' {
  const answers = latestAnswers(facts);
  const values = policy.gravite.map((k) => answers.get(k)?.value);
  if (values.includes('OUI')) return 'GRAVE';
  return values.every((v) => v === 'NON') ? 'NON_GRAVE' : 'A_COMPLETER';
}

/** Calendar months, like « date + interval » in the database: 30 November + 3 months = 28 or 29 February. */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = day(date).split('-').map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10);
}
const shift = (date: string, by: Shift) => {
  const at = addMonths(date, by.mois ?? 0);
  return by.jours ? new Date(Date.parse(at) + by.jours * 86_400_000).toISOString().slice(0, 10) : at;
};

export type DeadlineInput = {
  today: string;
  identifiedOn: string | null;
  /** Start of the current follow-up cycle when the case was reopened. */
  cycleStartedOn: string | null;
  complaintOn: string | null;
  auditLastDay: string | null;
  /** Last follow-up visit made in person with the child. */
  lastVisitOn: string | null;
  /** Dates of what was really done; null: not done, undefined: the file cannot tell. */
  done: Partial<Record<string, string | null>>;
};
export type Deadline = { code: string; calendar: string; title: string; from: string | null; due: string; doneOn: string | null; state: 'FAIT' | 'FAIT_EN_RETARD' | 'EN_RETARD' | 'A_VENIR' | 'A_CONTROLER'; source: string; sourceRead: boolean };

/** Deadlines of the calendars that apply (a start date was entered). Never a reason to wait. */
export function deadlines(input: DeadlineInput, policy: RemediationPolicy = loadRemediationPolicy()): Deadline[] {
  const start = {
    identification: input.identifiedOn,
    visite: [input.cycleStartedOn ?? input.identifiedOn, input.lastVisitOn].filter((d) => d != null).sort().at(-1) ?? null,
    plainte: input.complaintOn,
    audit: input.auditLastDay,
  };
  return policy.calendriers.flatMap((c) => {
    const from = start[c.depuis];
    if (!from) return [];
    const due = shift(from, c.ajout);
    const doneOn = input.done[c.code];
    const state: Deadline['state'] = doneOn ? (day(doneOn) <= due ? 'FAIT' : 'FAIT_EN_RETARD') : due >= input.today ? 'A_VENIR' : doneOn === null ? 'EN_RETARD' : 'A_CONTROLER';
    return [{ code: c.code, calendar: c.calendrier, title: c.titre, from: c.aPartirDe ? shift(from, c.aPartirDe) : null, due, doneOn: doneOn ?? null, state, source: c.source, sourceRead: c.lu }];
  });
}

export type FollowupVisit = { kind: string; doneOn: string | null; inPerson: boolean | null; childInterviewed: boolean | null; finding: string | null };
/** Window of the next visit that could complete the series of two, null when the series is not started. */
export function nextVisitWindow(visits: readonly FollowupVisit[]): { from: string; to: string } | null {
  const last = visits.filter((v) => v.kind === 'VISITE' && v.doneOn).sort((a, b) => a.doneOn!.localeCompare(b.doneOn!)).at(-1);
  if (!last || last.finding !== 'ABSENCE' || !last.inPerson || !last.childInterviewed) return null;
  return { from: addMonths(last.doneOn!, 3), to: addMonths(last.doneOn!, 6) };
}
