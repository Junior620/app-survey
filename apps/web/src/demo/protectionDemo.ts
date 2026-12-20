// Each function from the file that defines it (the engine is a CommonJS package).
import { evaluateVisit } from '../../../../packages/clmrs-engine/src/individual/evaluateChildProtection';
import { shiftDays } from '../../../../packages/clmrs-engine/src/individual/ageAtFacts';
import { loadProtectionRuleSet } from '../../../../packages/clmrs-engine/src/individual';
import type { ChildEvaluation } from '../../../../packages/clmrs-engine/src/individual/types';
import type { RowLike, TreeLike } from '../../../../packages/clmrs-engine/src/individual/tree';
import {
  filterCases,
  reasonError,
  type CaseEvent,
  type CaseStatus,
  type ChildEvaluationView,
  type FollowupKind,
  type IdentityCheck,
  type Priority,
  type ProtectionCaseDetail,
  type ProtectionCaseRow,
  type ProtectionCounters,
  type ProtectionFilters,
  type StaffMember,
} from '../domain/protection';

/**
 * Demonstration of the child-protection area: FICTIONAL visits, evaluated by the real engine
 * (packages/clmrs-engine/src/individual), then cases opened with the same rule as the server
 * (migration 024, protection_attach_case). Names are invented.
 */

const ans = (value: unknown) => ({ value, activity: { active: true, reason: null } });
const row = (rowId: string, answers: Record<string, unknown>, rosters: Record<string, RowLike[]> = {}, sourceValue: unknown = rowId): RowLike =>
  ({ rowId, sourceValue, activity: { active: true }, answers: Object.fromEntries(Object.entries(answers).map(([k, v]) => [k, ans(v)])), rosters }) as RowLike;
const tree = (rows: RowLike[], rosters: Record<string, RowLike[]> = {}): TreeLike => ({ answers: {}, rosters: { hh_roster: rows, ...rosters } }) as TreeLike;
const v6 = (id: string, answers: Record<string, unknown>, acts: RowLike[] = []) =>
  row(id, { pe_assent: '1', pe_respondent: '1', pe_safe: '1', pe_coercion: '0', pe_obs: '2', ...answers }, { pe_act_roster: acts });

type Visit = {
  responseId: string;
  household: string;
  siteId: string;
  agentId: string;
  version: string;
  daysAgo: number;
  members: Array<{ id: string; name: string; age: number; sex: '1' | '2' }>;
  child: RowLike[];
  householdRosters?: Record<string, RowLike[]>;
};

const AGENT_N = '00000000-0000-4000-8000-000000000003';
const AGENT_S = '00000000-0000-4000-8000-000000000005';
const DURA = '00000000-0000-4000-8000-000000000002';

function visits(now: string): Visit[] {
  const ago = (d: number) => shiftDays(now, -d).slice(0, 10);
  return [
    {
      responseId: 'pe-demo-1', household: 'hh-demo-1', siteId: 'site-nord', agentId: AGENT_N, version: '6-draft', daysAgo: 6,
      members: [{ id: 'm1', name: 'Awa', age: 13, sex: '2' }, { id: 'm2', name: 'Koffi', age: 10, sex: '1' }],
      householdRosters: { shock_roster: [row('s1', { coping: ['008'] })] },
      child: [
        v6('m1', { cl_work_12m: ['HK'] }, [row('HK', { pe_role: 'T', pe_last_date: ago(61), pe_ongoing: '0', pe_chem_use: ['MEL'], pe_impact: ['none'] })]),
        v6('m2', { cl_work_12m: ['none'], cl_missed: '1', cl_missed_why: ['1'] }),
      ],
    },
    {
      responseId: 'pe-demo-2', household: 'hh-demo-2', siteId: 'site-nord', agentId: AGENT_N, version: '6-draft', daysAgo: 2,
      members: [{ id: 'm1', name: 'Ama', age: 12, sex: '2' }],
      child: [v6('m1', { pe_respondent: '2', cl_work_12m: ['none'], pe_obs: '1', pe_obs_acts: ['HK'], pe_obs_role: 'T', pe_obs_danger_now: '1', pe_obs_date: ago(2) })],
    },
    {
      responseId: 'pe-demo-3', household: 'hh-demo-3', siteId: 'site-sud', agentId: AGENT_S, version: '6-draft', daysAgo: 12,
      members: [{ id: 'm1', name: 'Yao', age: 15, sex: '1' }],
      child: [v6('m1', { cl_work_12m: ['EB'] }, [row('EB', { pe_role: 'T', pe_ongoing: '1', pe_impact: ['EXAMEN'] }, { pe_day_roster: [row('d1', { pe_day_start: '08:00', pe_day_end: '12:00', pe_day_pause: 0 }), row('d2', { pe_day_start: '14:00' })] })])],
    },
    {
      responseId: 'pe-demo-4', household: 'hh-demo-4', siteId: 'site-sud', agentId: AGENT_S, version: '5', daysAgo: 20,
      members: [{ id: 'm1', name: 'Esi', age: 14, sex: '2' }, { id: 'm2', name: 'Kwame', age: 9, sex: '1' }],
      child: [row('m1', { cl_school_now: '1', cl_work_12m: ['HA'], cl_school_affected: '0' }), row('m2', { cl_school_now: '1', cl_work_12m: ['none'] }), row('m9', { cl_work_12m: ['HB'] })],
    },
  ];
}

