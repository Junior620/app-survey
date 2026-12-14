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
  it('counts each record once, by category, with French plurals', () => {
    const report = summarizePending([
      rec('survey_response', 'submitted'),
      rec('survey_response', 'submitted'),
      rec('survey_response', 'in_progress'),
      rec('formation'),
      rec('planteur'),
      rec('unknown_thing'),
    ]);
    assert.deepEqual(
      report.map((c) => c.label),
      ['2 enquêtes terminées', '1 enquête en cours', '1 formation', '1 planteur', '1 autre élément']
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
