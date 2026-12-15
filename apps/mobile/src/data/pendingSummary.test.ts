import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { groupOutboxRows, pendingTitle, summarizePending, type PendingRecord } from './pendingSummary';

const rec = (entityType: string, status: string | null = null, operation = 'create'): PendingRecord => ({
  entityType,
  entityId: Math.random().toString(36),
  operation,
  firstAt: '2026-12-14T08:00:00Z',
  lastAt: '2026-12-14T08:00:00Z',
  rowCount: 1,
  lastError: null,
  name: null,
  status,
});

describe('rapport du travail en attente', () => {
  it('reads as a short day report, grouped by action and theme', () => {
    const report = summarizePending([
      rec('planteur'),
      rec('parcelle'),
      rec('parcelle'),
      rec('geometry_version'),
      rec('geometry_version'),
      rec('geometry_version'),
      { ...rec('seance', 'closed', 'update'), topic: 'Taille' },
      { ...rec('seance', 'closed'), topic: 'Taille' },
      { ...rec('seance', 'closed'), topic: 'Compostage' },
      { ...rec('survey_response', 'submitted'), topic: 'Enquête ménage' },
      rec('survey_response', 'in_progress'),
      rec('participation'),
      rec('survey_consent'),
      rec('attachment'),
      rec('unknown_thing'),
    ]);
    assert.deepEqual(
      report.map((c) => c.label),
      [
        '1 planteur créé',
        '2 parcelles ajoutées',
        '3 cartographies effectuées',
        '1 formation effectuée sur le thème « Compostage »',
        '2 formations effectuées sur le thème « Taille »',
        '1 enquête terminée : Enquête ménage',
        '1 enquête en cours',
      ]
    );
  });

  it('tells a change apart from a creation', () => {
    assert.deepEqual(
      summarizePending([rec('planteur', null, 'update'), rec('map_feature')]).map((c) => c.label),
      ['1 planteur modifié', '1 infrastructure ajoutée']
    );
  });

  it('merges the many saves of one survey into a single record', () => {
    const grouped = groupOutboxRows([
      { entity_type: 'survey_response', entity_id: 'a', operation: 'create', created_at: '2026-12-14T08:00:00Z', last_error: null },
      { entity_type: 'survey_response', entity_id: 'a', operation: 'update', created_at: '2026-12-14T08:05:00Z', last_error: null },
      { entity_type: 'planteur', entity_id: 'p', operation: 'create', created_at: '2026-12-14T07:00:00Z', last_error: null },
    ]);
    assert.equal(grouped.length, 2);
    assert.equal(grouped[0]!.entityId, 'a');
    assert.equal(grouped[0]!.operation, 'create');
    assert.equal(grouped[0]!.rowCount, 2);
    assert.equal(grouped[0]!.lastAt, '2026-12-14T08:05:00Z');
  });

  it('names the action in plain French', () => {
    assert.equal(pendingTitle({ entityType: 'survey_response', operation: 'update', status: 'submitted' }), 'Enquête terminée');
    assert.equal(pendingTitle({ entityType: 'seance', operation: 'update', status: 'closed' }), 'Séance enregistrée');
    assert.equal(pendingTitle({ entityType: 'planteur', operation: 'create', status: null }), 'Planteur créé');
  });
});
