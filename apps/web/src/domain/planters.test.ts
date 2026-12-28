import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fetchAllResponses, loadPlanterRows } from '../data/planterRows';
import { createDemoSource } from '../demo/demoSource';
import { ANNUAL_TEMPLATE_KEY } from './indicators';
import { buildPlanterRows, inView, matchesSearch, PLANTER_VIEWS, progressBySite, summarizePlanters, withParcels, type PlanterRow } from './planters';
import type { ResponseFilters, ResponseRow, Scope } from './types';

const row = (id: string, targetId: string | null, over: Partial<ResponseRow> = {}): ResponseRow => ({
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

  it('vues de la liste : restants = en cours + pas commencées', () => {
    const ids = (view: (typeof PLANTER_VIEWS)[number]) => rows.filter((r) => inView(r, view)).map((r) => r.id);
    assert.deepEqual(ids('tous'), ['p1', 'p2', 'p3']);
    assert.deepEqual(ids('finalisee'), ['p1']);
    assert.deepEqual(ids('restants'), ['p2', 'p3']);
    assert.deepEqual(ids('en_cours'), ['p2']);
    assert.deepEqual(ids('aucune'), ['p3']);
  });

  it('recherche par code ou nom, sans accents ni majuscules', () => {
    assert.ok(matchesSearch(rows[0], 'eloise'));
    assert.ok(matchesSearch(rows[1], 'n-0002'));
    assert.ok(!matchesSearch(rows[2], 'paul'));
  });
});

describe('Planteurs : chiffres clés', () => {
  it('compte des planteurs, pas des enquêtes : deux enquêtes finalisées pour un planteur = 1', () => {
    const rows = buildPlanterRows([site], [row('r1', 'p1'), row('r2', 'p1'), row('r3', 'p2', { status: 'in_progress' })]);
    const s = summarizePlanters(rows);
    assert.deepEqual(s, { total: 3, finalized: 1, remaining: 2, inProgress: 1, rate: 1 / 3, withoutParcel: null });
    assert.equal(s.finalized + s.remaining, s.total);
  });

  it('une enquête d’un planteur absent de la liste (archivé, non lié) ne fausse pas les chiffres', () => {
    const s = summarizePlanters(buildPlanterRows([site], [row('r1', 'p-archive'), row('r2', null)]));
    assert.equal(s.finalized, 0);
    assert.equal(s.remaining, 3);
  });

  it('aucun planteur : pas de pourcentage inventé', () => {
    assert.deepEqual(summarizePlanters([]), { total: 0, finalized: 0, remaining: 0, inProgress: 0, rate: null, withoutParcel: 0 });
  });

  it('planteurs sans parcelle cartographiée ; inconnu tant que le serveur ne répond pas', () => {
    const rows = buildPlanterRows([site], []);
    const known = withParcels(rows, new Map([['p1', 2], ['p-autre-site', 1]]));
    assert.deepEqual(known.map((r) => r.parcels), [2, 0, 0]);
    assert.equal(summarizePlanters(known).withoutParcel, 2);
    assert.equal(summarizePlanters(withParcels(rows, null)).withoutParcel, null);
  });

  it('avancement par site, un site sans planteur reste affiché', () => {
    const rows = buildPlanterRows([site], [row('r1', 'p1')]);
    const bars = progressBySite([{ id: 's1', code: 'A', name: 'Site 1' }, { id: 's2', code: 'B', name: 'Site 2' }], rows);
    assert.deepEqual(bars.map((b) => [b.siteId, b.finalized, b.total, b.rate]), [['s1', 1, 3, 1 / 3], ['s2', 0, 0, null]]);
  });
});

describe('Lecture de toutes les enquêtes, au-delà d’une page', () => {
  const scope: Scope = { siteId: null, campaignId: 'camp' };
  const filters: ResponseFilters = { status: 'toutes', questionnaire: ANNUAL_TEMPLATE_KEY, olderThanDays: null };
  const many = Array.from({ length: 1201 }, (_, i) => row(`r${i}`, `p${i}`));

  it('1 201 enquêtes par pages de 500 : 3 appels, aucune perdue', async () => {
    const pages: number[] = [];
    const rows = await fetchAllResponses(
      {
        async responses(_s, _f, page, size) {
          pages.push(page);
          return { rows: many.slice(page * size, (page + 1) * size), total: many.length };
        },
      },
      scope,
      filters
    );
    assert.deepEqual(pages, [0, 1, 2]);
    assert.equal(new Set(rows.map((r) => r.id)).size, 1201);
  });

  it('une enquête renvoyée pendant la lecture : relue une fois, aucun doublon', async () => {
    let calls = 0;
    const data = many.slice(0, 6);
    const rows = await fetchAllResponses(
      {
        async responses(_s, _f, page, size) {
          calls += 1;
          // First reading: the last response jumped to the top after page 0 was read.
          const list = calls > 1 && calls <= 3 ? [data[5], ...data.slice(0, 5)] : data;
          return { rows: list.slice(page * size, (page + 1) * size), total: 6 };
        },
      },
      scope,
      filters,
      2
    );
    assert.equal(calls, 6);
    assert.deepEqual(rows.map((r) => r.id).sort(), data.map((r) => r.id).sort());
  });

  it('plus de 1 000 planteurs : les chiffres restent justes', async () => {
    const candidates = Array.from({ length: 1500 }, (_, i) => ({ id: `p${i}`, code: `N-${i}`, name: `P ${i}`, targeted: false }));
    const rows: PlanterRow[] = await loadPlanterRows(
      {
        targetCandidates: async () => candidates,
        responses: async (_s, _f, page, size) => ({ rows: many.slice(page * size, (page + 1) * size), total: many.length }),
      },
      [{ id: 's1', code: 'A', name: 'Site 1' }],
      scope
    );
    const s = summarizePlanters(rows);
    assert.deepEqual([s.total, s.finalized, s.remaining], [1500, 1201, 299]);
  });
});

describe('Planteurs : jeu de démonstration', () => {
  it('Site Nord : 9 planteurs, 5 finalisés (6 enquêtes), 4 restants ; la campagne choisie compte', async () => {
    const source = createDemoSource();
    await source.signIn('admin@demo.test', '');
    const nord = [{ id: 'site-nord', code: 'DN', name: 'Nord' }];
    const s = summarizePlanters(await loadPlanterRows(source, nord, { siteId: 'site-nord', campaignId: 'camp-2026' }));
    assert.deepEqual([s.total, s.finalized, s.remaining], [9, 5, 4]);
    const before = summarizePlanters(await loadPlanterRows(source, nord, { siteId: 'site-nord', campaignId: 'camp-sans-enquete' }));
    assert.deepEqual([before.total, before.finalized, before.remaining], [9, 0, 9]);
  });
});
