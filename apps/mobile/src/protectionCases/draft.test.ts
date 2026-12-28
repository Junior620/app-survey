import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { changeDraft, draftEntry, startDraft, type Draft } from './draft';
import { fieldCase, visitData } from './testing';
import type { FieldEntry, FieldMeasure } from './types';

const TODAY = '2026-12-28';
const measure = (over: Partial<FieldMeasure> = {}): FieldMeasure => ({
  id: 'm1', code: 'X', title: 'Mesure fictive', essential: false, status: 'EN_COURS', ownerName: null, objective: null, provider: null,
  dueOn: null, nextCheckOn: null, effectiveOn: null, result: null, blockReason: null, ...over,
});
const c = fieldCase({ measures: [measure()] });
const visit = { type: 'visit', itemId: null } as const;
const answers: Partial<Draft> = { inPerson: true, childInterviewed: true, workElsewhere: false, dangerNow: false, needsOpen: false, contradiction: false, finding: 'ABSENCE' };

describe('Formulaire de saisie', () => {
  it('part vide : aucune réponse n’est proposée d’avance', () => {
    const d = startDraft(visit, c, TODAY);
    assert.equal(d.doneOn, '28/12/2026');
    for (const k of ['inPerson', 'dangerNow', 'finding', 'value', 'origin', 'status'] as const) assert.equal(d[k], undefined);
    assert.deepEqual(draftEntry(visit, d, c, TODAY), { error: 'Répondez à toutes les questions de la visite.' });
  });

  it('un constat devenu impossible est retiré, jamais remplacé', () => {
    const d = changeDraft(startDraft(visit, c, TODAY), answers);
    assert.equal(d.finding, 'ABSENCE');
    assert.equal(changeDraft(d, { workElsewhere: true }).finding, undefined);
    assert.equal(changeDraft(d, { childInterviewed: false }).finding, undefined);
  });

  it('lit les dates tapées et refuse celles qui n’existent pas', () => {
    const d = { ...startDraft(visit, c, TODAY), ...answers };
    const ok = draftEntry(visit, { ...d, doneOn: '27/12/2026' }, c, TODAY);
    assert.ok('content' in ok && ok.content.type === 'visit' && ok.content.data.doneOn === '2026-12-27');
    for (const doneOn of ['31/02/2026', 'hier', '']) assert.ok('error' in draftEntry(visit, { ...d, doneOn }, c, TODAY), doneOn);
    const m = { type: 'measure', itemId: 'm1' } as const;
    assert.ok('error' in draftEntry(m, { ...startDraft(m, c, TODAY), status: 'EN_COURS', nextCheckOn: '99/99/2027' }, c, TODAY));
  });

  it('une mesure n’envoie que les champs de l’état choisi, et jamais rien du tout', () => {
    const m = { type: 'measure', itemId: 'm1' } as const;
    const d = { ...startDraft(m, c, TODAY), blockReason: 'Le service est fermé', effectiveOn: '20/12/2026' };
    assert.deepEqual(draftEntry(m, { ...d, status: 'BLOQUEE' }, c, TODAY), { content: { type: 'measure', itemId: 'm1', data: { status: 'BLOQUEE', blockReason: 'Le service est fermé' } } });
    assert.deepEqual(draftEntry(m, { ...d, status: 'REALISEE' }, c, TODAY), { content: { type: 'measure', itemId: 'm1', data: { status: 'REALISEE', effectiveOn: '2026-12-20' } } });
    assert.deepEqual(draftEntry(m, { ...d, status: 'EN_COURS' }, c, TODAY), { error: 'Rien n’a changé pour cette mesure.' });
    assert.deepEqual(draftEntry(m, d, c, TODAY), { error: 'Indiquez où en est la mesure.' });
  });

  it('corriger une saisie la rouvre telle qu’elle a été écrite', () => {
    const data = visitData({ finding: 'PERSISTE', note: 'Rappeler' });
    const entry = { type: 'visit', itemId: null, data, key: 'k', caseId: c.id } as unknown as FieldEntry;
    const again = draftEntry(visit, startDraft(visit, c, TODAY, entry), c, TODAY);
    assert.ok('content' in again);
    assert.deepEqual(again.content.data, data);
  });
});
