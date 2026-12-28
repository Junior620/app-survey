import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { caseChanges, contactAtRisk, entryLines, openQuestions, questionText, sortCases } from './caseView';
import { cleanEntry, doualaToday, entryError, findingAllowed, isDay, parseFrenchDay, typeDay } from './entryRules';
import { fieldCase, visitData } from './testing';
import type { EntryContent, FieldEntry, MeasureData } from './types';

const TODAY = '2026-12-28';
const visitProblem = (over: Parameters<typeof visitData>[0], c = fieldCase()) => entryError({ type: 'visit', itemId: null, data: visitData(over) }, c, TODAY);
const measureProblem = (data: MeasureData, c = fieldCase()) => entryError({ type: 'measure', itemId: 'm-1', data }, c, TODAY);

describe('Saisies hors réseau : mêmes règles que le serveur', () => {
  it('visite : date réelle, toutes les réponses, constat prudent', () => {
    assert.equal(visitProblem({}), null);
    assert.match(visitProblem({ doneOn: '2026-12-29' })!, /futur/);
    assert.match(visitProblem({ doneOn: '2026-09-30' })!, /identification/);
    assert.match(visitProblem({ doneOn: '2026-02-30' })!, /date valable/);
    assert.match(visitProblem({ dangerNow: undefined })!, /toutes les questions/);
    assert.match(visitProblem({ childInterviewed: false })!, /indéterminé/);
    assert.match(visitProblem({ workElsewhere: true })!, /continue/);
    assert.equal(visitProblem({ childInterviewed: false, finding: 'INDETERMINE' }), null);
    assert.equal(visitProblem({ kind: 'ORIENTATION', inPerson: undefined, finding: undefined }), null);
    assert.match(entryError({ type: 'visit', itemId: 'f-inconnu', data: visitData() }, fieldCase(), TODAY)!, /déjà enregistrée/);
    assert.equal(findingAllowed('ABSENCE', { inPerson: true, childInterviewed: true }), false, 'pas avant d’avoir répondu');
  });

  it('mesure : étapes permises, dates et explications', () => {
    assert.match(measureProblem({ status: 'VERIFIEE' })!, /changement d’état/);
    assert.match(measureProblem({ status: 'REALISEE' })!, /vraiment eu lieu/);
    assert.equal(measureProblem({ status: 'REALISEE', effectiveOn: TODAY }), null);
    assert.match(measureProblem({ status: 'BLOQUEE', blockReason: 'court' })!, /10 caractères/);
    assert.match(measureProblem({ status: 'ECARTEE', setAsideReason: 'La famille refuse' })!, /essentielle/);
    assert.match(entryError({ type: 'measure', itemId: 'autre', data: { status: 'EN_COURS' } }, fieldCase(), TODAY)!, /plus dans le plan/);
  });

  it('sans le droit correspondant, la saisie est refusée tout de suite', () => {
    const c = fieldCase({ may: { qualify: false, support: false } });
    assert.match(visitProblem({}, c)!, /rôle/);
    assert.match(entryError({ type: 'fact', itemId: null, data: { key: 'blessure', value: 'OUI', factOn: TODAY, origin: 'ENFANT' } }, c, TODAY)!, /rôle/);
  });

  it('n’envoie ni champ vide ni réponse sans rapport avec le type choisi', () => {
    const e: EntryContent = { type: 'visit', itemId: null, data: visitData({ kind: 'ORIENTATION', note: '  ', nextSteps: ' Rappeler ' }) };
    assert.deepEqual(cleanEntry(e).data, { kind: 'ORIENTATION', doneOn: '2026-12-20', nextSteps: 'Rappeler' });
  });

  it('compte les jours comme le serveur, à Douala', () => {
    assert.equal(doualaToday(new Date('2026-12-27T23:30:00Z')), '2026-12-28');
    assert.deepEqual(['2028-02-29', '2026-02-29', '28/12/2026', ''].map(isDay), [true, false, false, false]);
    assert.deepEqual(['5/1/2027', '05/01/2027', '31/02/2027', '2027-01-05', ''].map(parseFrenchDay), ['2027-01-05', '2027-01-05', null, null, null]);
    assert.deepEqual(['05', '050', '05/01/2', '05012027', '05/', '5/1/2027'].map(typeDay), ['05', '05/0', '05/01/2', '05/01/2027', '05', '05/01/2027']);
  });
});

