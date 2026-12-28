import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addMonths, deadlines, loadRemediationPolicy, needsSpecialisedCircuit, nextVisitWindow, questionsToAsk, severity, suggestRemediations,
  type CaseFact, type CaseState, type ServiceKind,
} from './remediation';

// Fictional data only.
const POLICY = loadRemediationPolicy();
const ON = '2026-12-10';
let n = 0;
const motif = (regle: string, activite: string | null, questionRef = 'pe_act_roster', on = ON): CaseFact => ({ kind: 'motif', regle, activite, questionRef, on, ref: `eval-${++n}`, origin: 'declaration_enfant', label: `${regle} ${activite ?? ''}` });
const said = (key: string, value: 'OUI' | 'NON' | 'INCONNU' = 'OUI', on = ON): CaseFact => ({ kind: 'constat', key, value, on, ref: `fait-${++n}`, origin: 'ENFANT', label: key });
const answer = (question: string, ...valeurs: string[]): CaseFact => ({ kind: 'reponse', question, valeurs, on: ON, ref: `rep-${++n}`, origin: 'questionnaire', label: question });
const state = (over: Partial<CaseState> = {}): CaseState => ({ caseRef: 'TE-024', confirmed: true, socialOnly: false, age: 15, plan: [], ...over });
const codes = (facts: CaseFact[], over: Partial<CaseState> = {}, services: ServiceKind[] = []) => suggestRemediations(facts, state(over), services).map((p) => p.code);

describe('Catalogue des 24 mesures', () => {
  it('est complet, approuvé, et chaque condition pointe sur une question connue', () => {
    assert.equal(POLICY.mesures.length, 24);
    assert.equal(POLICY.statut, 'PUBLISHED');
    assert.equal(POLICY.version, 'SCPB-CM/2026.0');
    assert.equal(new Set(POLICY.mesures.map((m) => m.code)).size, 24);
    for (const m of [...POLICY.mesures, POLICY.revue]) {
      for (const k of [...m.verifier, ...(m.si.constats ?? [])]) assert.ok(POLICY.questions[k], `${m.code} : ${k}`);
      for (const s of m.sources) assert.ok(POLICY.sources[s], `${m.code} : ${s}`);
    }
    // Every question leads to a measure, or to the severity test.
    for (const k of Object.keys(POLICY.questions)) assert.ok(POLICY.gravite.includes(k) || POLICY.mesures.some((m) => m.si.constats?.includes(k)), k);
    for (const c of POLICY.calendriers) assert.ok(POLICY.sources[c.source], c.code);
  });
});

describe('Propositions de remédiation', () => {
  const TE024 = [motif('PE02', 'HK'), motif('PE05', null, 'cl_missed_why'), said('manque_main_oeuvre'), said('acte_absent', 'INCONNU'), said('contact_sur')];

  it('exemple TE-024 : sécurité, arrêt, causes ; pas de kit scolaire sans besoin matériel', () => {
    assert.deepEqual(codes(TE024), ['P01', 'T01', 'T04', 'E01', 'E06', 'M01', 'T05']);
    assert.deepEqual(codes([...TE024, said('blessure')]).slice(0, 2), ['P01', 'P02']);
  });

  it('chaque proposition montre ses faits, son responsable, son contrôle et sa version', () => {
    const [p01] = suggestRemediations(TE024, state(), []);
    assert.deepEqual([p01!.state, p01!.priority, p01!.policyVersion, p01!.proposedOwnerRole], ['PROPOSEE', 'URGENTE', POLICY.version, 'Référent protection']);
    assert.deepEqual(p01!.reasons.map((r) => r.ref), [TE024[0]!.ref]);
    assert.deepEqual(p01!.prerequisites, [POLICY.questions.blessure]);
  });

  it('avant la confirmation : protection immédiate seulement', () => {
    assert.deepEqual(codes(TE024, { confirmed: false }), ['P01']);
  });

  it('acte de naissance manquant seul : E01, sans mesure liée au travail', () => {
    assert.deepEqual(codes([answer('cl_noschool_why', '5')], { confirmed: false, socialOnly: true }), ['E01']);
    assert.deepEqual(codes([said('acte_absent', 'NON', '2026-12-20'), answer('cl_noschool_why', '5')], { confirmed: false, socialOnly: true }), [], 'vérifié depuis : plus de besoin');
  });

  it('soupçon de contrainte : circuit spécialisé, tout contact avec la famille est suspendu', () => {
    const facts = [...TE024.filter((f) => !(f.kind === 'constat' && f.key === 'contact_sur')), motif('PE03', null, 'pe_coercion')];
    assert.equal(needsSpecialisedCircuit(facts), true);
    assert.equal(needsSpecialisedCircuit(TE024), false);
    const list = suggestRemediations(facts, state(), []);
    assert.ok(list.some((p) => p.code === 'P03' && !p.suspended));
    assert.ok(!list.some((p) => p.code === 'M01'), 'aucun échange avec la famille proposé');
    assert.ok(list.filter((p) => p.measure.contact).every((p) => p.suspended));
    const safe = suggestRemediations([...facts, said('contact_sur')], state(), []);
    assert.ok(safe.every((p) => !p.suspended));
  });

  it('activité sans mesure au catalogue : revue spécialisée prioritaire', () => {
    assert.deepEqual(codes([motif('PE02', 'HH')]), ['P01', 'X01']);
    assert.ok(!codes([motif('PE02', 'HK')]).includes('X01'));
  });

  it('service absent de l’annuaire : partenaire à rechercher', () => {
    const p02 = (services: ServiceKind[]) => suggestRemediations([said('blessure')], state(), services)[0]!.serviceAvailable;
    assert.equal(p02([]), false);
    assert.equal(p02(['SANTE']), true);
    assert.equal(suggestRemediations([said('danger_en_cours')], state(), [])[0]!.serviceAvailable, null);
  });

  it('relancer garde le plan ; seul un fait plus récent propose de nouveau', () => {
    const plan = [{ code: 'P01', status: 'VERIFIEE', decidedOn: '2026-12-15' }, { code: 'T01', status: 'EN_COURS', decidedOn: '2026-12-12' }, { code: 'T05', status: 'ECARTEE', decidedOn: '2026-12-12' }];
    assert.deepEqual(codes(TE024, { plan }), ['T04', 'E01', 'E06', 'M01']);
    const again = suggestRemediations([...TE024, motif('PE02', 'HK', 'pe_act_roster', '2027-02-01')], state({ plan }), []);
    assert.deepEqual(again.filter((p) => p.renewed).map((p) => p.code), ['P01']);
    assert.equal(again.find((p) => p.code === 'P01')!.reasons.length, 1);
  });

  it('formation : 14 ans au moins, âge inconnu à vérifier', () => {
    assert.deepEqual(codes([said('formation_souhaitee')], { age: 12 }), []);
    assert.match(suggestRemediations([said('formation_souhaitee')], state({ age: null }), [])[0]!.prerequisites[0]!, /14 ans/);
  });

  it('un signal du ménage pose une question, jamais une mesure', () => {
    const q = questionsToAsk([], ['DIFFICULTE_FOURNITURES']);
    assert.ok(q.find((x) => x.key === 'materiel_manquant')!.first);
    assert.ok(!q.some((x) => x.key.startsWith('grave_')));
    assert.ok(!questionsToAsk([said('materiel_manquant', 'NON')], []).some((x) => x.key === 'materiel_manquant'));
    assert.equal(questionsToAsk([said('acte_absent', 'INCONNU')], []).find((x) => x.key === 'acte_absent')!.answer, 'INCONNU');
  });
});

