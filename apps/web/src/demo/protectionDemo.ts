// Each function from the file that defines it (the engine is a CommonJS package).
import { evaluateVisit } from '../../../../packages/clmrs-engine/src/individual/evaluateChildProtection';
import { shiftDays } from '../../../../packages/clmrs-engine/src/individual/ageAtFacts';
import { loadProtectionRuleSet } from '../../../../packages/clmrs-engine/src/individual';
import type { ChildEvaluation } from '../../../../packages/clmrs-engine/src/individual/types';
import type { RowLike, TreeLike } from '../../../../packages/clmrs-engine/src/individual/tree';
import {
  addMonths,
  isOpenConfirmed,
  NEXT_MEASURE_STATUS,
  NEXT_STATUS,
  reasonError,
  type BoardQuery,
  type BoardRow,
  type BoardView,
  type BoardZone,
  type CaseAction,
  type CaseMeasure,
  type ChildEvaluationView,
  type Followup,
  type IdentityCheck,
  type ProtectionBoard,
  type ProtectionCaseDetail,
  type ProtectionService,
  type ServiceInput,
  type ShareTable,
  type StaffMember,
  type Stock,
  type ZoneOption,
} from '../domain/protection';
import { doualaDay } from '../lib/format';
import { PLANTERS, SECTORS } from './fixtures';

/**
 * Demonstration of the child-protection area: FICTIONAL visits, evaluated by the real engine
 * (packages/clmrs-engine/src/individual), then cases opened with the same rule as the server
 * (migration 024, protection_attach_case). A light copy of the rules of migration 029, only to look at
 * the screens: the real rules and their tests are on the server (apps/web/rls). Names are invented.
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
  /** Head of the household and sector; null when it was never filled in. */
  planterId: string;
  secteurId: string | null;
  agentId: string;
  version: string;
  daysAgo: number;
  /** Sex coded as the household survey does: 01 boy, 02 girl. */
  members: Array<{ id: string; name: string; age: number; sex: '01' | '02' }>;
  child: RowLike[];
  householdRosters?: Record<string, RowLike[]>;
};

const AGENT_N = '00000000-0000-4000-8000-000000000003';
const AGENT_S = '00000000-0000-4000-8000-000000000005';
const DURA = '00000000-0000-4000-8000-000000000002';

function visits(now: string): Visit[] {
  const ago = (d: number) => shiftDays(now, -d).slice(0, 10);
  const nord = { siteId: 'site-nord', agentId: AGENT_N, version: '6-draft' };
  const sud = { siteId: 'site-sud', agentId: AGENT_S, version: '6-draft' };
  const sprayed = (daysAgo: number) => [row('HK', { pe_role: 'T', pe_last_date: ago(daysAgo + 20), pe_ongoing: '0', pe_chem_use: ['MEL'], pe_impact: ['none'] })];
  return [
    // Yaw's household: work confirmed long ago, then two visits in a row without any sign.
    { ...nord, responseId: 'pe-demo-5', household: 'hh-demo-5', planterId: 'pl-n-4', secteurId: 'sec-n-2', daysAgo: 260, members: [{ id: 'm1', name: 'Yaw', age: 12, sex: '01' }], child: [v6('m1', { cl_work_12m: ['HK'] }, sprayed(260))] },
    { ...nord, responseId: 'pe-demo-6', household: 'hh-demo-5', planterId: 'pl-n-4', secteurId: 'sec-n-2', daysAgo: 140, members: [{ id: 'm1', name: 'Yaw', age: 12, sex: '01' }], child: [v6('m1', { cl_work_12m: ['none'] })] },
    { ...nord, responseId: 'pe-demo-7', household: 'hh-demo-5', planterId: 'pl-n-4', secteurId: 'sec-n-2', daysAgo: 30, members: [{ id: 'm1', name: 'Yaw', age: 12, sex: '01' }], child: [v6('m1', { cl_work_12m: ['none'] })] },
    {
      ...nord, responseId: 'pe-demo-8', household: 'hh-demo-8', planterId: 'pl-n-5', secteurId: 'sec-n-1', daysAgo: 25,
      members: [{ id: 'm1', name: 'Akua', age: 15, sex: '02' }, { id: 'm2', name: 'Kofi', age: 8, sex: '01' }],
      householdRosters: { shock_roster: [row('s1', { coping: ['008'] })] },
      child: [
        v6('m1', { cl_school_now: '0', cl_noschool_why: ['1'], cl_work_12m: ['HO'] }, [row('HO', { pe_role: 'T', pe_last_date: ago(40), pe_ongoing: '1', pe_impact: ['none'] })]),
        v6('m2', { cl_school_now: '1', cl_work_12m: ['none'] }),
      ],
    },
    {
      ...nord, responseId: 'pe-demo-1', household: 'hh-demo-1', planterId: 'pl-n-1', secteurId: 'sec-n-1', daysAgo: 6,
      members: [{ id: 'm1', name: 'Awa', age: 13, sex: '02' }, { id: 'm2', name: 'Koffi', age: 10, sex: '01' }],
      householdRosters: { shock_roster: [row('s1', { coping: ['008'] })] },
      child: [
        v6('m1', { cl_work_12m: ['HK'] }, [row('HK', { pe_role: 'T', pe_last_date: ago(61), pe_ongoing: '0', pe_chem_use: ['MEL'], pe_impact: ['none'] })]),
        v6('m2', { cl_work_12m: ['none'], cl_missed: '1', cl_missed_why: ['1'] }),
      ],
    },
    {
      ...nord, responseId: 'pe-demo-2', household: 'hh-demo-2', planterId: 'pl-n-2', secteurId: 'sec-n-1', daysAgo: 2,
      members: [{ id: 'm1', name: 'Ama', age: 12, sex: '02' }],
      child: [v6('m1', { pe_respondent: '2', cl_work_12m: ['none'], pe_obs: '1', pe_obs_acts: ['HK'], pe_obs_role: 'T', pe_obs_danger_now: '1', pe_obs_date: ago(2) })],
    },
    {
      ...sud, responseId: 'pe-demo-3', household: 'hh-demo-3', planterId: 'pl-s-1', secteurId: null, daysAgo: 12,
      members: [{ id: 'm1', name: 'Yao', age: 15, sex: '01' }],
      child: [v6('m1', { cl_work_12m: ['EB'] }, [row('EB', { pe_role: 'T', pe_ongoing: '1', pe_impact: ['EXAMEN'] }, { pe_day_roster: [row('d1', { pe_day_start: '08:00', pe_day_end: '12:00', pe_day_pause: 0 }), row('d2', { pe_day_start: '14:00' })] })])],
    },
    {
      ...sud, responseId: 'pe-demo-4', household: 'hh-demo-4', planterId: 'pl-s-2', secteurId: 'sec-s-1', version: '5', daysAgo: 20,
      members: [{ id: 'm1', name: 'Esi', age: 14, sex: '02' }, { id: 'm2', name: 'Kwame', age: 9, sex: '01' }],
      child: [
        row('m1', { cl_school_now: '1', cl_work_12m: ['HA'], cl_school_affected: '0' }),
        row('m2', { cl_school_now: '1', cl_work_12m: ['none'] }),
        // Not in the household list: identity to check.
        row('m9', { cl_work_12m: ['HB'], cl_school_now: '1', cl_class: '6', cl_parents: '4' }, {}, 'Mawuli'),
      ],
    },
  ];
}

