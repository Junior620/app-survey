import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseParcelMap, verticesOf } from '../domain/parcels';
import { exportName, parcelPointsCsv, parcelsGeoJson } from './parcelExport';

const ring = [[9.94, 4.95], [9.942, 4.95], [9.942, 4.951], [9.94, 4.95]];
const hole = [[9.9405, 4.9501], [9.9406, 4.9501], [9.9406, 4.9502], [9.9405, 4.9501]];
const raw = (over: Record<string, unknown> = {}) => ({
  id: 'a', code: 'NKG-0001-P1', name: 'P1', siteId: 's1', siteName: 'Nkondjock', planterId: 'p1', planterCode: 'NKG-0001', planterName: 'Éloïse Mbarga',
  kind: 'contour', valid: true, measuredHa: 2.45, capturedAt: '2026-12-10T08:00:00+00:00', geometry: { type: 'Polygon', coordinates: [ring] }, ...over,
});
const parcels = parseParcelMap([
  raw(),
  raw({ id: 'b', valid: false, measuredHa: 40, planterName: '=1+1' }),
  raw({ id: 'c', kind: 'point', measuredHa: null, geometry: { type: 'Point', coordinates: [-9.5, 4.96] } }),
  raw({ id: 'd', kind: 'illisible', geometry: null }),
]);

describe('Export des parcelles', () => {
  it('GeoJSON : longitude d’abord, tracé fermé, relevé illisible absent', () => {
    const g = JSON.parse(parcelsGeoJson(parcels));
    assert.equal(g.type, 'FeatureCollection');
    assert.deepEqual(g.features.map((f: { id: string }) => f.id), ['a', 'b', 'c']);
    assert.deepEqual(g.features[0].geometry, { type: 'Polygon', coordinates: [ring] });
    assert.deepEqual([g.features[0].properties.code_parcelle, g.features[0].properties.planteur, g.features[0].properties.surface_ha], ['NKG-0001-P1', 'Éloïse Mbarga', 2.45]);
    assert.deepEqual([g.features[1].properties.contour_valide, g.features[1].properties.surface_ha], [false, null]);
    assert.deepEqual([g.features[2].geometry.type, g.features[2].properties.contour_valide], ['Point', null]);
    assert.deepEqual(JSON.parse(parcelsGeoJson([])), { type: 'FeatureCollection', features: [] });
  });

  it('points : le dernier, égal au premier, n’est pas répété ; trous et tracés séparés', () => {
    const [one] = verticesOf({ type: 'Polygon', coordinates: [ring as [number, number][]] });
    assert.deepEqual(one, { hole: false, points: [[4.95, 9.94], [4.95, 9.942], [4.951, 9.942]] });
    const many = verticesOf({ type: 'MultiPolygon', coordinates: [[ring, hole], [ring]] as [number, number][][][] });
    assert.deepEqual(many.map((t) => [t.hole, t.points.length]), [[false, 3], [true, 3], [false, 3]]);
  });

  it('tableur : une ligne par point, nombres négatifs intacts, formule neutralisée', () => {
    const lines = parcelPointsCsv(parcels).trim().split('\r\n');
    assert.equal(lines.length, 1 + 3 + 3 + 1);
    assert.ok(lines[1]!.includes(';Contour;1;1;4.950000;9.940000;'));
    assert.ok(lines[4]!.includes("'=1+1"));
    assert.ok(lines[7]!.includes(';Point GPS;1;1;4.960000;-9.500000;'));
  });

  it('nom de fichier sans accent ni espace', () => {
    assert.equal(exportName('Site Édéa / 1', 'geojson', '2026-12-29'), 'parcelles-Site-Edea-1-2026-12-29.geojson');
    assert.equal(exportName(null, 'csv', '2026-12-29'), 'parcelles-2026-12-29.csv');
  });
});
