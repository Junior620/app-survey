import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ageRangeDuring,
  evaluateVisit,
  loadProtectionRuleSet,
  shiftDays,
  underAge,
  weeklyHours,
  type ChildEvaluation,
  type RowLike,
  type RuleSet,
  type TreeLike,
  type VisitInput,
} from './index';

// Fictional data only.
const VISIT = '2026-12-10T09:00:00.000Z';
const RULES = loadProtectionRuleSet();

const ans = (value: unknown, active = true) => ({ value, activity: { active, reason: active ? null : 'branch_hidden' } });
function row(rowId: string, answers: Record<string, unknown>, rosters: Record<string, RowLike[]> = {}, active = true): RowLike {
  return {
    rowId,
    sourceValue: rowId,
    activity: { active },
    answers: Object.fromEntries(Object.entries(answers).map(([k, v]) => [k, ans(v)])),
    rosters,
  };
}
const tree = (rows: RowLike[], answers: Record<string, unknown> = {}, rosters: Record<string, RowLike[]> = {}): TreeLike => ({
  answers: Object.fromEntries(Object.entries(answers).map(([k, v]) => [k, ans(v)])),
  rosters: { hh_roster: rows, ...rosters },
});
const household = (ages: Record<string, number>, answers: Record<string, unknown> = {}, rosters: Record<string, RowLike[]> = {}) =>
  tree(Object.entries(ages).map(([id, age]) => row(id, { age })), answers, rosters);

function visit(over: Partial<VisitInput> & Pick<VisitInput, 'childTree' | 'householdTree'>): ReturnType<typeof evaluateVisit> {
  return evaluateVisit({
    templateKey: 'protection-enfant-travail',
    templateVersion: '6-draft',
    responseId: 'visite-fictive-01',
    responseRevision: 1,
    visitDate: VISIT,
    ruleSet: RULES,
    ...over,
  });
}
const child = (v: ReturnType<typeof evaluateVisit>, id: string): ChildEvaluation => {
  const c = v.enfants.find((e) => e.memberRowId === id);
  assert.ok(c, id);
  return c;
};
const rules = (c: ChildEvaluation) => [...new Set(c.motifs.map((m) => `${m.regle}:${m.statut}`))].sort();

/** A v6 child interview, held, safe, no coercion, agent could not observe. */
const v6 = (id: string, answers: Record<string, unknown>, acts: RowLike[] = []) =>
  row(id, { pe_assent: '1', pe_respondent: '1', pe_safe: '1', pe_coercion: '0', pe_obs: '2', ...answers }, { pe_act_roster: acts });
const day = (start: string, end: string, pause = 0) => row(`d-${start}`, { pe_day_start: start, pe_day_end: end, pe_day_pause: pause });

describe('âge au moment des faits', () => {
  it('intervalle à partir de l’âge à la visite', () => {
    const twoMonthsAgo = shiftDays(VISIT, -61);
    assert.deepEqual(ageRangeDuring(13, VISIT, { debut: twoMonthsAgo, fin: twoMonthsAgo }), { min: 12, max: 13 });
    assert.deepEqual(ageRangeDuring(14, VISIT, { debut: shiftDays(VISIT, -365), fin: VISIT }), { min: 13, max: 14 });
    // 18 at the visit, the task 13 months ago: 16 or 17, still a minor at the time.
    const old = shiftDays(VISIT, -396);
    assert.deepEqual(ageRangeDuring(18, VISIT, { debut: old, fin: old }), { min: 16, max: 17 });
    assert.equal(ageRangeDuring(null, VISIT, { debut: VISIT, fin: VISIT }), null);
  });

  it('limites de part et d’autre de 14 et 18 ans', () => {
    const year = { debut: shiftDays(VISIT, -365), fin: VISIT };
    const u14 = (age: number) => underAge(ageRangeDuring(age, VISIT, year), 14);
    assert.deepEqual([12, 13, 14, 15].map(u14), ['VRAI', 'VRAI', 'INCONNU', 'FAUX']);
    const u18 = (age: number) => underAge(ageRangeDuring(age, VISIT, year), 18);
    assert.deepEqual([17, 18, 19].map(u18), ['VRAI', 'INCONNU', 'FAUX']);
    assert.equal(underAge(null, 18), 'INCONNU');
  });

  it('heures de la dernière semaine : minuit, pauses, jour inconnu', () => {
    assert.equal(weeklyHours([day('06:00', '10:00', 30), day('22:00', '01:00')]), 6.5);
    assert.equal(weeklyHours([day('06:00', '10:00'), row('d-x', { pe_day_start: '07:00' })]), null);
    assert.equal(weeklyHours([]), null);
  });
});

