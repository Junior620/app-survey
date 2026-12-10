import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  activityAction,
  activityDay,
  activitySummary,
  formatActivityTime,
  parseActivityRow,
  plainTitle,
} from './activityLabels';

describe('journal des opérations', () => {
  it('nomme l’opération en français, au bon genre', () => {
    assert.equal(activityAction('planteur', 'create'), 'Planteur créé');
    assert.equal(activityAction('parcelle', 'update'), 'Parcelle modifiée');
    assert.equal(activityAction('survey_response', 'create'), 'Enquête commencée');
    assert.equal(activityAction('survey_response', 'update'), 'Enquête modifiée');
    assert.equal(activityAction('survey_consent', 'create'), 'Consentement créé');
    assert.equal(activityAction('geometry_version', 'create'), 'Parcelle cartographiée (GPS)');
    assert.equal(activityAction('inconnu', 'create'), 'inconnu — créé');
  });

  it('résume avec le planteur, le questionnaire et l’état', () => {
    assert.equal(activitySummary('planteur', { nom: 'MBARGA', prenoms: 'Jean', code: 'NKG-001' }), 'MBARGA Jean (NKG-001)');
    assert.equal(
      activitySummary('survey_response', {}, { questionnaireTitle: '{"fr":"Ménage","en":"Household"}', planterName: 'MBARGA Jean', businessStatus: 'submitted' }),
      'Ménage — MBARGA Jean — terminée'
    );
    assert.equal(activitySummary('survey_response', {}, { questionnaireTitle: 'Annuelle', businessStatus: 'draft' }), 'Annuelle');
    assert.equal(activitySummary('survey_consent', { status: 'declined' }, { planterName: 'Awa' }), 'Awa — refusé');
    assert.equal(activitySummary('parcelle', { code: 'NKG-001-P1' }, { planterName: 'Awa' }), 'NKG-001-P1 — Awa');
  });

  it('lit un titre simple ou traduit', () => {
    assert.equal(plainTitle('Ménage'), 'Ménage');
    assert.equal(plainTitle('{"en":"Household"}'), 'Household');
    assert.equal(plainTitle(null), '');
  });

  it('affiche le jour et l’heure du téléphone', () => {
    const iso = new Date(2026, 11, 10, 14, 5).toISOString();
    assert.match(formatActivityTime(iso), / à 14 h 05$/);
    assert.equal(activityDay(iso), '2026-12-10');
    assert.equal(formatActivityTime('pas une date'), 'pas une date');
  });

  it('lit une ligne du serveur', () => {
    const line = parseActivityRow({ id: 'o1', account_id: 'a1', agent_name: 'Paul', entity_type: 'planteur', entity_id: 'p1', operation: 'create', summary: 'X', occurred_at: '2026-12-10T13:05:00Z' });
    assert.deepEqual(line, { id: 'o1', accountId: 'a1', agentName: 'Paul', entityType: 'planteur', entityId: 'p1', operation: 'create', summary: 'X', occurredAt: '2026-12-10T13:05:00Z' });
  });
});