describe('Gravité, échéances et visites', () => {
  it('gravité : un oui suffit ; un inconnu demande un complément', () => {
    const no = POLICY.gravite.map((k) => said(k, 'NON'));
    assert.equal(severity([]), 'A_COMPLETER');
    assert.equal(severity(no), 'NON_GRAVE');
    assert.equal(severity([...no.slice(1), said(POLICY.gravite[0]!, 'INCONNU')]), 'A_COMPLETER');
    assert.equal(severity([said(POLICY.gravite[2]!, 'OUI')]), 'GRAVE');
  });

  it('mois calendaires, fins de mois comprises', () => {
    assert.equal(addMonths('2026-01-15', 3), '2026-04-15');
    assert.equal(addMonths('2026-11-30', 3), '2027-02-28');
    assert.equal(addMonths('2027-11-30', 3), '2028-02-29');
    assert.equal(addMonths('2026-08-31', 6), '2027-02-28');
  });

  it('échéances : seulement les calendriers qui s’appliquent, retard visible, source montrée', () => {
    const base = { today: '2026-12-28', identifiedOn: '2026-10-01', cycleStartedOn: null, complaintOn: null, auditLastDay: null, lastVisitOn: null, done: { ICI_SENSIBILISATION: null, ICI_SOUTIEN: null, ICI_VISITE: null } };
    const list = deadlines(base);
    assert.deepEqual(list.map((d) => [d.code, d.due, d.state]), [['ICI_SENSIBILISATION', '2026-11-01', 'EN_RETARD'], ['ICI_SOUTIEN', '2027-04-01', 'A_VENIR'], ['ICI_VISITE', '2027-04-01', 'A_VENIR']]);
    assert.equal(list[2]!.from, '2027-01-01');
    const ra = deadlines({ ...base, complaintOn: '2026-12-01', done: { RA_4S: '2026-12-29' } }).filter((d) => d.calendar === 'RA');
    assert.deepEqual(ra.map((d) => [d.due, d.state]), [['2026-12-03', 'A_CONTROLER'], ['2026-12-29', 'FAIT'], ['2027-02-23', 'A_VENIR'], ['2027-11-30', 'A_VENIR']]);
    assert.ok(ra.every((d) => !d.sourceRead), 'délais Rainforest Alliance non relus sur le texte');
  });

  it('visite suivante : de 3 à 6 mois après une visite favorable en personne', () => {
    const v = { kind: 'VISITE', doneOn: '2026-04-15', inPerson: true, childInterviewed: true, finding: 'ABSENCE' };
    assert.deepEqual(nextVisitWindow([v]), { from: '2026-07-15', to: '2026-10-15' });
    assert.equal(nextVisitWindow([v, { ...v, doneOn: '2026-05-15', finding: 'PERSISTE' }]), null);
    assert.equal(nextVisitWindow([{ ...v, childInterviewed: false }]), null);
  });
});