describe('protection de l’enfant : scénarios fictifs', () => {
  it('questionnaire limité à l’éducation : données insuffisantes, jamais « non »', () => {
    const v = visit({
      templateKey: 'protection-enfant-education',
      templateVersion: '1',
      householdTree: household({ k1: 11 }),
      childTree: tree([row('k1', { read: '01', school_ever: '01', edu: '3', school_now: '01', edu_attain: '2' })]),
    });
    assert.equal(v.diagnostic.evaluable, false);
    assert.equal(v.diagnostic.message, 'Données insuffisantes pour évaluer le travail des enfants.');
    assert.ok(v.diagnostic.faitsManquants.length > 0);
    const c = child(v, 'k1');
    assert.equal(c.resultatTravail, 'INDETERMINE');
    assert.equal(c.completude, 'NON_EVALUABLE');
    assert.equal(c.motifs.length, 0);
  });

  it('deux enfants du même ménage : seul A (pesticide à 13 ans) reçoit une vérification ; 008 reste au ménage', () => {
    const twoMonthsAgo = shiftDays(VISIT, -61).slice(0, 10);
    const v = visit({
      householdTree: household({ a: 13, b: 10 }, {}, { shock_roster: [row('s1', { coping: ['008'] })] }),
      childTree: tree([
        v6('a', { cl_work_12m: ['HK'] }, [row('HK', { pe_role: 'T', pe_last_date: twoMonthsAgo, pe_ongoing: '0', pe_chem_use: ['MEL'], pe_impact: ['none'] })]),
        v6('b', { cl_work_12m: ['none'], cl_missed: '1', cl_missed_why: ['1'] }),
      ]),
    });
    const a = child(v, 'a');
    assert.equal(a.resultatTravail, 'INDICES_A_VERIFIER');
    assert.equal(a.prioriteProtection, 'ELEVEE');
    assert.deepEqual(rules(a), ['PE02:ETABLI', 'PE04:ETABLI']);
    const pe02 = a.motifs.find((m) => m.regle === 'PE02')!;
    assert.deepEqual(pe02.ageAuxFaits, { min: 12, max: 13 });
    assert.equal(pe02.participation, 'tache_realisee');
    assert.equal(pe02.source, 'declaration_enfant');
    assert.ok(a.controlesNonResolus.includes('PE06.heures'), 'les heures manquent : signalé, sans seuil inventé');
    assert.equal(a.completude, 'PARTIEL');

    const b = child(v, 'b');
    assert.notEqual(b.resultatTravail, 'INDICES_A_VERIFIER');
    assert.ok(!b.motifs.some((m) => ['PE01', 'PE02', 'PE03', 'PE04', 'PE05', 'PE06', 'PE09'].includes(m.regle)));
    assert.deepEqual(rules(b), ['PE07:ETABLI']);
    assert.equal(b.prioriteProtection, 'SOUTIEN_SCOLAIRE');
    assert.deepEqual(v.signauxMenage.map((s) => s.code), ['CHOC_TRAVAIL_ENFANT']);
    for (const c of v.enfants) assert.ok(!JSON.stringify(c).includes('008'));
  });

  it('adulte « aucune activité », agent qui voit une pulvérisation en cours : PE01 et contradiction gardée', () => {
    const v = visit({
      householdTree: household({ c: 12 }),
      childTree: tree([
        v6('c', { pe_respondent: '2', cl_work_12m: ['none'], pe_obs: '1', pe_obs_acts: ['HK'], pe_obs_role: 'T', pe_obs_danger_now: '1' }),
      ]),
    });
    const c = child(v, 'c');
    assert.equal(c.prioriteProtection, 'IMMEDIATE');
    assert.ok(c.motifs.some((m) => m.regle === 'PE01' && m.source === 'observation_agent'));
    assert.equal(c.resultatTravail, 'INDICES_A_VERIFIER');
    assert.equal(c.contradictions.length, 1);
  });

  it('présence seule, contrôles complets : aucun indice relevé (sans clôture)', () => {
    const v = visit({
      householdTree: household({ d: 9 }),
      childTree: tree([v6('d', { cl_work_12m: ['EA'], pe_obs: '0' }, [row('EA', { pe_role: 'P', pe_ongoing: '0', pe_impact: ['none'] })])]),
    });
    const d = child(v, 'd');
    assert.equal(d.resultatTravail, 'AUCUN_INDICE_RELEVE');
    assert.equal(d.completude, 'COMPLET');
    assert.equal(d.prioriteProtection, 'AUCUNE');
    assert.equal(d.qualificationHumaine, null);
    assert.ok(d.contexte.some((t) => t.startsWith('PE08')));
  });

  it('exposition dangereuse, participation inconnue : protection d’abord, jamais PE10', () => {
    const v = visit({
      householdTree: household({ e: 11 }),
      childTree: tree([v6('e', { cl_work_12m: ['HK'], pe_obs: '0' }, [row('HK', { pe_role: 'X', pe_chem_use: ['PRO'], pe_ongoing: '1' })])]),
    });
    const e = child(v, 'e');
    assert.equal(e.prioriteProtection, 'ELEVEE');
    assert.equal(e.resultatTravail, 'INDETERMINE');
    assert.ok(e.motifs.some((m) => m.regle === 'PE02' && m.participation === 'exposition'));
    assert.ok(!e.motifs.some((m) => m.regle === 'PE10'));
  });

  it('activité qui empêche un examen, heures inconnues : PE05 et évaluation partielle', () => {
    const v = visit({
      householdTree: household({ f: 15 }),
      childTree: tree([
        v6('f', { cl_work_12m: ['EB'] }, [row('EB', { pe_role: 'T', pe_ongoing: '1', pe_impact: ['EXAMEN'] }, { pe_day_roster: [day('08:00', '12:00'), row('d-?', { pe_day_start: '14:00' })] })]),
      ]),
    });
    const f = child(v, 'f');
    assert.ok(f.motifs.some((m) => m.regle === 'PE05' && m.statut === 'ETABLI'));
    const pe05 = f.motifs.find((m) => m.regle === 'PE05')!;
    assert.deepEqual(pe05.ageAuxFaits, { min: 14, max: 15 }, '15 ans à la visite, faits sur les 12 derniers mois');
    assert.equal(f.resultatTravail, 'INDICES_A_VERIFIER');
    assert.equal(f.completude, 'PARTIEL');
    assert.ok(f.controlesNonResolus.includes('PE06.heures'));
    assert.ok(f.controlesNonResolus.some((u) => u.startsWith('PE06.parametre.')));
    assert.ok(!f.motifs.some((m) => m.regle === 'PE06'), 'aucun seuil horaire inventé');
  });

  it('âge 13 à 15 ans : PE04 incertaine ; tâche à 17 ans déclarée après 18 ans : évaluée à 17 ans', () => {
    const v5 = visit({
      templateVersion: '5',
      householdTree: household({ g: 14 }),
      childTree: tree([row('g', { cl_school_now: '1', cl_work_12m: ['HA'], cl_school_affected: '0' })]),
    });
    const g = child(v5, 'g');
    assert.deepEqual(rules(g), ['PE02:ETABLI', 'PE04:INCERTAIN']);

    const old = shiftDays(VISIT, -396).slice(0, 10);
    const v = visit({
      householdTree: household({ h: 18 }),
      childTree: tree([v6('h', { cl_work_12m: ['HJ'] }, [row('HJ', { pe_role: 'T', pe_last_date: old, pe_ongoing: '0', pe_impact: ['none'] })])]),
    });
    const h = child(v, 'h');
    const pe02 = h.motifs.find((m) => m.regle === 'PE02');
    assert.ok(pe02, 'mineur(e) au moment des faits');
    assert.deepEqual(pe02.ageAuxFaits, { min: 16, max: 17 });
    assert.ok(!h.motifs.some((m) => m.regle === 'PE04'), '17 ans : pas de PE04');
  });

  it('refus, identité ambiguë, branche masquée, réponse spéciale, enquête agricole seule', () => {
    const refused = visit({ householdTree: household({ r: 12 }), childTree: tree([v6('r', { pe_assent: '0' })]) });
    assert.equal(child(refused, 'r').resultatTravail, 'NON_EVALUE');
    assert.equal(child(refused, 'r').completude, 'NON_EVALUE');

    const ambiguous = visit({
      householdTree: tree([row('x', { age: 12 }), row('x', { age: 13 })]),
      childTree: tree([v6('x', { cl_work_12m: ['HK'] }), v6('stranger', { cl_work_12m: ['HK'] })]),
    });
    assert.equal(ambiguous.enfants.length, 0, 'aucun enfant fictif');
    assert.deepEqual(ambiguous.verificationsIdentite.map((i) => i.motif).sort(), ['CORRESPONDANCE_AMBIGUE', 'MEMBRE_ABSENT_DU_MENAGE']);
    assert.ok(!JSON.stringify(ambiguous).includes('unknown-child'));

    const hidden = tree([row('m', { cl_school_now: '1' })]);
    hidden.rosters.hh_roster![0]!.answers.cl_work_12m = ans(['HK'], false);
    const masked = child(visit({ templateVersion: '5', householdTree: household({ m: 12 }), childTree: hidden }), 'm');
    assert.equal(masked.motifs.length, 0, 'une branche masquée ne nourrit aucune règle');
    assert.equal(masked.completude, 'NON_EVALUABLE');
    assert.equal(masked.resultatTravail, 'INDETERMINE');

    const special = child(
      visit({ templateVersion: '5', householdTree: household({ s: 12 }), childTree: tree([row('s', { cl_work_12m: ['HB'], cl_school_affected: '9999', cl_injury_times: '9999' })]) }),
      's'
    );
    assert.ok(special.controlesNonResolus.includes('PE05.cl_school_affected'), '9999 : inconnu, jamais « non »');
    assert.ok(!special.motifs.some((m) => m.activite === 'BLESSURE'));

    const farm = visit({ templateKey: 'enquete-annuelle-exploitation', templateVersion: '15', householdTree: household({ a: 12 }), childTree: tree([]) });
    assert.equal(farm.enfants.length, 0);
    assert.equal(farm.diagnostic.evaluable, false);

    const inactiveRow = visit({ templateVersion: '5', householdTree: household({ i: 12 }), childTree: tree([row('i', { cl_work_12m: ['HK'] }, {}, false)]) });
    assert.equal(inactiveRow.enfants.length, 0);
  });

  it('v5 : « aucun travail » ne donne pas de résultat rassurant (observation et exposition non recueillies)', () => {
    const v = visit({ templateVersion: '5', householdTree: household({ n: 10 }), childTree: tree([row('n', { cl_school_now: '1', cl_work_12m: ['none'] })]) });
    const n = child(v, 'n');
    assert.equal(n.resultatTravail, 'INDETERMINE');
    assert.equal(n.completude, 'PARTIEL');
    assert.ok(n.controlesNonResolus.includes('non_collecte.observation_agent'));
  });

  it('épisodes multiples qui se chevauchent : tous les motifs gardés, urgence la plus haute, pas de moyenne', () => {
    const v = visit({
      householdTree: household({ o: 12 }),
      childTree: tree([
        v6('o', { cl_work_12m: ['HI', 'EB'], pe_coercion: '1', pe_obs: '1', pe_obs_acts: ['HL'], pe_obs_role: 'X', pe_obs_danger_now: '1' }, [
          row('HI', { pe_role: 'T', pe_ongoing: '1', pe_impact: ['REPOS'] }),
          row('EB', { pe_role: 'T', pe_ongoing: '1', pe_impact: ['none'] }),
        ]),
      ]),
    });
    const o = child(v, 'o');
    for (const code of ['PE01', 'PE02', 'PE03', 'PE04', 'PE05']) assert.ok(o.motifs.some((m) => m.regle === code), code);
    assert.equal(o.prioriteProtection, 'IMMEDIATE');
    assert.equal(o.resultatTravail, 'INDICES_A_VERIFIER');
  });

  it('famlab_chem oriente une vérification sans être un motif', () => {
    const v = visit({
      templateVersion: '5',
      householdTree: household({ p: 15 }),
      childTree: tree([row('p', { cl_school_now: '1', cl_work_12m: ['none'] })]),
      agriculturalTree: tree([], { famlab: ['01'], famlab_chem: ['p'] }),
    });
    const p = child(v, 'p');
    assert.equal(p.motifs.length, 0);
    assert.equal(p.contexte.length, 1);
  });

  it('trois envois identiques donnent la même empreinte ; une correction en donne une autre', () => {
    const input = { householdTree: household({ a: 13 }), childTree: tree([v6('a', { cl_work_12m: ['HK'] }, [row('HK', { pe_role: 'T' })])]) };
    const hashes = [1, 2, 3].map(() => child(visit(input), 'a').inputHash);
    assert.equal(new Set(hashes).size, 1);
    assert.notEqual(child(visit({ ...input, responseRevision: 2 }), 'a').inputHash, hashes[0]);
  });

  it('jeu de règles : brouillon, PE06 en attente de ses paramètres', () => {
    const r: RuleSet = RULES;
    assert.equal(r.statut, 'DRAFT');
    assert.equal(r.regles.length, 10);
    const pe06 = r.regles.find((x) => x.code === 'PE06')!;
    assert.equal(pe06.etat, 'EN_ATTENTE');
    assert.ok(pe06.parametresManquants.length > 0);
    assert.equal(r.limites.heuresSemaineParAge, null);
  });
});