type DemoCase = {
  id: string;
  cooperativeId: string;
  siteId: string;
  household: string;
  memberRowId: string;
  firstName: string;
  sex: string;
  age: number;
  status: CaseStatus;
  priority: Priority;
  qualificationReason: string | null;
  qualifiedBy: string | null;
  qualifiedAt: string | null;
  assigneeId: string | null;
  dueOn: string | null;
  createdAt: string;
  updatedAt: string;
  evaluations: Array<{ visit: Visit; evaluation: ChildEvaluation; server: ChildEvaluation | null; createdAt: string }>;
  followups: ProtectionCaseDetail['followups'];
  events: Array<CaseEvent & { actorId: string | null }>;
};

const refOf = (household: string, member: string) => {
  let h = 0;
  for (const c of `${household}:${member}`) h = (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0;
  return `E-${h.toString(16).toUpperCase().padStart(6, '0').slice(0, 6)}`;
};

export function createProtectionDemo(now: string, names: (id: string) => string | null) {
  const rules = loadProtectionRuleSet();
  const cases: DemoCase[] = [];
  const identities: Array<IdentityCheck & { cooperativeId: string }> = [];
  const signals = new Map<string, string[]>();
  let next = 1;

  for (const v of visits(now)) {
    const at = shiftDays(now, -v.daysAgo);
    const evaluation = evaluateVisit({
      templateKey: 'protection-enfant-travail',
      templateVersion: v.version,
      responseId: v.responseId,
      responseRevision: 1,
      visitDate: at,
      childTree: tree(v.child),
      householdTree: tree(v.members.map((m) => row(m.id, { age: m.age, sex: m.sex }, {}, m.name)), v.householdRosters),
      ruleSet: rules,
    });
    signals.set(v.household, evaluation.signauxMenage.map((s) => s.code));
    for (const i of evaluation.verificationsIdentite) {
      identities.push({
        id: `id-${next++}`, cooperativeId: 'coop-demo', siteId: v.siteId, siteName: null, responseId: v.responseId, responseRevision: 1,
        memberRowId: i.memberRowId ?? '-', motif: i.motif, detail: i.detail, status: 'A_VERIFIER', resolution: null, createdAt: at,
      });
    }
    for (const e of evaluation.enfants) {
      if (!(e.resultatTravail === 'INDICES_A_VERIFIER' || ['IMMEDIATE', 'ELEVEE', 'SOUTIEN_SCOLAIRE'].includes(e.prioriteProtection))) continue;
      const m = v.members.find((x) => x.id === e.memberRowId)!;
      const id = `case-${next++}`;
      cases.push({
        id, cooperativeId: 'coop-demo', siteId: v.siteId, household: v.household, memberRowId: e.memberRowId, firstName: m.name, sex: m.sex, age: m.age,
        status: 'A_QUALIFIER', priority: e.prioriteProtection, qualificationReason: null, qualifiedBy: null, qualifiedAt: null,
        assigneeId: null, dueOn: null, createdAt: at, updatedAt: at,
        evaluations: [{ visit: v, evaluation: e, server: e, createdAt: at }],
        followups: [],
        events: [
          { kind: 'ouvert', by: null, actorId: null, detail: {}, at },
          { kind: 'evaluation', by: null, actorId: null, detail: { responseRevision: 1, resultat: e.resultatTravail, priorite: e.prioriteProtection }, at },
        ],
      });
    }
  }

  // A few human steps already taken, so every part of the page shows something.
  const awa = cases.find((c) => c.firstName === 'Awa');
  if (awa) {
    const at = shiftDays(now, -4);
    Object.assign(awa, { status: 'EN_VERIFICATION', qualificationReason: 'Visite du ménage à prévoir avec le référent, sans confrontation.', qualifiedBy: DURA, qualifiedAt: at, assigneeId: DURA, dueOn: shiftDays(now, 5).slice(0, 10), updatedAt: at });
    awa.followups.push({ id: 'fu-1', kind: 'VISITE', plannedOn: shiftDays(now, 5).slice(0, 10), doneOn: null, note: 'Passer en fin de matinée, parler d’abord aux parents.', by: null, createdAt: at });
    awa.events.push({ kind: 'qualification', by: null, actorId: DURA, detail: { from: 'A_QUALIFIER', to: 'EN_VERIFICATION', reason: awa.qualificationReason }, at });
    awa.events.push({ kind: 'suivi', by: null, actorId: DURA, detail: { kind: 'VISITE' }, at });
  }
  const esi = cases.find((c) => c.firstName === 'Esi');
  if (esi) {
    // Fictional server replay that disagrees, to show the « écart » block.
    const e = esi.evaluations[0]!;
    e.server = { ...e.evaluation, completude: 'NON_EVALUABLE', inputHash: `${e.evaluation.inputHash}-srv` };
    esi.events.push({ kind: 'divergence', by: null, actorId: null, detail: {}, at: e.createdAt });
  }

  const view = (e: ChildEvaluation) => e as unknown as ChildEvaluationView;
  const latest = (c: DemoCase) => c.evaluations[c.evaluations.length - 1]!;
  const diverges = (x: DemoCase['evaluations'][number]) =>
    !!x.server && (x.server.resultatTravail !== x.evaluation.resultatTravail || x.server.prioriteProtection !== x.evaluation.prioriteProtection || x.server.completude !== x.evaluation.completude || x.server.inputHash !== x.evaluation.inputHash);
  const find = (coop: string, id: string) => {
    const c = cases.find((x) => x.id === id && x.cooperativeId === coop);
    if (!c) throw new Error('Dossier inconnu.');
    return c;
  };

  const rowOf = (c: DemoCase, siteName: (id: string) => string | null): ProtectionCaseRow => {
    const l = latest(c);
    const eff = l.server ?? l.evaluation;
    return {
      id: c.id, childRef: refOf(c.household, c.memberRowId), siteId: c.siteId, siteName: siteName(c.siteId), status: c.status, priority: c.priority,
      resultat: eff.resultatTravail, completude: eff.completude, divergence: diverges(l), ageAtVisit: c.age, evaluations: c.evaluations.length,
      assigneeId: c.assigneeId, assigneeName: c.assigneeId ? names(c.assigneeId) : null, dueOn: c.dueOn, createdAt: c.createdAt, updatedAt: c.updatedAt, lastEvaluatedAt: l.createdAt,
    };
  };

  const detail = (c: DemoCase, siteName: (id: string) => string | null): ProtectionCaseDetail => ({
    id: c.id, childRef: refOf(c.household, c.memberRowId), memberRowId: c.memberRowId, householdResponseId: c.household,
    firstName: c.firstName, sex: c.sex, ageAtHouseholdVisit: c.age, siteId: c.siteId, siteName: siteName(c.siteId), status: c.status, priority: c.priority,
    qualificationReason: c.qualificationReason, qualifiedBy: c.qualifiedBy ? names(c.qualifiedBy) : null, qualifiedAt: c.qualifiedAt,
    assigneeId: c.assigneeId, assigneeName: c.assigneeId ? names(c.assigneeId) : null, dueOn: c.dueOn, createdAt: c.createdAt,
    evaluations: [...c.evaluations].reverse().map((x, i) => {
      const diff: Record<string, [string, string]> = {};
      if (x.server && x.server.completude !== x.evaluation.completude) diff.completude = [x.evaluation.completude, x.server.completude];
      if (x.server && x.server.inputHash !== x.evaluation.inputHash) diff.empreinte = [x.evaluation.inputHash, x.server.inputHash];
      return {
        id: `${c.id}-ev-${i}`, responseId: x.visit.responseId, responseRevision: 1, templateKey: 'protection-enfant-travail', templateVersion: x.visit.version,
        visitDate: x.createdAt, agentName: names(x.visit.agentId), ruleSetVersion: x.evaluation.ruleSetVersion, engineVersion: x.evaluation.engineVersion,
        resultat: x.evaluation.resultatTravail, priorite: x.evaluation.prioriteProtection, completude: x.evaluation.completude,
        mobile: view(x.evaluation), server: x.server ? view(x.server) : null, divergence: x.server ? diverges(x) : null,
        divergenceDetail: Object.keys(diff).length ? diff : null, createdAt: x.createdAt,
      };
    }),
    householdSignals: signals.get(c.household) ?? [],
    followups: [...c.followups].reverse(),
    events: [...c.events].reverse().map(({ actorId, ...e }) => ({ ...e, by: actorId ? names(actorId) : null })),
  });

  return {
    queue(coop: string, f: ProtectionFilters, siteName: (id: string) => string | null): ProtectionCaseRow[] {
      return filterCases(cases.filter((c) => c.cooperativeId === coop).map((c) => rowOf(c, siteName)), f);
    },
    counters(coop: string, siteId: string | null): ProtectionCounters {
      const mine = cases.filter((c) => c.cooperativeId === coop && (!siteId || c.siteId === siteId));
      const eff = (c: DemoCase) => latest(c).server ?? latest(c).evaluation;
      return {
        childrenWithIndices: mine.filter((c) => eff(c).resultatTravail === 'INDICES_A_VERIFIER').length,
        immediate: mine.filter((c) => c.priority === 'IMMEDIATE' && c.status !== 'CLOS').length,
        toQualify: mine.filter((c) => c.status === 'A_QUALIFIER').length,
        confirmedByPerson: mine.filter((c) => (c.status === 'CONFIRME' || c.status === 'EN_SUIVI') && c.qualifiedBy).length,
        schoolSupport: mine.filter((c) => c.priority === 'SOUTIEN_SCOLAIRE' && c.status !== 'CLOS').length,
        incompleteEvaluations: mine.filter((c) => ['PARTIEL', 'NON_EVALUABLE'].includes(eff(c).completude)).length,
        householdSignals: [...signals.entries()].filter(([, s]) => s.length > 0).length,
        identityChecks: identities.filter((i) => i.cooperativeId === coop && i.status === 'A_VERIFIER' && (!siteId || i.siteId === siteId)).length,
        divergences: mine.filter((c) => c.evaluations.some(diverges)).length,
      };
    },
    detail(coop: string, id: string, siteName: (id: string) => string | null): ProtectionCaseDetail {
      return detail(find(coop, id), siteName);
    },
    qualify(coop: string, id: string, status: CaseStatus, reason: string, actor: string, siteName: (id: string) => string | null) {
      const problem = reasonError(reason);
      if (problem) throw new Error(problem);
      const c = find(coop, id);
      const at = new Date().toISOString();
      c.events.push({ kind: 'qualification', by: null, actorId: actor, detail: { from: c.status, to: status, reason: reason.trim() }, at });
      Object.assign(c, { status, qualificationReason: reason.trim(), qualifiedBy: actor, qualifiedAt: at, updatedAt: at });
      return detail(c, siteName);
    },
    assign(coop: string, id: string, assigneeId: string | null, dueOn: string | null, actor: string, siteName: (id: string) => string | null) {
      const c = find(coop, id);
      const at = new Date().toISOString();
      Object.assign(c, { assigneeId, dueOn, updatedAt: at });
      c.events.push({ kind: 'assignation', by: null, actorId: actor, detail: { assignee: assigneeId, dueOn }, at });
      return detail(c, siteName);
    },
    addFollowup(coop: string, id: string, input: { kind: FollowupKind; plannedOn: string | null; doneOn: string | null; note: string }, actor: string, siteName: (id: string) => string | null) {
      if (!input.plannedOn && !input.doneOn) throw new Error('Indiquez une date prévue ou réalisée.');
      const c = find(coop, id);
      const at = new Date().toISOString();
      c.followups.push({ id: `fu-${next++}`, kind: input.kind, plannedOn: input.plannedOn, doneOn: input.doneOn, note: input.note.trim() || null, by: names(actor), createdAt: at });
      c.events.push({ kind: 'suivi', by: null, actorId: actor, detail: { kind: input.kind }, at });
      c.updatedAt = at;
      return detail(c, siteName);
    },
    identities(coop: string, siteName: (id: string) => string | null): IdentityCheck[] {
      return identities
        .filter((i) => i.cooperativeId === coop)
        .map(({ cooperativeId, ...i }) => {
          void cooperativeId;
          return { ...i, siteName: i.siteId ? siteName(i.siteId) : null };
        })
        .sort((a, b) => a.status.localeCompare(b.status) || b.createdAt.localeCompare(a.createdAt));
    },
    resolveIdentity(coop: string, id: string, note: string) {
      if (note.trim().length < 10) throw new Error('Expliquez la résolution (au moins 10 caractères).');
      const i = identities.find((x) => x.id === id && x.cooperativeId === coop && x.status === 'A_VERIFIER');
      if (!i) throw new Error('Vérification inconnue ou déjà résolue.');
      Object.assign(i, { status: 'RESOLU', resolution: note.trim() });
    },
    staff(people: StaffMember[]): StaffMember[] {
      return people.filter((p) => ['ADMIN', 'RESPONSABLE_DURABILITE', 'REFERENT_PROTECTION'].includes(p.role)).sort((a, b) => a.fullName.localeCompare(b.fullName));
    },
  };
}
