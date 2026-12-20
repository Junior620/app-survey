import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createDemoSource } from '../demo/demoSource';
import { ANNUAL_TEMPLATE_KEY } from './indicators';
import { buildPlanterRows, inTab, matchesSearch, summarizePlanters, targetChanges } from './planters';
import type { ResponseRow } from './types';

const row = (id: string, targetId: string, over: Partial<ResponseRow> = {}): ResponseRow => ({
  id,
  siteId: 's1',
  siteName: 'Site 1',
  campaignId: 'camp',
  templateKey: ANNUAL_TEMPLATE_KEY,
  templateVersion: '15',
  status: 'submitted',
  targetId,
  planterCode: null,
  planterName: null,
  agentName: 'Agent',
  receivedAt: '2026-12-01T10:00:00Z',
  ...over,
});

const site = {
  siteId: 's1',
  siteName: 'Site 1',
  candidates: [
    { id: 'p1', code: 'N-0001', name: 'Éloïse Mbarga', targeted: true },
    { id: 'p2', code: 'N-0002', name: 'Paul Atangana', targeted: true },
    { id: 'p3', code: 'N-0003', name: 'Rose Ndzi', targeted: false },
  ],
};

describe('Planteurs : état de l’enquête annuelle', () => {
  const rows = buildPlanterRows(
    [site],
    [
      row('r1', 'p1', { status: 'in_progress', receivedAt: '2026-12-05T10:00:00Z' }),
      row('r2', 'p1', { receivedAt: '2026-12-02T10:00:00Z' }),
      row('r3', 'p2', { status: 'draft' }),
      row('r4', 'p3', { templateKey: 'enquete-menage' }),
    ]
  );

  it('une enquête finalisée suffit, et on ouvre la finalisée même si un brouillon est plus récent', () => {
    assert.equal(rows[0].annual, 'finalisee');
    assert.equal(rows[0].openResponseId, 'r2');
    assert.equal(rows[0].lastReceivedAt, '2026-12-05T10:00:00Z');
  });

  it('un brouillon seul donne « en cours », un autre questionnaire ne compte pas', () => {
    assert.equal(rows[1].annual, 'en_cours');
    assert.equal(rows[2].annual, 'aucune');
    assert.equal(rows[2].openResponseId, null);
  });

  it('compteurs et onglets', () => {
    assert.deepEqual(summarizePlanters(rows), { total: 3, targeted: 2, finalized: 1, remaining: 1 });
    assert.deepEqual(rows.filter((r) => inTab(r, 'restants')).map((r) => r.id), ['p2']);
    assert.deepEqual(rows.filter((r) => inTab(r, 'hors-cible')).map((r) => r.id), ['p3']);
  });

  it('recherche par code ou nom, sans accents ni majuscules', () => {
    assert.ok(matchesSearch(rows[0], 'eloise'));
    assert.ok(matchesSearch(rows[1], 'n-0002'));
    assert.ok(!matchesSearch(rows[2], 'paul'));
  });

  it('ajouter ou retirer de la cible ne change que les sites touchés', () => {
    assert.deepEqual([...targetChanges(rows, new Set(['p3']), true)], [['s1', ['p1', 'p2', 'p3']]]);
    assert.deepEqual([...targetChanges(rows, new Set(['p1']), false)], [['s1', ['p2']]]);
    assert.equal(targetChanges(rows, new Set(['p1']), true).size, 0);
  });
});

describe('Planteurs : scénario de démonstration 5/8', () => {
  it('Site Nord : 9 planteurs, 8 ciblés, 5 finalisés, 3 restants', async () => {
    const source = createDemoSource();
    await source.signIn('admin@demo.test', '');
    const candidates = await source.targetCandidates('camp-2026', 'site-nord');
    const responses = await source.exportResponses({ siteId: 'site-nord', campaignId: 'camp-2026' }, { status: 'toutes', questionnaire: ANNUAL_TEMPLATE_KEY, olderThanDays: null });
    const rows = buildPlanterRows([{ siteId: 'site-nord', siteName: 'Nord', candidates }], responses);
    assert.deepEqual(summarizePlanters(rows), { total: 9, targeted: 8, finalized: 5, remaining: 3 });
  });
});
