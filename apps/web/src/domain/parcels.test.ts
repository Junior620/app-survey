import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createDemoSource } from '../demo/demoSource';
import { satelliteBasemap } from '../lib/basemap';
import { boundsOf, centerOf, matchesParcel, outlineOf, parcelsByPlanter, parseParcelMap, readGeometry, summarizeParcels } from './parcels';

const ring = [[9.94, 4.95], [9.942, 4.95], [9.942, 4.951], [9.94, 4.951], [9.94, 4.95]];
const raw = (over: Record<string, unknown> = {}) => ({
  id: 'a', code: 'P-1', name: 'Bas-fond', siteId: 's1', siteName: 'Nord', planterId: 'p1', planterCode: 'N-0001', planterName: 'Éloïse Mbarga',
  kind: 'contour', valid: true, measuredHa: 2.45, capturedAt: '2026-12-10T08:00:00+00:00', geometry: { type: 'Polygon', coordinates: [ring] }, ...over,
});

describe('Parcelles cartographiées : lecture du serveur', () => {
  it('lit une parcelle ; un tracé inutilisable devient « pas de tracé » sans casser la carte', () => {
    const [ok, broken, odd] = parseParcelMap([raw(), raw({ id: 'b', geometry: { type: 'Polygon', coordinates: 'abc' } }), raw({ id: 'c', kind: 'autre', measuredHa: null, planterName: '' })]);
    assert.equal(ok.measuredHa, 2.45);
    assert.equal(ok.geometry?.type, 'Polygon');
    assert.equal(broken.geometry, null);
    assert.equal(odd.kind, 'illisible');
    assert.equal(odd.measuredHa, null);
    assert.equal(odd.planterName, null);
    assert.deepEqual(parseParcelMap(null), []);
  });

  it('refuse les positions impossibles', () => {
    assert.equal(readGeometry({ type: 'Point', coordinates: [9.94, 95] }), null);
    assert.equal(readGeometry({ type: 'Point', coordinates: [null, 4] }), null);
    assert.equal(readGeometry({ type: 'Polygon', coordinates: [[[9, 4], [9, 5]]] }), null);
    assert.equal(readGeometry({ type: 'LineString', coordinates: ring }), null);
  });
});

describe('Parcelles cartographiées : chiffres', () => {
  const parcels = parseParcelMap([
    raw(),
    raw({ id: 'b', measuredHa: 1.05, capturedAt: '2026-12-12T09:30:00+01:00' }),
    raw({ id: 'c', planterId: 'p2', valid: false, measuredHa: 40 }),
    raw({ id: 'd', planterId: 'p3', kind: 'point', measuredHa: null, geometry: { type: 'Point', coordinates: [9.95, 4.96] } }),
    raw({ id: 'e', planterId: null, kind: 'illisible', valid: false, measuredHa: null, geometry: null }),
  ]);

  it('une parcelle = une cartographie ; la surface d’un contour invalide n’est pas additionnée', () => {
    const s = summarizeParcels(parcels);
    assert.deepEqual([s.mapped, s.contours, s.points, s.unreadable, s.planters], [5, 3, 1, 1, 3]);
    assert.equal(s.measuredHa.toFixed(2), '3.50');
    assert.equal(s.lastCapturedAt, '2026-12-12T09:30:00+01:00');
  });

  it('parcelles par planteur', () => {
    assert.deepEqual([...parcelsByPlanter(parcels)], [['p1', 2], ['p2', 1], ['p3', 1]]);
  });

  it('aucune parcelle', () => {
    assert.deepEqual(summarizeParcels([]), { mapped: 0, contours: 0, points: 0, unreadable: 0, measuredHa: 0, planters: 0, lastCapturedAt: null });
    assert.equal(boundsOf([]), null);
  });

  it('recherche par planteur ou par parcelle, sans accents', () => {
    assert.ok(matchesParcel(parcels[0], 'eloise'));
    assert.ok(matchesParcel(parcels[0], 'p-1'));
    assert.ok(!matchesParcel(parcels[0], 'atangana'));
  });
});

describe('Parcelles cartographiées : dessin', () => {
  it('passe de longitude, latitude (GeoJSON) à latitude, longitude (Leaflet)', () => {
    const g = readGeometry(raw().geometry)!;
    assert.deepEqual(outlineOf(g)[0][0][0], [4.95, 9.94]);
    assert.deepEqual(boundsOf([g]), [[4.95, 9.94], [4.951, 9.942]]);
    assert.deepEqual(centerOf({ type: 'Point', coordinates: [9.95, 4.96] }), [4.96, 9.95]);
    assert.equal(outlineOf(readGeometry({ type: 'MultiPolygon', coordinates: [[ring], [ring]] })!).length, 2);
  });

  it('fond satellite : celui du téléphone par défaut, crédit obligatoire, fournisseur remplaçable', () => {
    assert.match(satelliteBasemap().tiles, /World_Imagery/);
    assert.match(satelliteBasemap().attribution, /Esri/);
    assert.equal(satelliteBasemap({ tiles: ' https://x.test/{z}/{x}/{y}.jpg ', attribution: '© X' }).attribution, '© X');
    assert.equal(satelliteBasemap({ tiles: ' https://x.test/{z}/{x}/{y}.jpg ' }).tiles, 'https://x.test/{z}/{x}/{y}.jpg');
  });
});

describe('Parcelles cartographiées : jeu de démonstration', () => {
  it('même nombre que les contrôles, filtre par site, tracés seulement sur demande', async () => {
    const source = createDemoSource();
    await source.signIn('admin@demo.test', '');
    const all = await source.parcelMap(null, true);
    assert.equal(all.length, (await source.mappingQualityReport()).plotsMapped);
    assert.ok(all.every((p) => p.geometry));
    const nord = await source.parcelMap('site-nord', false);
    assert.ok(nord.length < all.length && nord.every((p) => p.siteId === 'site-nord' && p.geometry === null));
  });
});
