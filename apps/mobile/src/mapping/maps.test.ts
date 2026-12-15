import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  PLAN_BASEMAP,
  boundsAreaKm2,
  boundsOf,
  circleRing,
  fitMaxZoom,
  latToTileY,
  lngToTileX,
  mbtilesBasemap,
  parseMbtilesBounds,
  rasterStyle,
  satelliteBasemap,
  tileCount,
} from './basemaps';
import { escapeXml, exportFileName, toCsv, toGeoJson, toGpx, toKml, type ExportPlot, type ExportPoi } from './geoExport';
import { distanceM, evaluateCapture, type LngLat, type Vertex } from './geometry';
import { INFRASTRUCTURE_TYPES, isShownOnMap, mapFeatureTypeInfo } from './mapFeatures';

describe('basemaps', () => {
  it('uses the configured satellite tiles, else the default', () => {
    assert.match(satelliteBasemap().tiles![0]!, /World_Imagery/);
    const custom = satelliteBasemap({ tiles: ' https://x.test/{z}/{x}/{y}.jpg ', attribution: 'X' });
    assert.deepEqual(custom.tiles, ['https://x.test/{z}/{x}/{y}.jpg']);
    assert.equal(custom.attribution, 'X');
  });

  it('offers the street plan for download (the only built-in basemap)', () => {
    assert.equal(PLAN_BASEMAP.offlineAllowed, true);
  });

  it('builds a raster style, with a mbtiles URL for an imported file', () => {
    const b = mbtilesBasemap({
      id: 'abc',
      name: 'Site A',
      path: '/data/user/0/app/files/maps/abc.mbtiles',
      format: 'jpg',
      bounds: null,
      minzoom: 12,
      maxzoom: 18,
      sizeBytes: null,
      importedAt: '2026-12-01T00:00:00Z',
    });
    assert.equal(b.url, 'mbtiles:///data/user/0/app/files/maps/abc.mbtiles');
    const style = rasterStyle(b) as { sources: { basemap: Record<string, unknown> } };
    assert.equal(style.sources.basemap.url, b.url);
    assert.equal(style.sources.basemap.tiles, undefined);
    assert.equal(style.sources.basemap.maxzoom, 18);
  });

  it('computes Web Mercator tiles', () => {
    assert.equal(lngToTileX(-180, 1), 0);
    assert.equal(lngToTileX(179.99, 1), 1);
    assert.equal(latToTileY(80, 1), 0);
    assert.equal(latToTileY(-80, 1), 1);
    assert.equal(tileCount([-180, -85, 180, 85], 0, 1), 1 + 4);
  });

  it('keeps a download under the tile limit by lowering the max zoom', () => {
    // About 30 x 30 km: too many tiles at zoom 18.
    const b: [number, number, number, number] = [-5.5, 6.8, -5.23, 7.07];
    const full = tileCount(b, 10, 18);
    assert.ok(full > 30_000);
    const z = fitMaxZoom(b, 10, 18);
    assert.ok(z != null && z < 18);
    assert.ok(tileCount(b, 10, z!) <= 30_000);
    assert.equal(fitMaxZoom([-180, -85, 180, 85], 10, 12, 100), null);
  });

  it('widens bounds by a margin in metres', () => {
    assert.equal(boundsOf([]), null);
    const b = boundsOf([[-5, 7], [-4.99, 7.01]], 100)!;
    assert.ok(b[0] < -5 && b[2] > -4.99 && b[1] < 7 && b[3] > 7.01);
    assert.ok(Math.abs(boundsAreaKm2([-5, 7, -4.99, 7.01]) - 1.22) < 0.05);
  });

  it('draws an accuracy circle of the right radius', () => {
    const c: LngLat = [-5.3, 6.9];
    const ring = circleRing(c, 10);
    assert.deepEqual(ring[0], ring[ring.length - 1]);
    for (const p of ring) assert.ok(Math.abs(distanceM(c, p) - 10) < 0.2);
  });

  it('reads MBTiles bounds metadata', () => {
    assert.deepEqual(parseMbtilesBounds('-5.5,6.8,-5.4,6.9'), [-5.5, 6.8, -5.4, 6.9]);
    assert.equal(parseMbtilesBounds('1,2,3'), null);
    assert.equal(parseMbtilesBounds('5,6,4,7'), null);
    assert.equal(parseMbtilesBounds(null), null);
  });
});

