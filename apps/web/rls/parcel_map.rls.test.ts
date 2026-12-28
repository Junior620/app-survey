/**
 * Mapped plots of the portal (migration 027), on the LOCAL test database (see db.ts).
 *   npm run test:rls
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { asOwner, asUser, prepareDatabase, type AsUser } from './db';
import { PROFILES } from '../src/demo/fixtures';

const id = (email: string) => PROFILES.find((p) => p.email === email)!.id;
const ADMIN = id('admin@demo.test');
const AGENT_N = id('agent.nord@demo.test');
const AUDITOR = id('auditeur@demo.test');
const OTHER_ADMIN = id('admin@autre.test');

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const map = async (q: AsUser, site: string | null = null, outlines = true): Promise<Json[]> => {
  const rows = await q<{ v: Json[] }>('select public.web_parcel_map($1, $2) as v', [site, outlines]);
  return rows[0].v;
};

/** A square of about `side` degrees, as a phone sends it. */
const contour = (lng: number, lat: number, side: number) => ({
  type: 'Feature',
  geometry: { type: 'Polygon', coordinates: [[[lng, lat], [lng + side, lat], [lng + side, lat + side], [lng, lat + side], [lng, lat]]] },
  properties: {},
});
const point = (lng: number, lat: number) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] }, properties: {} });

const cleanUp = async () => {
  await asOwner(`delete from public.geometry_versions_remote where id like 't7-%'`);
  await asOwner(`delete from public.parcelles where id like 't7-%'`);
};

const plot = (pid: string, coop: string, site: string, planter: string, status = 'active') =>
  asOwner(
    `insert into public.parcelles (id, account_id, cooperative_id, site_id, planteur_id, payload, status)
     values ($1, $2, $3, $4, $5, jsonb_build_object('code', upper($1), 'name', 'Parcelle', 'superficieDeclareeHa', 7), $6)`,
    [pid, ADMIN, coop, site, planter, status]
  );
const capture = (gid: string, coop: string, site: string, pid: string, geojson: unknown, createdAt: string, status = 'active') =>
  asOwner(
    `insert into public.geometry_versions_remote (id, account_id, cooperative_id, site_id, parcelle_id, payload, status, created_at)
     values ($1, $2, $3, $4, $5, jsonb_build_object('geojson', $6::jsonb), $7, $8)`,
    [gid, ADMIN, coop, site, pid, JSON.stringify(geojson), status, createdAt]
  );

before(async () => {
  await prepareDatabase();
  await cleanUp();
  await plot('t7-a', 'coop-demo', 'site-nord', 'pl-n-1');
  await plot('t7-b', 'coop-demo', 'site-nord', 'pl-n-2');
  await plot('t7-c', 'coop-demo', 'site-sud', 'pl-s-1');
  await plot('t7-sans-releve', 'coop-demo', 'site-nord', 'pl-n-3');
  await plot('t7-archivee', 'coop-demo', 'site-nord', 'pl-n-4', 'archived');
  await plot('t7-autre', 'coop-autre', 'site-autre', 'pl-x-1');
  // Plot A captured twice: only the latest counts. A later capture, removed since, must not come back.
  await capture('t7-g1', 'coop-demo', 'site-nord', 't7-a', contour(9.94, 4.95, 0.002), '2026-12-01T08:00:00Z');
  await capture('t7-g2', 'coop-demo', 'site-nord', 't7-a', contour(9.94, 4.95, 0.001), '2026-12-10T08:00:00Z');
  await capture('t7-g3', 'coop-demo', 'site-nord', 't7-a', contour(9.94, 4.95, 0.005), '2026-12-11T08:00:00Z', 'archived');
  await capture('t7-g4', 'coop-demo', 'site-nord', 't7-b', point(9.95, 4.96), '2026-12-05T08:00:00Z');
  await capture('t7-g5', 'coop-demo', 'site-sud', 't7-c', { type: 'Feature', geometry: { type: 'Polygon', coordinates: 'abc' } }, '2026-12-06T08:00:00Z');
  await capture('t7-g6', 'coop-demo', 'site-nord', 't7-archivee', contour(9.96, 4.95, 0.001), '2026-12-07T08:00:00Z');
  await capture('t7-g7', 'coop-autre', 'site-autre', 't7-autre', contour(9.97, 4.95, 0.001), '2026-12-08T08:00:00Z');
});

after(cleanUp);

describe('Carte des parcelles (027)', () => {
  it('le dernier relevé de chaque parcelle active, sans les autres coopératives', async () => {
    const rows = (await asUser(ADMIN, (q) => map(q))).filter((r) => r.id.startsWith('t7-'));
    assert.deepEqual(rows.map((r) => [r.id, r.kind]), [['t7-a', 'contour'], ['t7-b', 'point'], ['t7-c', 'illisible']]);
    const a = rows[0];
    assert.equal(new Date(a.capturedAt).toISOString(), '2026-12-10T08:00:00.000Z');
    // 0.001° x 0.001° near the equator: about 111 m x 110.6 m.
    assert.ok(a.measuredHa > 1.2 && a.measuredHa < 1.25, String(a.measuredHa));
    assert.equal(a.geometry.type, 'Polygon');
    assert.equal(a.valid, true);
    assert.equal(a.planterId, 'pl-n-1');
    assert.equal(a.planterCode, 'N-0001');
    assert.equal(a.planterName, 'PLANTEURN Fictif 1');
    assert.equal(a.siteName, 'Site Démo Nord');
  });

  it('un point n’a pas de surface mesurée ; un relevé illisible n’a pas de tracé', async () => {
    const rows = await asUser(ADMIN, (q) => map(q));
    const b = rows.find((r) => r.id === 't7-b')!;
    assert.equal(b.measuredHa, null);
    assert.deepEqual(b.geometry.coordinates, [9.95, 4.96]);
    const c = rows.find((r) => r.id === 't7-c')!;
    assert.equal(c.geometry, null);
    assert.equal(c.valid, false);
  });

  it('même nombre de parcelles que les contrôles de cartographie', async () => {
    await asUser(ADMIN, async (q) => {
      const report = (await q<{ v: Json }>('select public.mapping_quality_report() as v'))[0].v;
      assert.equal((await map(q)).length, report.plots_mapped);
    });
  });

  it('filtre par site, et liste légère sans les tracés', async () => {
    const nord = await asUser(ADMIN, (q) => map(q, 'site-nord', false));
    assert.deepEqual(nord.filter((r) => r.id.startsWith('t7-')).map((r) => r.id), ['t7-a', 't7-b']);
    assert.ok(nord.every((r) => r.geometry === null));
  });

  it('jamais de téléphone, de CNI ni de surface déclarée', async () => {
    const text = JSON.stringify(await asUser(ADMIN, (q) => map(q)));
    assert.ok(!/\+237|CNI-TEST|declar/i.test(text));
  });

  it('refusé aux autres rôles et pour le site d’une autre coopérative', async () => {
    // « Durabilité et traçabilité » reads the map since migration 028: durability_access.rls.test.ts.
    for (const user of [AGENT_N, AUDITOR]) await assert.rejects(() => asUser(user, (q) => map(q)), /web_forbidden/);
    await assert.rejects(() => asUser(ADMIN, (q) => map(q, 'site-autre')), /web_forbidden/);
    const other = await asUser(OTHER_ADMIN, (q) => map(q));
    assert.deepEqual(other.filter((r) => r.id.startsWith('t7-')).map((r) => r.id), ['t7-autre']);
  });
});
