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
import { escapeXml, exportFileName, toGeoJson, toKml, type ExportPlot } from './geoExport';
import { distanceM, evaluateCapture, type LngLat, type Vertex } from './geometry';

describe('basemaps', () => {
  it('uses the configured satellite tiles, else the default', () => {
    assert.match(satelliteBasemap().tiles![0]!, /World_Imagery/);
    const custom = satelliteBasemap({ tiles: ' https://x.test/{z}/{x}/{y}.jpg ', attribution: 'X' });
    assert.deepEqual(custom.tiles, ['https://x.test/{z}/{x}/{y}.jpg']);
    assert.equal(custom.attribution, 'X');
  });

  it('never offers the OpenStreetMap plan for download', () => {
    assert.equal(PLAN_BASEMAP.offlineAllowed, false);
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

  it('builds a safe file name', () => {
    assert.equal(
      exportFileName('Site Daloa Nord / Été', 'kml', new Date('2026-12-01T08:00:00Z')),
      'parcelles-site-daloa-nord-ete-2026-12-01.kml'
    );
    assert.equal(exportFileName(null, 'geojson', new Date('2026-12-01T08:00:00Z')), 'parcelles-tous-sites-2026-12-01.geojson');
  });
});