describe('drawn contours', () => {
  const square: LngLat[] = [
    [-5.3, 6.9],
    [-5.299, 6.9],
    [-5.299, 6.901],
    [-5.3, 6.901],
  ];
  const drawn: Vertex[] = square.map((position) => ({ position, accuracy: null, edited: true }));

  it('accepts a contour drawn on the map, flagged for the validator', () => {
    const ev = evaluateCapture({ mode: 'drawn_contour', vertices: drawn }, null);
    assert.equal(ev.ready, true);
    assert.equal(ev.accuracyM, null);
    assert.deepEqual(
      ev.issues.map((i) => [i.code, i.severity]),
      [['drawn_on_map', 'warning']]
    );
  });

  it('ignores the accuracy of vertices moved by hand on a walked contour', () => {
    const vertices: Vertex[] = square.map((position, i) =>
      i === 2 ? { position, accuracy: null, edited: true } : { position, accuracy: 4 }
    );
    const ev = evaluateCapture({ mode: 'walked_contour', vertices }, null);
    assert.equal(ev.ready, true);
    assert.equal(ev.accuracyM, 4);
    assert.ok(ev.issues.some((i) => i.code === 'drawn_on_map' && i.severity === 'warning'));
    assert.ok(!ev.issues.some((i) => i.code === 'accuracy_unknown'));
  });
});

describe('geo export', () => {
  const base: Omit<ExportPlot, 'id' | 'code' | 'feature'> = {
    name: 'Champ',
    planteurId: 'pl1',
    planteurName: 'Awa <Koné> & fils',
    siteId: 's1',
    mappingStatus: 'validated',
    superficieDeclareeHa: 2,
    superficieMesureeHa: 1.9,
    geometryMode: 'walked_contour',
    accuracyM: 4,
    capturedAt: '2026-11-30T10:00:00Z',
  };
  const plots: ExportPlot[] = [
    {
      ...base,
      id: 'p1',
      code: 'P-001',
      feature: {
        type: 'Feature',
        geometry: {
          type: 'Polygon',
          coordinates: [[[-5.30000012, 6.9], [-5.299, 6.9], [-5.299, 6.901], [-5.3, 6.901]]],
        },
        properties: {},
      },
    },
    {
      ...base,
      id: 'p2',
      code: 'P-002',
      feature: { type: 'Feature', geometry: { type: 'Point', coordinates: [-5.2, 6.8] }, properties: {} },
    },
    { ...base, id: 'p3', code: 'P-003', feature: null },
  ];

  it('writes a GeoJSON collection of mapped plots, rings closed, 6 decimals', () => {
    const fc = JSON.parse(toGeoJson(plots, { generatedAt: '2026-12-01' }));
    assert.equal(fc.type, 'FeatureCollection');
    assert.equal(fc.features.length, 2);
    const ring = fc.features[0].geometry.coordinates[0];
    assert.deepEqual(ring[0], [-5.3, 6.9]);
    assert.deepEqual(ring[0], ring[ring.length - 1]);
    assert.equal(fc.features[0].properties.plot_code, 'P-001');
    assert.equal(fc.features[1].geometry.type, 'Point');
  });

  it('writes valid KML with escaped text', () => {
    const kml = toKml(plots, { generatedAt: '2026-12-01', title: 'Site & co' });
    assert.match(kml, /^<\?xml/);
    assert.equal((kml.match(/<Placemark>/g) ?? []).length, 2);
    assert.match(kml, /Awa &lt;Koné&gt; &amp; fils/);
    assert.match(kml, /<name>Site &amp; co<\/name>/);
    assert.match(kml, /-5\.3,6\.9,0 -5\.299,6\.9,0/);
    assert.equal(escapeXml(`"'`), '&quot;&apos;');
  });

  const pois: ExportPoi[] = [
    {
      id: 'f1',
      featureType: 'point_eau',
      typeLabel: 'Point d’eau',
      label: 'Puits, "nord"',
      geometry: { type: 'Point', coordinates: [-5.25, 6.85] },
      accuracyM: 3.2,
      altitudeM: 210.5,
      capturedAt: '2026-11-30T09:00:00Z',
    },
    {
      id: 'f2',
      featureType: 'piste',
      typeLabel: 'Piste',
      label: '',
      geometry: { type: 'LineString', coordinates: [[-5.2, 6.8], [-5.21, 6.81]] },
      accuracyM: null,
      altitudeM: null,
      capturedAt: null,
    },
  ];
  const withMeta: ExportPlot = {
    ...plots[0]!,
    feature: {
      ...plots[0]!.feature!,
      properties: {
        vertices_meta: [
          { t: '2026-11-30T10:00:00.000Z', acc: 4, alt: 200, src: 'auto' },
          { t: '2026-11-30T10:01:00.000Z', acc: 12, alt: 201, src: 'manual', why: 'Couvert dense' },
        ],
      },
    },
  };

  it('writes GPX waypoints and closed tracks, with time, altitude and accuracy', () => {
    const gpx = toGpx([withMeta, plots[1]!, plots[2]!], { generatedAt: '2026-12-01', title: 'Site', pois });
    assert.match(gpx, /<gpx version="1\.1"/);
    assert.equal((gpx.match(/<wpt /g) ?? []).length, 2);
    assert.equal((gpx.match(/<trk>/g) ?? []).length, 2);
    // 4 vertices + closing point.
    const firstTrk = gpx.slice(gpx.indexOf('<trk>'), gpx.indexOf('</trk>'));
    assert.equal((firstTrk.match(/<trkpt /g) ?? []).length, 5);
    assert.match(firstTrk, /<trkpt lat="6\.9" lon="-5\.3"><ele>200<\/ele><time>2026-11-30T10:00:00\.000Z<\/time><hdop>4<\/hdop>/);
    assert.match(gpx, /<name>Point d’eau — Puits, &quot;nord&quot;<\/name>/);
  });

  it('writes one CSV line per vertex and per point of interest, quoted when needed', () => {
    const csv = toCsv([withMeta, plots[1]!, plots[2]!], { pois });
    const lines = csv.replace(/^﻿/, '').split('\r\n');
    assert.equal(lines[0], 'type,code,nom,planteur,ordre,latitude,longitude,altitude_m,precision_m,heure,origine,justification');
    // 4 vertices + 1 point plot + 1 water point + 2 track vertices.
    assert.equal(lines.length, 1 + 4 + 1 + 1 + 2);
    assert.match(lines[2]!, /,manual,Couvert dense$/);
    assert.match(csv, /"Puits, ""nord"""/);
  });

  it('includes points of interest in GeoJSON and KML', () => {
    const fc = JSON.parse(toGeoJson(plots, { generatedAt: '2026-12-01', pois }));
    assert.equal(fc.features.length, 4);
    assert.equal(fc.features[3].geometry.type, 'LineString');
    const kml = toKml(plots, { generatedAt: '2026-12-01', title: 'x', pois });
    assert.equal((kml.match(/<Placemark>/g) ?? []).length, 4);
    assert.match(kml, /<LineString>/);
  });

  it('builds a safe file name', () => {
    assert.equal(
      exportFileName('Site Daloa Nord / Été', 'kml', new Date('2026-12-01T08:00:00Z')),
      'parcelles-site-daloa-nord-ete-2026-12-01.kml'
    );
    assert.equal(exportFileName(null, 'geojson', new Date('2026-12-01T08:00:00Z')), 'parcelles-tous-sites-2026-12-01.geojson');
  });
});

