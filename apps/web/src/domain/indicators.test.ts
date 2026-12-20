import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildDashboard, computeCoverage, cumulativeSeries, scopeResponses } from './indicators';
import type { ResponseRow } from './types';
import { createDemoSource } from '../demo/demoSource';
import { DEMO_NOW } from '../demo/fixtures';

const row = (id: string, targetId: string, over: Partial<ResponseRow> = {}): ResponseRow => ({
  id,
  siteId: 'site-nord',
  siteName: 'Nord',
  campaignId: 'camp',
  templateKey: 'enquete-annuelle-exploitation',
  templateVersion: '15',
  status: 'submitted',
  targetId,
  planterCode: null,
  planterName: null,
  agentName: null,
  receivedAt: '2026-12-01T10:00:00Z',
  ...over,
});

const TARGETS = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'];
const SIX_FOR_FIVE = [row('r1', 'p1'), row('r2', 'p1'), row('r3', 'p2'), row('r4', 'p3'), row('r5', 'p4'), row('r6', 'p5')];

describe('Couverture (scénario 5/8)', () => {
  it('8 ciblés, 6 finalisées pour 5 planteurs → 5/8 = 62,5 %, 6, 3 restants', () => {
    assert.deepEqual(computeCoverage(TARGETS, SIX_FOR_FIVE), {
      targetCount: 8,
      covered: 5,
      remaining: 3,
      rate: 0.625,
      finalized: 6,
      inProgress: 0,
    });
  });

  it('sans cible → couverture et restants « non renseignés » (null), compteur gardé', () => {
    const c = computeCoverage(null, SIX_FOR_FIVE);
    assert.equal(c.targetCount, null);
    assert.equal(c.rate, null);
    assert.equal(c.remaining, null);
    assert.equal(c.finalized, 6);
    assert.equal(computeCoverage([], SIX_FOR_FIVE).rate, null);
  });

  it('un renvoi (même id reçu deux fois) ne compte pas deux fois', () => {
    const c = computeCoverage(TARGETS, [...SIX_FOR_FIVE, row('r6', 'p5')]);
    assert.equal(c.finalized, 6);
    assert.equal(c.covered, 5);
  });

  it('un planteur non ciblé compte dans les finalisées, pas dans la couverture', () => {
    const c = computeCoverage(TARGETS, [...SIX_FOR_FIVE, row('r7', 'p99')]);
    assert.equal(c.finalized, 7);
    assert.equal(c.covered, 5);
  });

  it('les autres questionnaires et les brouillons ne comptent pas comme finalisés', () => {
    const c = computeCoverage(TARGETS, [
      ...SIX_FOR_FIVE,
      row('m1', 'p6', { templateKey: 'enquete-menage' }),
      row('d1', 'p7', { status: 'in_progress' }),
    ]);
    assert.equal(c.finalized, 6);
    assert.equal(c.inProgress, 1);
    assert.equal(c.covered, 5);
  });
});

describe('Courbe et périmètre', () => {
  it('jour de Douala : 23:30 UTC compte le lendemain', () => {
    const s = cumulativeSeries([row('a', 'p1', { receivedAt: '2026-12-15T22:59:00Z' }), row('b', 'p2', { receivedAt: '2026-12-15T23:30:00Z' })]);
    assert.deepEqual(s, [
      { day: '2026-12-15', cumulative: 1 },
      { day: '2026-12-16', cumulative: 2 },
    ]);
  });

  it('filtre « en cours depuis plus de 7 jours »', () => {
    const rows = [row('old', 'p1', { status: 'in_progress', receivedAt: '2026-12-01T00:00:00Z' }), row('new', 'p2', { status: 'draft', receivedAt: '2026-12-16T00:00:00Z' })];
    const out = scopeResponses(rows, { siteId: null, campaignId: null }, { status: 'en_cours', questionnaire: null, olderThanDays: 7 }, DEMO_NOW);
    assert.deepEqual(out.map((r) => r.id), ['old']);
  });

  it('tableau de bord : barres par site et cible absente du site Sud', () => {
    const d = buildDashboard({
      rows: [...SIX_FOR_FIVE, row('s1', 'q1', { siteId: 'site-sud' })],
      sites: [
        { id: 'site-nord', code: 'N', name: 'Nord' },
        { id: 'site-sud', code: 'S', name: 'Sud' },
      ],
      scope: { siteId: null, campaignId: 'camp' },
      targetsBySite: new Map([['site-nord', TARGETS]]),
      now: DEMO_NOW,
    });
    assert.deepEqual(
      d.bySite.map((b) => [b.siteId, b.covered, b.targetCount, b.finalized]),
      [
        ['site-nord', 5, 8, 6],
        ['site-sud', null, null, 1],
      ]
    );
  });
});

describe('Source de démonstration = mêmes chiffres que le serveur', () => {
  it('admin, site Nord, campagne 2026 : 5/8, 6, 3', async () => {
    const source = createDemoSource();
    await source.signIn('admin@demo.test', '');
    const d = await source.dashboard({ siteId: 'site-nord', campaignId: 'camp-2026' });
    assert.deepEqual(d.coverage, { targetCount: 8, covered: 5, remaining: 3, rate: 0.625, finalized: 6, inProgress: 1 });
    const list = await source.responses({ siteId: 'site-nord', campaignId: 'camp-2026' }, { status: 'finalisee', questionnaire: 'enquete-annuelle-exploitation', olderThanDays: null }, 0, 100);
    const exp = await source.exportResponses({ siteId: 'site-nord', campaignId: 'camp-2026' }, { status: 'finalisee', questionnaire: 'enquete-annuelle-exploitation', olderThanDays: null });
    assert.equal(list.total, 6);
    assert.equal(exp.length, 6);
    const rest = await source.remainingPlanters({ siteId: 'site-nord', campaignId: 'camp-2026' });
    assert.deepEqual(rest.map((r) => r.code), ['N-0006', 'N-0007', 'N-0008']);
  });
});