describe('Dossier affiché sur le téléphone', () => {
  const entry = (key: string, value: 'OUI' | 'NON'): FieldEntry => ({
    key: `k-${key}`, caseId: 'case-1', childRef: 'x', baseVersion: 3, status: 'A_ENVOYER', message: null, changes: [], createdAt: TODAY,
    type: 'fact', itemId: null, data: { key, value, factOn: TODAY, origin: 'ENFANT' },
  });

  it('les questions viennent du moteur partagé ; une réponse en attente ne se redemande pas', () => {
    const c = fieldCase();
    const before = openQuestions(c).map((q) => q.key);
    assert.ok(before.includes('danger_en_cours'));
    assert.equal(openQuestions(c)[0]!.text, questionText(openQuestions(c)[0]!.key));
    const after = openQuestions(c, [entry('danger_en_cours', 'NON')]).map((q) => q.key);
    assert.deepEqual(after, before.filter((k) => k !== 'danger_en_cours'));
  });

  it('prévient quand le contact avec la famille peut être dangereux', () => {
    assert.equal(contactAtRisk(fieldCase()), false);
    assert.equal(contactAtRisk(fieldCase({ restricted: true })), true);
    assert.equal(contactAtRisk(fieldCase(), [entry('contrainte', 'OUI')]), true, 'dès la réponse, avant tout réseau');
    assert.equal(contactAtRisk(fieldCase({ restricted: true }), [entry('contact_sur', 'OUI')]), false);
  });

  it('met en tête le danger immédiat, puis les retards', () => {
    const list = [
      fieldCase({ id: 'd', childRef: 'D', priority: 'AUCUNE', urgent: false, late: false, nextDue: '2027-01-02' }),
      fieldCase({ id: 'c', childRef: 'C', priority: 'AUCUNE', urgent: false, late: false, nextDue: '2027-01-01' }),
      fieldCase({ id: 'b', childRef: 'B', priority: 'SOUTIEN_SCOLAIRE', urgent: false, late: true, nextDue: '2026-01-01' }),
      fieldCase({ id: 'a', childRef: 'A', priority: 'IMMEDIATE', urgent: false, late: false, nextDue: null }),
    ];
    assert.deepEqual(sortCases(list).map((c) => c.id), ['a', 'b', 'c', 'd']);
  });

  it('relit toute la saisie en mots, pour pouvoir la transmettre si le dossier est retiré', () => {
    const e = { ...entry('x', 'OUI'), type: 'visit', itemId: null, data: visitData({ finding: 'PERSISTE', note: 'Rappeler', dangerNow: true }) } as FieldEntry;
    const lines = entryLines(e, null);
    assert.ok(lines.includes('Date réelle : 20/12/2026'));
    assert.ok(lines.includes('Est-il en danger maintenant ? Oui'));
    assert.ok(lines.includes('Constat : le travail continue'));
    assert.ok(lines.includes('Note : Rappeler'));
  });

  it('dit en mots ce qui a changé, sans jamais citer le prénom', () => {
    const before = fieldCase();
    const [m] = before.measures;
    const [f] = before.followups;
    const after = fieldCase({
      version: 4, zoneName: null, firstName: 'Autre prénom', measures: [{ ...m!, status: 'REALISEE' }],
      followups: [{ ...f!, doneOn: '2026-12-21', finding: 'PERSISTE' }], motifs: [...before.motifs, { regle: 'PE04', activite: null, on: '2026-12-27' }],
    });
    assert.deepEqual(caseChanges(before, after), [
      'Zone des faits : à préciser',
      'Mesure « Arrêter la tâche dangereuse » : en cours → réalisée, à vérifier',
      'Visite de suivi faite le 21/12/2026 : le travail continue',
      'Une nouvelle enquête a été reçue',
    ]);
    assert.deepEqual(caseChanges(before, { ...before, version: 9 }), []);
  });
});