it('the satellite map gets roads and place names on top; the plan has no extra layer', () => {
  const sat = rasterStyle(satelliteBasemap()) as { layers: { id: string }[]; sources: Record<string, { tiles?: string[] }> };
  assert.deepEqual(sat.layers.map((l) => l.id), ['background', 'basemap', 'overlay-0', 'overlay-1']);
  assert.match(sat.sources['overlay-0']!.tiles![0]!, /World_Transportation/);
  assert.match(sat.sources['overlay-1']!.tiles![0]!, /World_Boundaries_and_Places/);
  const plan = rasterStyle(PLAN_BASEMAP) as { layers: { id: string }[] };
  assert.deepEqual(plan.layers.map((l) => l.id), ['background', 'basemap']);
  assert.match(PLAN_BASEMAP.tiles![0]!, /World_Street_Map\/MapServer\/tile\/\{z\}\/\{y\}\/\{x\}/);
});

it('offers water points, schools, health centres, stores and cooperatives as infrastructures', () => {
  assert.deepEqual(
    INFRASTRUCTURE_TYPES.map((t) => t.label),
    ['Point d’eau', 'École', 'Centre de santé', 'Magasin / séchoir', 'Coopérative']
  );
  assert.equal(isShownOnMap('maison'), true);
  assert.equal(isShownOnMap('centre_sante'), true);
  for (const old of ['piste', 'arbre_remarquable', 'entree_plantation', 'autre']) {
    assert.equal(isShownOnMap(old), false);
  }
  // Older records keep a readable label.
  assert.equal(mapFeatureTypeInfo('piste').label, 'Piste ou chemin d’accès');
  assert.equal(mapFeatureTypeInfo('inconnu').id, 'autre');
});