/** The case as the page reads it, without what is computed on each read. */
type DemoCase = Omit<ProtectionCaseDetail, 'today' | 'category' | 'urgent' | 'late' | 'nextDue' | 'review' | 'may' | 'blockers' | 'assigneeName'> & { visit: Visit };

/** What the child survey and the household list say about a child whose identity is to check. */
function identityOf(v: Visit, memberRowId: string | null): Pick<IdentityCheck, 'childName' | 'sex' | 'age' | 'livesWith' | 'enrolled' | 'classCode'> {
  const child = v.child.find((r) => r.rowId === memberRowId);
  const member = v.members.find((m) => m.id === memberRowId);
  const answer = (k: string) => (child?.answers[k]?.value as string | undefined) ?? null;
  const enrolled = answer('cl_school_now');
  return {
    childName: typeof child?.sourceValue === 'string' ? child.sourceValue : (member?.name ?? null),
    sex: member?.sex ?? null,
    age: member?.age ?? null,
    livesWith: answer('cl_parents'),
    enrolled: enrolled == null ? null : enrolled === '1',
    classCode: enrolled === '1' ? answer('cl_class') : null,
  };
}

const refOf = (household: string, member: string) => {
  let h = 0;
  for (const c of `${household}:${member}`) h = (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0;
  return `E-${h.toString(16).toUpperCase().padStart(6, '0').slice(0, 6)}`;
};

export function createProtectionDemo(now: string, names: (id: string) => string | null, siteName: (id: string) => string | null) {
  const today = doualaDay(now);
  const rules = loadProtectionRuleSet();
  const cases: DemoCase[] = [];
  const identities: IdentityCheck[] = [];
  const services: ProtectionService[] = [
    { id: 'sv-1', kind: 'SANTE', name: 'Centre de santé (fictif)', area: 'Secteur Nord 1', contact: null, checkedOn: today, checkedBy: 'Démo', active: true },
  ];
  /** Latest evaluation of every child, with or without a case (denominator of the figures). */
  const children = new Map<string, { visit: Visit; evaluation: ChildEvaluation }>();
  const planter = (id: string) => PLANTERS.find((p) => p.id === id);
  const planterName = (id: string) => (planter(id) ? `${planter(id)!.nom} ${planter(id)!.prenoms}` : null);
  const sector = (v: Visit) => SECTORS.find((x) => x.id === v.secteurId)?.name ?? null;
  const zones: ZoneOption[] = [
    ...SECTORS.map((x): ZoneOption => ({ key: `secteur:${x.id}`, kind: 'SECTEUR', name: x.name, siteName: siteName(x.siteId), region: null, department: null, district: null })),
    ...['site-nord', 'site-sud'].map((x): ZoneOption => ({ key: `site:${x}`, kind: 'SITE', name: siteName(x) ?? x, siteName: null, region: null, department: null, district: null })),
  ];
  let next = 1;
  let at = now;
  const view = (e: ChildEvaluation) => e as unknown as ChildEvaluationView;

  for (const v of visits(now)) {
    const on = shiftDays(now, -v.daysAgo);
    const result = evaluateVisit({
      templateKey: 'protection-enfant-travail', templateVersion: v.version, responseId: v.responseId, responseRevision: 1, visitDate: on, childTree: tree(v.child),
      householdTree: tree(v.members.map((m) => row(m.id, { age: m.age, sex: m.sex }, {}, m.name)), v.householdRosters), ruleSet: rules,
    });
    for (const i of result.verificationsIdentite) {
      identities.push({
        id: `id-${next++}`, siteId: v.siteId, siteName: siteName(v.siteId), responseId: v.responseId, responseRevision: 1,
        memberRowId: i.memberRowId ?? '-', motif: i.motif, detail: i.detail, status: 'A_VERIFIER', resolution: null, resolvedBy: null, resolvedAt: null, createdAt: on,
        ...identityOf(v, i.memberRowId), secteurName: sector(v), visitDate: on.slice(0, 10), agentName: names(v.agentId),
        planterCode: planter(v.planterId)?.code ?? null, planterName: planterName(v.planterId), evaluatedSince: false,
      });
    }
    for (const e of result.enfants) {
      children.set(`${v.household}:${e.memberRowId}`, { visit: v, evaluation: e });
      let c = cases.find((x) => x.householdResponseId === v.household && x.memberRowId === e.memberRowId);
      const event = { kind: 'evaluation', by: null, detail: { responseRevision: 1, resultat: e.resultatTravail, priorite: e.prioriteProtection }, at: on };
      if (!c) {
        if (!(e.resultatTravail === 'INDICES_A_VERIFIER' || ['IMMEDIATE', 'ELEVEE', 'SOUTIEN_SCOLAIRE'].includes(e.prioriteProtection))) continue;
        const m = v.members.find((x) => x.id === e.memberRowId)!;
        c = {
          visit: v, id: `case-${next++}`, version: 1, childRef: refOf(v.household, e.memberRowId), memberRowId: e.memberRowId, householdResponseId: v.household, firstName: m.name, sex: m.sex,
          ageAtHouseholdVisit: m.age, siteId: v.siteId, siteName: siteName(v.siteId), secteurName: sector(v), planterCode: planter(v.planterId)?.code ?? null, planterName: planterName(v.planterId),
          status: 'A_QUALIFIER', priority: e.prioriteProtection, restricted: false, qualificationReason: null, qualifiedBy: null, qualifiedAt: null, confirmedAt: null, confirmedBy: null, resolvedAt: null,
          resolvedBy: null, identifiedOn: on.slice(0, 10), complaintOn: null, auditLastDay: null, cycle: 1, cycleStartedOn: null, followupState: 'NORMAL', followupStateNote: null, planViews: null,
          assigneeId: null, dueOn: null, createdAt: on, answers: { responseId: null, visitDate: null, values: {} }, zones: [], facts: [], measures: [], followups: [], links: [], evaluations: [],
          householdSignals: result.signauxMenage.map((s) => s.code), events: [{ kind: 'ouvert', by: null, detail: {}, at: on }],
        };
        cases.push(c);
      }
      const child = v.child.find((r) => r.rowId === e.memberRowId)!;
      c.answers = {
        responseId: v.responseId, visitDate: on.slice(0, 10),
        values: Object.fromEntries(['cl_school_now', 'cl_noschool_why', 'cl_missed_why'].filter((k) => child.answers[k]).map((k) => [k, child.answers[k]!.value])),
      };
      c.evaluations.unshift({
        id: `ev-${next++}`, responseId: v.responseId, responseRevision: 1, templateKey: 'protection-enfant-travail', templateVersion: v.version, visitDate: on, agentName: names(v.agentId),
        ruleSetVersion: e.ruleSetVersion, engineVersion: e.engineVersion, resultat: e.resultatTravail, priorite: e.prioriteProtection, completude: e.completude, mobile: view(e), server: view(e),
        divergence: false, divergenceDetail: null, createdAt: on,
      });
      c.events.unshift(event);
    }
  }

  // What is computed on each read ---------------------------------------------------------------------------
  const statusAt = (c: DemoCase, ref: string) => {
    const last = c.events.find((e) => e.kind === 'qualification' && doualaDay(e.at) <= ref);
    return { status: (last?.detail.to as DemoCase['status'] | undefined) ?? 'A_QUALIFIER', at: last?.at ?? c.createdAt };
  };
  const zoneAt = (c: DemoCase, ref: string) => c.zones.find((z) => doualaDay(z.at) <= ref) ?? null;
  const visitsOf = (c: DemoCase) => c.followups.filter((f) => f.cycle === c.cycle && f.doneOn && f.finding).sort((a, b) => b.doneOn!.localeCompare(a.doneOn!));
  function state(c: DemoCase, ref: string) {
    const { status } = statusAt(c, ref);
    const plan = c.measures.filter((m) => m.cycle === c.cycle && m.status !== 'ECARTEE');
    const lastVisit = visitsOf(c).find((f) => f.kind === 'VISITE')?.doneOn ?? c.cycleStartedOn ?? c.identifiedOn!;
    const planned = c.followups.filter((f) => f.cycle === c.cycle && f.plannedOn && !f.doneOn && (f.kind === 'VISITE' || f.kind === 'SECURITE')).map((f) => f.plannedOn!).sort()[0];
    const limit = addMonths(lastVisit, 6);
    const danger = visitsOf(c)[0]?.dangerNow || c.facts.find((f) => f.key === 'danger_en_cours')?.value === 'OUI';
    const open = isOpenConfirmed(status);
    const work = c.evaluations.some((e) => e.resultat === 'INDICES_A_VERIFIER') || open || status === 'RESOLU';
    return {
      status,
      category: work ? ('TRAVAIL' as const) : c.priority === 'IMMEDIATE' || c.priority === 'ELEVEE' ? ('PROTECTION' as const) : ('SOCIAL' as const),
      urgent: !['RESOLU', 'NON_CONFIRME', 'CLOS'].includes(status) && (danger || (c.priority === 'IMMEDIATE' && !plan.some((m) => m.code === 'P01' && m.status === 'VERIFIEE'))),
      late: open && ((planned ?? '9999') < ref || limit < ref),
      nextDue: open ? ([planned, c.dueOn, limit, ...plan.filter((m) => ['PLANIFIEE', 'EN_COURS', 'BLOQUEE'].includes(m.status)).map((m) => m.dueOn)].filter(Boolean).sort()[0] ?? null) : c.dueOn,
      plan,
    };
  }
  function blockers(c: DemoCase): string[] {
    const [last, prev] = visitsOf(c).filter((f) => f.kind === 'VISITE');
    const good = (f?: Followup) => f?.finding === 'ABSENCE' && f.inPerson && f.childInterviewed;
    const out: string[] = [];
    if (!good(last) || !good(prev)) out.push('Il faut deux visites de suivi de suite, en personne avec l’enfant, sans travail constaté.');
    else if (last!.doneOn! < addMonths(prev!.doneOn!, 3) || last!.doneOn! > addMonths(prev!.doneOn!, 6)) out.push('Les deux dernières visites doivent avoir de 3 à 6 mois d’écart.');
    if (last?.dangerNow) out.push('Un danger actuel est encore signalé.');
    if (last?.needsOpen) out.push('La dernière visite signale un besoin non traité.');
    if (last?.contradiction) out.push('La dernière visite signale une contradiction importante.');
    if (c.measures.some((m) => m.cycle === c.cycle && m.essential && !['VERIFIEE', 'ECARTEE'].includes(m.status))) out.push('Une action essentielle du plan n’est pas encore vérifiée.');
    return out;
  }
  const detail = (c: DemoCase): ProtectionCaseDetail => {
    const { visit, ...rest } = c;
    void visit;
    const { category, urgent, late, nextDue } = state(c, today);
    return structuredClone({
      ...rest, today, category, urgent, late, nextDue, review: false, may: { qualify: true, support: true, close: true },
      assigneeName: c.assigneeId ? names(c.assigneeId) : null, blockers: c.status === 'EN_SUIVI' ? blockers(c) : [],
    });
  };

  // Changes -------------------------------------------------------------------------------------------------
  const text = (v: string | undefined) => v?.trim() || null;
  function apply(c: DemoCase, a: CaseAction, actor: string) {
    const by = names(actor);
    const log = (kind: string, d: Record<string, unknown>) => c.events.unshift({ kind, by, detail: d, at });
    switch (a.type) {
      case 'decide': {
        const wrong = !NEXT_STATUS[c.status].includes(a.status) ? 'Cette décision n’est pas possible depuis le statut actuel du dossier.' : reasonError(a.reason);
        if (wrong) throw new Error(wrong);
        const plan = c.measures.filter((m) => m.cycle === c.cycle && m.status !== 'ECARTEE');
        if (a.status === 'EN_REMEDIATION' && c.status === 'CONFIRME') {
          if (!plan.length) throw new Error('Ajoutez au moins une mesure au plan avant de le valider.');
          if (plan.some((m) => !(m.ownerId || m.ownerName) || !m.dueOn)) throw new Error('Chaque mesure du plan doit avoir un responsable et une échéance.');
          if (!text(a.data?.childView)) throw new Error('Notez l’avis de l’enfant, ou pourquoi il n’a pas pu être recueilli sans risque.');
          c.planViews = { child: text(a.data?.childView), adult: text(a.data?.adultView), on: doualaDay(at) };
        }
        if (a.status === 'EN_SUIVI' && plan.some((m) => m.essential && m.status !== 'VERIFIEE')) throw new Error('Vérifiez d’abord les actions essentielles du plan.');
        if (a.status === 'RESOLU' && blockers(c).length) throw new Error(blockers(c).join(' '));
        log('qualification', { from: c.status, to: a.status, reason: a.reason.trim() });
        if (c.status === 'RESOLU') Object.assign(c, { cycle: c.cycle + 1, cycleStartedOn: doualaDay(at) });
        if (a.status === 'CONFIRME') Object.assign(c, { confirmedAt: c.confirmedAt ?? at, confirmedBy: c.confirmedBy ?? by, assigneeId: c.assigneeId ?? actor, identifiedOn: a.data?.identifiedOn || c.identifiedOn });
        if (a.status === 'EN_VERIFICATION' || a.status === 'NON_CONFIRME') Object.assign(c, { confirmedAt: null, confirmedBy: null });
        Object.assign(c, { status: a.status, qualificationReason: a.reason.trim(), qualifiedBy: by, qualifiedAt: at, resolvedAt: a.status === 'RESOLU' ? at : null, resolvedBy: a.status === 'RESOLU' ? by : null });
        break;
      }
      case 'assign':
        Object.assign(c, { assigneeId: a.assigneeId, dueOn: a.dueOn });
        log('assignation', {});
        break;
      case 'zone': {
        const z = zones.find((x) => x.key === a.zoneKey);
        c.zones.unshift({ zoneKey: a.zoneKey, name: z?.name ?? null, siteName: z?.siteName ?? null, otherPlaces: text(a.other), by, at });
        log('zone', { zone: z?.name ?? null });
        break;
      }
      case 'fact':
        c.facts.unshift({ id: next++, key: a.data.key, value: a.data.value, factOn: a.data.factOn, origin: a.data.origin, note: text(a.data.note), by, at });
        if (['contrainte', 'exploitation_grave'].includes(a.data.key) && a.data.value === 'OUI') c.restricted = true;
        log('fait', { key: a.data.key, value: a.data.value });
        break;
      case 'details':
        Object.assign(c, Object.fromEntries(Object.entries(a.data).map(([k, v]) => [k, v === '' ? null : v])));
        log('dossier', {});
        break;
      case 'measure': {
        const known = a.id === 'dernier' ? c.measures.at(-1) : c.measures.find((m) => m.id === a.id);
        const m: CaseMeasure = known ?? {
          id: `ms-${next++}`, code: a.data.code ?? 'AUTRE', title: a.data.title ?? '', reasons: a.data.reasons ?? [], policyVersion: a.data.policyVersion ?? '?', essential: !!a.data.essential, cycle: c.cycle,
          status: 'PLANIFIEE', ownerId: null, ownerName: null, beneficiary: null, objective: null, provider: null, dueOn: null, nextCheckOn: null, effectiveOn: null, costEstimated: null, costActual: null,
          result: null, blockReason: null, setAsideReason: null, replacement: null, by, createdAt: at, updatedAt: at,
        };
        const from = known?.status;
        if (from && a.data.status && !NEXT_MEASURE_STATUS[from].includes(a.data.status)) throw new Error('Ce changement d’état n’est pas possible pour cette mesure.');
        const { code, title, reasons, policyVersion, essential, costEstimated, costActual, ownerId, ...plain } = a.data;
        void [code, title, reasons, policyVersion, essential];
        Object.assign(m, Object.fromEntries(Object.entries(plain).map(([k, v]) => [k, v === '' ? null : v])), { updatedAt: at });
        if (costEstimated !== undefined) m.costEstimated = costEstimated ? Number(costEstimated) : null;
        if (costActual !== undefined) m.costActual = costActual ? Number(costActual) : null;
        if (ownerId !== undefined) m.ownerId = ownerId || null;
        if (m.ownerId) m.ownerName = names(m.ownerId);
        if (!known) c.measures.push(m);
        log('mesure', { code: m.code, title: m.title, from, to: m.status, reason: m.status === 'ECARTEE' ? m.setAsideReason : null });
        break;
      }
      case 'visit': {
        const planned = c.followups.find((f) => f.id === a.id);
        if (!a.data.plannedOn && !a.data.doneOn && !planned?.plannedOn) throw new Error('Indiquez une date prévue ou réalisée.');
        const f: Followup = {
          id: planned?.id ?? `fu-${next++}`, kind: planned?.kind ?? a.data.kind ?? 'VISITE', cycle: c.cycle, plannedOn: a.data.plannedOn || planned?.plannedOn || null, doneOn: a.data.doneOn || null,
          inPerson: a.data.inPerson ?? null, childInterviewed: a.data.childInterviewed ?? null, finding: a.data.finding ?? null, workElsewhere: a.data.workElsewhere ?? null, dangerNow: a.data.dangerNow ?? null,
          needsOpen: a.data.needsOpen ?? null, contradiction: a.data.contradiction ?? null, schooling: text(a.data.schooling), support: text(a.data.support), nextSteps: text(a.data.nextSteps),
          note: text(a.data.note) ?? planned?.note ?? null, by, createdAt: at,
        };
        c.followups = [f, ...c.followups.filter((x) => x.id !== f.id)].sort((x, y) => (y.doneOn ?? y.plannedOn!).localeCompare(x.doneOn ?? x.plannedOn!));
        log('suivi', { kind: f.kind, doneOn: f.doneOn, finding: f.finding });
        break;
      }
      case 'link':
        Object.assign(c.links.find((l) => l.id === a.id) ?? {}, { status: a.status, note: a.note });
        log('lien', { to: a.status, reason: a.note });
    }
    c.version += 1;
  }

  // Human steps already taken, so every part of the pages shows something --------------------------------------
  const script = (name: string, steps: Array<[daysAgo: number, action: CaseAction]>) => {
    const c = cases.find((x) => x.firstName === name);
    for (const [daysAgo, action] of steps) {
      at = shiftDays(now, -daysAgo);
      if (c) apply(c, action, DURA);
    }
  };
  const ago = (d: number) => shiftDays(now, -d).slice(0, 10);
  const good: CaseAction & { type: 'visit' } = {
    type: 'visit', id: null,
    data: { kind: 'VISITE', inPerson: true, childInterviewed: true, finding: 'ABSENCE', workElsewhere: false, dangerNow: false, needsOpen: false, contradiction: false, schooling: 'Présent en classe' },
  };
  const p01 = { code: 'P01', title: 'Faire cesser l’exposition en sécurité et convenir d’un lieu sûr avec le référent', essential: true, policyVersion: 'démo', ownerId: DURA };
  script('Awa', [
    [4, { type: 'decide', status: 'EN_VERIFICATION', reason: 'Visite du ménage à prévoir avec le référent, sans confrontation.' }],
    [4, { type: 'assign', assigneeId: DURA, dueOn: ago(-5) }],
  ]);
  script('Yaw', [
    [250, { type: 'decide', status: 'CONFIRME', reason: 'Traitement au pulvérisateur confirmé par les parents.' }],
    [250, { type: 'zone', zoneKey: 'secteur:sec-n-2', other: '' }],
    [249, { type: 'measure', id: null, data: { ...p01, status: 'PLANIFIEE', dueOn: ago(240) } }],
    [248, { type: 'decide', status: 'EN_REMEDIATION', reason: 'Plan discuté avec la mère et accepté.', data: { childView: 'Yaw veut rester à l’école.' } }],
    [238, { type: 'measure', id: 'dernier', data: { status: 'REALISEE', effectiveOn: ago(238) } }],
    [235, { type: 'measure', id: 'dernier', data: { status: 'VERIFIEE', effectiveOn: ago(238), result: 'Un voisin adulte fait maintenant les traitements.' } }],
    [234, { type: 'decide', status: 'EN_SUIVI', reason: 'Correction immédiate vérifiée sur place.' }],
    [140, { ...good, data: { ...good.data, doneOn: ago(140) } }],
    [30, { ...good, data: { ...good.data, doneOn: ago(30) } }],
    [20, { type: 'decide', status: 'RESOLU', reason: 'Deux visites de suite sans travail, à plus de trois mois d’écart.' }],
  ]);
  script('Akua', [
    [18, { type: 'decide', status: 'CONFIRME', reason: 'La mère confirme le port de charges lourdes pendant la récolte.' }],
    [17, { type: 'zone', zoneKey: 'secteur:sec-n-1', other: '' }],
    [16, { type: 'fact', data: { key: 'manque_main_oeuvre', value: 'OUI', factOn: ago(18), origin: 'ADULTE', note: '' } }],
    [16, { type: 'visit', id: null, data: { kind: 'VISITE', plannedOn: ago(3) } }],
  ]);
  at = now;

  const find = (coop: string, id: string) => {
    const c = coop === 'coop-demo' ? cases.find((x) => x.id === id) : undefined;
    if (!c) throw new Error('Dossier inconnu.');
    return c;
  };
  type Row = BoardRow & { zoneKey: string | null; siteId: string | null };
  const inView = (r: Row, v: BoardView): boolean => {
    const closed = r.status === 'NON_CONFIRME' || r.status === 'CLOS';
    switch (v) {
      case 'A_CONFIRMER':
        return r.category === 'TRAVAIL' && (r.status === 'A_QUALIFIER' || r.status === 'EN_VERIFICATION');
      case 'OUVERTS':
        return isOpenConfirmed(r.status);
      case 'RESOLUS':
        return r.status === 'RESOLU';
      case 'TOUS_CONFIRMES':
        return isOpenConfirmed(r.status) || r.status === 'RESOLU';
      case 'URGENCES':
        return r.urgent;
      case 'SANS_PLAN':
        return isOpenConfirmed(r.status) && r.measuresTotal === 0;
      case 'RETARD':
        return r.late;
      case 'PROTECTION':
      case 'SOCIAL':
        return r.category === v && !closed;
      case 'A_REVOIR':
        return r.review;
      case 'REPRISE':
        return r.followupState !== 'NORMAL' && isOpenConfirmed(r.status);
      case 'NON_CONFIRMES':
        return closed;
    }
  };
  function rows(coop: string, q: BoardQuery, ref: string): Row[] {
    const f = q.filters;
    return (coop === 'coop-demo' ? cases : [])
      .filter((c) => doualaDay(c.createdAt) <= ref)
      .map((c): Row => {
        const s = state(c, ref);
        const z = zoneAt(c, ref);
        const first = [...c.events].reverse().find((e) => e.kind === 'qualification' && e.detail.to === 'CONFIRME' && doualaDay(e.at) <= ref);
        return {
          id: c.id, childRef: c.childRef, canOpen: true, restricted: c.restricted, status: s.status, priority: c.priority, urgent: !!s.urgent, category: s.category, zoneKey: z?.zoneKey ?? null, siteId: c.siteId,
          zoneName: z?.name ?? null, zoneSite: z?.siteName ?? null, siteName: c.siteName, confirmedAt: first?.at ?? null, statusAt: statusAt(c, ref).at,
          rules: [...new Set(c.evaluations.flatMap((e) => e.mobile.motifs.map((m) => m.regle)))].filter((x) => x !== 'PE08' && x !== 'PE10').sort(),
          assigneeName: c.assigneeId ? names(c.assigneeId) : null, followupState: c.followupState, measuresTotal: s.plan.length, measuresVerified: s.plan.filter((m) => m.status === 'VERIFIEE').length,
          nextDue: s.nextDue, late: s.late, review: false, createdAt: c.createdAt,
        };
      })
      .filter(
        (r) =>
          (!f.zone || (f.zone === 'AUCUNE' ? !r.zoneKey : r.zoneKey === f.zone)) && (!f.siteId || r.siteId === f.siteId) && !f.siteCooperativeId && !f.campaignId && (!f.status || r.status === f.status) &&
          (!f.rule || r.rules.includes(f.rule)) && (!f.assigneeId || (f.assigneeId === 'AUCUN' ? !r.assigneeName : r.assigneeName === names(f.assigneeId))) && (!f.late || r.late) &&
          r.childRef.toLowerCase().includes(f.q.trim().toLowerCase())
      );
  }

  return {
    board(coop: string, q: BoardQuery): ProtectionBoard {
      const ref = q.ref && q.ref < today ? q.ref : today;
      const to = q.to && q.to < ref ? q.to : ref;
      const from = q.from && q.from <= to ? q.from : `${to.slice(0, 7)}-01`;
      const all = rows(coop, q, ref);
      const n = (v: BoardView) => all.filter((r) => inView(r, v)).length;
      const stock: Stock = {
        toConfirm: n('A_CONFIRMER'), open: n('OUVERTS'), resolved: n('RESOLUS'), unassigned: all.filter((r) => inView(r, 'A_CONFIRMER') && !r.assigneeName).length, urgent: n('URGENCES'), noPlan: n('SANS_PLAN'),
        late: n('RETARD'), protection: n('PROTECTION'), social: n('SOCIAL'), notConfirmed: n('NON_CONFIRMES'), review: 0, recovery: n('REPRISE'), confirmedChildren: n('TOUS_CONFIRMES'), children: all.length,
      };
      const during = (r: Row, keep: (d: Record<string, unknown>) => boolean) =>
        cases.find((c) => c.id === r.id)!.events.some((e) => e.kind === 'qualification' && keep(e.detail) && doualaDay(e.at) >= from && doualaDay(e.at) <= to);
      const byZone = new Map<string | null, BoardZone>();
      for (const r of all.filter((x) => inView(x, 'A_CONFIRMER') || inView(x, 'TOUS_CONFIRMES'))) {
        const o = zones.find((z) => z.key === r.zoneKey);
        const z = byZone.get(r.zoneKey) ?? { zoneKey: r.zoneKey, kind: o?.kind ?? null, name: o?.name ?? null, siteName: o?.siteName ?? null, region: null, department: null, district: null, toConfirm: 0, open: 0, resolved: 0, noPlan: 0, late: 0 };
        byZone.set(r.zoneKey, z);
        for (const [k, v] of [['toConfirm', 'A_CONFIRMER'], ['open', 'OUVERTS'], ['resolved', 'RESOLUS'], ['noPlan', 'SANS_PLAN'], ['late', 'RETARD']] as const) if (inView(r, v)) z[k] += 1;
      }
      const kids = coop === 'coop-demo' ? [...children.values()].filter((k) => !q.filters.siteId || k.visit.siteId === q.filters.siteId) : [];
      const seen = kids.filter((k) => k.evaluation.resultatTravail !== 'NON_EVALUE' && k.evaluation.completude !== 'NON_EVALUABLE');
      const list = all.filter((r) => inView(r, q.view)).sort((a, b) => Number(b.urgent) - Number(a.urgent) || Number(b.late) - Number(a.late) || a.createdAt.localeCompare(b.createdAt));
      return {
        referenceDate: ref, periodFrom: from, periodTo: to, today, available: kids.length > 0, lastReceivedAt: kids.length ? shiftDays(now, -2) : null, stock,
        flows: {
          confirmed: all.filter((r) => r.confirmedAt && doualaDay(r.confirmedAt) >= from && doualaDay(r.confirmedAt) <= to).length,
          resolved: all.filter((r) => during(r, (d) => d.to === 'RESOLU')).length,
          reopened: all.filter((r) => during(r, (d) => d.from === 'RESOLU')).length,
        },
        children: { evaluated: seen.length, notEvaluable: kids.length - seen.length },
        zones: [...byZone.values()].sort((a, b) => Number(!a.zoneKey) - Number(!b.zoneKey) || b.open - a.open || b.toConfirm - a.toConfirm),
        coverage: ['site-nord', 'site-sud'].map((id) => ({ siteId: id, siteName: siteName(id) ?? id, evaluated: kids.filter((k) => k.visit.siteId === id).length, cases: all.filter((r) => r.siteId === id && (inView(r, 'A_CONFIRMER') || inView(r, 'TOUS_CONFIRMES'))).length, notEvaluated: 0 })),
        total: list.length, page: q.page, pageSize: 50, items: list.slice((q.page - 1) * 50, q.page * 50),
        options: { sites: ['site-nord', 'site-sud'].map((id) => ({ id, name: siteName(id) ?? id })), cooperatives: [], campaigns: [] },
        pending: { identities: identities.filter((i) => i.status === 'A_VERIFIER').length, links: 0, divergences: 0 },
      };
    },
    /** Every fictional figure is under the threshold: all hidden, as the server would do. */
    share: (): ShareTable => ({
      referenceDate: today, threshold: 5,
      zones: [{ name: 'Secteur Nord 1 (fictif)', toConfirm: 0, open: null, resolved: 0 }, { name: 'Zone à préciser', toConfirm: null, open: 0, resolved: null }],
      total: { toConfirm: null, open: null, resolved: null },
    }),
    zones: () => zones,
    services: () => structuredClone(services),
    saveService(id: string | null, input: ServiceInput, actor: string) {
      if (input.name.trim().length < 3 || !input.checkedOn) throw new Error('Indiquez le type de service, son nom et la date à laquelle vous l’avez vérifié.');
      const s: ProtectionService = { ...input, id: id ?? `sv-${next++}`, area: text(input.area), contact: text(input.contact), checkedBy: names(actor) };
      const i = services.findIndex((x) => x.id === s.id);
      if (i < 0) services.push(s);
      else services[i] = s;
      return structuredClone(services);
    },
    detail: (coop: string, id: string) => detail(find(coop, id)),
    save(coop: string, id: string, version: number, action: CaseAction, actor: string) {
      const c = find(coop, id);
      if (c.version !== version) throw new Error('Ce dossier a été modifié entre-temps. Rechargez la page avant de recommencer.');
      at = new Date(Date.parse(at) + 1000).toISOString();
      apply(c, action, actor);
      return detail(c);
    },
    identities: (coop: string) => (coop === 'coop-demo' ? structuredClone(identities).sort((a, b) => a.status.localeCompare(b.status) || b.createdAt.localeCompare(a.createdAt)) : []),
    resolveIdentity(coop: string, id: string, note: string, actor: string) {
      if (note.trim().length < 10) throw new Error('Expliquez la résolution (au moins 10 caractères).');
      const i = coop === 'coop-demo' ? identities.find((x) => x.id === id && x.status === 'A_VERIFIER') : undefined;
      if (!i) throw new Error('Vérification inconnue ou déjà résolue.');
      Object.assign(i, { status: 'RESOLU', resolution: note.trim(), resolvedBy: names(actor), resolvedAt: at });
    },
    staff: (people: StaffMember[]) => people.filter((p) => ['ADMIN', 'RESPONSABLE_DURABILITE', 'REFERENT_PROTECTION'].includes(p.role)).sort((a, b) => a.fullName.localeCompare(b.fullName)),
  };
}
