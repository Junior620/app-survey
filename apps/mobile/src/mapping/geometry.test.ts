import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  averageFixes,
  buildParcelFeature,
  cleanContour,
  closeRing,
  defaultCaptureMode,
  distanceM,
  ellipsoidalAreaHa,
  ellipsoidalAreaM2,
  evaluateCapture,
  findSelfIntersections,
  fitToViewBox,
  mappingStatusAfterCapture,
  offsetMetres,
  parseParcelFeature,
  pathLengthM,
  isBackAtStart,
  pointInRing,
  ringOverlapM2,
  shouldAddVertex,
  shouldAutoAddVertex,
  verticesMeta,
  type GpsFix,
  type LngLat,
  type NeighbourPlot,
  type Vertex,
} from './geometry';
import { DEFAULT_MAPPING_SETTINGS } from './mappingSettings';

// Daloa, Côte d'Ivoire: a typical cocoa latitude.
const ORIGIN: LngLat = [-6.45, 6.88];

/** Ring from metre offsets around ORIGIN. */
function ringFromMetres(offsets: Array<[number, number]>): LngLat[] {
  return offsets.map(([e, n]) => offsetMetres(ORIGIN, e, n));
}

function vertices(ring: LngLat[], accuracy = 4): Vertex[] {
  return ring.map((position) => ({ position, accuracy }));
}

function fixAt(p: LngLat, accuracy: number | null, timestamp: number, mocked = false): GpsFix {
  return { longitude: p[0], latitude: p[1], accuracy, timestamp, mocked };
}

/** Independent check: Simpson integration of M(φ)·N(φ)·cos φ dφ dλ on WGS84. */
function integratedCellM2(lat1: number, lat2: number, dLonDeg: number): number {
  const a = 6378137;
  const f = 1 / 298.257223563;
  const e2 = f * (2 - f);
  const g = (deg: number) => {
    const phi = (deg * Math.PI) / 180;
    const w = 1 - e2 * Math.sin(phi) ** 2;
    return ((a * (1 - e2)) / w ** 1.5) * (a / Math.sqrt(w)) * Math.cos(phi);
  };
  const steps = 1000;
  const h = (lat2 - lat1) / steps;
  let s = g(lat1) + g(lat2);
  for (let i = 1; i < steps; i += 1) s += g(lat1 + i * h) * (i % 2 ? 4 : 2);
  const integral = (s * h) / 3;
  return integral * ((Math.PI / 180) ** 2) * dLonDeg;
}

describe('ellipsoidal area', () => {
  it('gives one eighth of the WGS84 surface for an octant', () => {
    const octant: LngLat[] = [
      [0, 0],
      [90, 0],
      [90, 90],
      [0, 90],
    ];
    const wgs84SurfaceM2 = 5.10065621724e14;
    const area = ellipsoidalAreaM2(octant);
    assert.ok(Math.abs(area - wgs84SurfaceM2 / 8) / (wgs84SurfaceM2 / 8) < 1e-9, `${area}`);
  });

  it('matches a numeric integration for a 1°×1° cell near the equator', () => {
    const cell: LngLat[] = [
      [-7, 6],
      [-6, 6],
      [-6, 7],
      [-7, 7],
    ];
    const expected = integratedCellM2(6, 7, 1);
    assert.ok(Math.abs(ellipsoidalAreaM2(cell) - expected) / expected < 1e-9);
  });

  it('measures a 100 m × 100 m square as 1 ha, whatever the winding or closing vertex', () => {
    const square = ringFromMetres([
      [0, 0],
      [100, 0],
      [100, 100],
      [0, 100],
    ]);
    const ha = ellipsoidalAreaHa(square);
    assert.ok(Math.abs(ha - 1) < 1e-3, `${ha}`);
    assert.ok(Math.abs(ellipsoidalAreaHa([...square].reverse()) - ha) < 1e-12);
    assert.ok(Math.abs(ellipsoidalAreaHa(closeRing(square)) - ha) < 1e-12);
  });

  it('measures a concave L-shaped plot (3 ha)', () => {
    const l = ringFromMetres([
      [0, 0],
      [200, 0],
      [200, 100],
      [100, 100],
      [100, 200],
      [0, 200],
    ]);
    assert.ok(Math.abs(ellipsoidalAreaHa(l) - 3) < 3e-3);
  });

  it('returns 0 for fewer than 3 vertices', () => {
    assert.equal(ellipsoidalAreaM2(ringFromMetres([[0, 0], [10, 0]])), 0);
  });

  it('computes distances and perimeters in metres', () => {
    const square = ringFromMetres([[0, 0], [100, 0], [100, 100], [0, 100]]);
    assert.ok(Math.abs(distanceM(square[0]!, square[1]!) - 100) < 0.01);
    assert.ok(Math.abs(pathLengthM(square, true) - 400) < 0.05);
    assert.ok(Math.abs(pathLengthM(closeRing(square), true) - 400) < 0.05);
  });
});

describe('self-intersection', () => {
  it('accepts convex and concave simple rings', () => {
    assert.deepEqual(findSelfIntersections(ringFromMetres([[0, 0], [50, 0], [50, 50], [0, 50]])), []);
    assert.deepEqual(
      findSelfIntersections(
        ringFromMetres([[0, 0], [200, 0], [200, 100], [100, 100], [100, 200], [0, 200]])
      ),
      []
    );
  });

  it('detects a bow-tie', () => {
    const bowTie = ringFromMetres([[0, 0], [50, 50], [50, 0], [0, 50]]);
    assert.ok(findSelfIntersections(bowTie).length > 0);
  });

  it('detects a ring that touches itself at a vertex', () => {
    // Figure eight through (50, 50).
    const eight = ringFromMetres([[0, 0], [50, 50], [100, 0], [100, 100], [50, 50], [0, 100]]);
    assert.ok(findSelfIntersections(eight).length > 0);
  });

  it('detects a walk that doubles back over itself', () => {
    const back = ringFromMetres([[0, 0], [100, 0], [100, 50], [50, -20], [0, 50]]);
    assert.ok(findSelfIntersections(back).length > 0);
  });
});

describe('capture helpers', () => {
  it('chooses the default mode from the declared area (EUDR 4 ha)', () => {
    assert.equal(defaultCaptureMode(0.8), 'point');
    assert.equal(defaultCaptureMode(3.99), 'point');
    assert.equal(defaultCaptureMode(4), 'walked_contour');
    assert.equal(defaultCaptureMode(12), 'walked_contour');
    assert.equal(defaultCaptureMode(null), 'walked_contour');
  });

  it('averages fixes, leaving out the inaccurate ones', () => {
    const fixes = [
      fixAt(offsetMetres(ORIGIN, 1, 0), 5, 0),
      fixAt(offsetMetres(ORIGIN, -1, 0), 5, 5_000),
      fixAt(offsetMetres(ORIGIN, 0, 1), 5, 10_000),
      fixAt(offsetMetres(ORIGIN, 0, -1), 5, 15_000),
      fixAt(offsetMetres(ORIGIN, 80, 80), 45, 16_000),
    ];
    const avg = averageFixes(fixes)!;
    assert.ok(distanceM(avg.position, ORIGIN) < 0.01);
    assert.equal(avg.sampleCount, 4);
    assert.equal(avg.rejectedCount, 1);
    assert.equal(avg.accuracyM, 5);
    assert.ok(Math.abs(avg.spreadM - 1) < 0.01);
    assert.equal(avg.durationMs, 16_000);
    assert.equal(avg.mocked, false);
  });

  it('keeps all fixes when none is accurate enough, so the error can be shown', () => {
    const avg = averageFixes([fixAt(ORIGIN, 25, 0), fixAt(ORIGIN, 30, 12_000)])!;
    assert.equal(avg.sampleCount, 2);
    assert.equal(avg.accuracyM, 27.5);
  });

  it('cleans duplicate taps and the overshoot past the start before closing', () => {
    const walk = vertices(
      ringFromMetres([
        [0, 0],
        [100, 0],
        [100.2, 0.1], // tap on top of the automatic vertex
        [100, 100],
        [0, 100],
        [0, 6],
        [1, -2], // stepped past the starting corner
      ])
    );
    // Uncleaned, the tap and the overshoot read as self-intersections.
    assert.ok(findSelfIntersections(walk.map((v) => v.position)).length > 0);
    const cleaned = cleanContour(walk);
    assert.equal(cleaned.length, 5);
    assert.deepEqual(findSelfIntersections(cleaned.map((v) => v.position)), []);
    // Never trims below the minimum.
    const tiny = vertices(ringFromMetres([[0, 0], [3, 0], [3, 3], [0, 3]]));
    assert.equal(cleanContour(tiny).length, 4);
  });

  it('adds a walked vertex every few metres, only from accurate fixes', () => {
    const last = ORIGIN;
    assert.equal(shouldAddVertex(null, fixAt(ORIGIN, 4, 0)), true);
    assert.equal(shouldAddVertex(last, fixAt(offsetMetres(ORIGIN, 3, 0), 4, 0)), false);
    assert.equal(shouldAddVertex(last, fixAt(offsetMetres(ORIGIN, 6, 0), 4, 0)), true);
    assert.equal(shouldAddVertex(last, fixAt(offsetMetres(ORIGIN, 6, 0), 15, 0)), false);
    assert.equal(shouldAddVertex(last, fixAt(offsetMetres(ORIGIN, 6, 0), null, 0)), false);
  });

  it('adds automatic vertices by distance or by time', () => {
    const last = { position: ORIGIN, at: 0 };
    const byDistance = { kind: 'distance' as const, spacingM: 10 };
    assert.equal(shouldAutoAddVertex(null, fixAt(ORIGIN, 4, 0), byDistance), true);
    assert.equal(shouldAutoAddVertex(last, fixAt(offsetMetres(ORIGIN, 8, 0), 4, 60_000), byDistance), false);
    assert.equal(shouldAutoAddVertex(last, fixAt(offsetMetres(ORIGIN, 12, 0), 4, 1_000), byDistance), true);

    const byTime = { kind: 'time' as const, intervalS: 10 };
    assert.equal(shouldAutoAddVertex(last, fixAt(offsetMetres(ORIGIN, 30, 0), 4, 9_000), byTime), false);
    assert.equal(shouldAutoAddVertex(last, fixAt(offsetMetres(ORIGIN, 3, 0), 4, 10_000), byTime), true);
    // Standing still: no pile of identical points.
    assert.equal(shouldAutoAddVertex(last, fixAt(offsetMetres(ORIGIN, 0.5, 0), 4, 20_000), byTime), false);
    // Inaccurate fixes are never used.
    assert.equal(shouldAutoAddVertex(last, fixAt(offsetMetres(ORIGIN, 3, 0), 25, 20_000), byTime), false);
  });

  it('notices the walker is back at the first vertex', () => {
    const walk = ringFromMetres([[0, 0], [50, 0], [50, 50], [0, 50], [0, 15]]);
    assert.equal(isBackAtStart(walk, offsetMetres(ORIGIN, 0, 5)), true);
    assert.equal(isBackAtStart(walk, offsetMetres(ORIGIN, 0, 30)), false);
    // Right after the start: too few vertices and too short a walk.
    assert.equal(isBackAtStart(walk.slice(0, 2), ORIGIN), false);
    assert.equal(isBackAtStart(ringFromMetres([[0, 0], [3, 0], [3, 3], [0, 3]]), ORIGIN), false);
  });
});

describe('capture evaluation', () => {
  const hectareSquare = ringFromMetres([[0, 0], [100, 0], [100, 100], [0, 100]]);
  const goodPoint = () =>
    averageFixes([fixAt(ORIGIN, 4, 0), fixAt(ORIGIN, 5, 6_000), fixAt(ORIGIN, 4, 12_000)]);

  it('sends a good contour to validation', () => {
    const ev = evaluateCapture({ mode: 'walked_contour', vertices: vertices(hectareSquare) }, 1.1);
    assert.deepEqual(ev.issues, []);
    assert.equal(ev.ready, true);
    assert.ok(Math.abs(ev.areaHa! - 1) < 1e-3);
    assert.equal(mappingStatusAfterCapture('walked_contour', ev), 'contour_complete');
  });

  it('refuses fewer than 4 vertices', () => {
    const ev = evaluateCapture(
      { mode: 'walked_contour', vertices: vertices(hectareSquare.slice(0, 3)) },
      null
    );
    assert.equal(ev.ready, false);
    assert.equal(ev.storable, false);
    assert.ok(ev.issues.some((i) => i.code === 'too_few_vertices'));
  });

  it('stores a self-intersecting contour but keeps the error', () => {
    const bowTie = ringFromMetres([[0, 0], [50, 50], [50, 0], [0, 50]]);
    const ev = evaluateCapture({ mode: 'walked_contour', vertices: vertices(bowTie) }, null);
    assert.equal(ev.storable, true);
    assert.equal(ev.ready, false);
    assert.ok(ev.issues.some((i) => i.code === 'self_intersection'));
  });

  it('stores but does not submit a contour with a vertex worse than 10 m', () => {
    const v = vertices(hectareSquare);
    v[2] = { ...v[2]!, accuracy: 14 };
    const ev = evaluateCapture({ mode: 'walked_contour', vertices: v }, 1);
    assert.equal(ev.storable, true);
    assert.equal(ev.ready, false);
    assert.equal(ev.accuracyM, 14);
    assert.ok(ev.issues.some((i) => i.code === 'accuracy_too_low'));
    assert.equal(mappingStatusAfterCapture('walked_contour', ev), 'contour_complete');
  });

  it('accepts exactly 10 m', () => {
    const ev = evaluateCapture({ mode: 'walked_contour', vertices: vertices(hectareSquare, 10) }, 1);
    assert.equal(ev.ready, true);
  });

  it('accepts a weak vertex with a reason, and blocks one beyond 20 m', () => {
    const v = vertices(hectareSquare);
    v[1] = { ...v[1]!, accuracy: 15, justification: 'Couvert végétal dense' };
    const justified = evaluateCapture({ mode: 'walked_contour', vertices: v }, 1);
    assert.equal(justified.ready, true);
    assert.equal(justified.issues.find((i) => i.code === 'weak_accuracy')?.severity, 'warning');

    v[2] = { ...v[2]!, accuracy: 25 };
    const blocked = evaluateCapture({ mode: 'walked_contour', vertices: v }, 1);
    assert.equal(blocked.ready, false);
    assert.ok(blocked.issues.some((i) => i.code === 'accuracy_too_low'));
  });

  it('needs a reason for a weak averaged point', () => {
    const weak = averageFixes([fixAt(ORIGIN, 14, 0), fixAt(ORIGIN, 15, 6_000), fixAt(ORIGIN, 14, 12_000)], 20);
    assert.equal(evaluateCapture({ mode: 'point', point: weak }, 1).ready, false);
    const ok = evaluateCapture({ mode: 'point', point: weak, justification: 'Météo (nuages, pluie)' }, 1);
    assert.equal(ok.ready, true);
    assert.ok(ok.issues.some((i) => i.code === 'weak_accuracy'));
  });

  it('accepts an external receiver only when the settings allow it', () => {
    const v = vertices(hectareSquare).map((x) => ({ ...x, mocked: true }));
    assert.equal(evaluateCapture({ mode: 'walked_contour', vertices: v }, 1).ready, false);
    const settings = { ...DEFAULT_MAPPING_SETTINGS, allowExternalGnss: true };
    const ev = evaluateCapture({ mode: 'walked_contour', vertices: v }, 1, { settings });
    assert.equal(ev.ready, true);
    assert.ok(ev.issues.some((i) => i.code === 'external_receiver'));
  });

  it('flags an overlap with a neighbouring plot, ignoring a thin shared edge', () => {
    const shifted = ringFromMetres([[80, 0], [180, 0], [180, 100], [80, 100]]);
    const neighbours: NeighbourPlot[] = [
      { id: 'n1', label: 'P-012', geometry: { type: 'Polygon', coordinates: [closeRing(shifted)] } },
    ];
    const ev = evaluateCapture({ mode: 'walked_contour', vertices: vertices(hectareSquare) }, 1, { neighbours });
    assert.equal(ev.ready, true);
    assert.equal(ev.overlaps.length, 1);
    // 20 m × 100 m = 0.2 ha, 20 % of the plot (grid estimate).
    assert.ok(Math.abs(ev.overlaps[0]!.overlapHa - 0.2) < 0.01);
    assert.ok(Math.abs(ev.overlaps[0]!.overlapPct - 20) < 1);
    assert.ok(ev.issues.some((i) => i.code === 'overlaps_neighbour' && i.severity === 'warning'));

    const touching = ringFromMetres([[99.5, 0], [200, 0], [200, 100], [99.5, 100]]);
    const edge = evaluateCapture({ mode: 'walked_contour', vertices: vertices(hectareSquare) }, 1, {
      neighbours: [{ id: 'n2', label: 'P-013', geometry: { type: 'Polygon', coordinates: [touching] } }],
    });
    assert.equal(edge.overlaps.length, 0);

    const apart = ringFromMetres([[300, 0], [400, 0], [400, 100], [300, 100]]);
    assert.equal(ringOverlapM2(hectareSquare, apart), 0);
  });

  it('flags a point falling inside a mapped plot', () => {
    const neighbours: NeighbourPlot[] = [
      { id: 'n1', label: 'P-012', geometry: { type: 'Polygon', coordinates: [closeRing(hectareSquare)] } },
    ];
    const inside = averageFixes([
      fixAt(offsetMetres(ORIGIN, 50, 50), 4, 0),
      fixAt(offsetMetres(ORIGIN, 50, 50), 4, 12_000),
    ]);
    const ev = evaluateCapture({ mode: 'point', point: inside }, 1, { neighbours });
    assert.equal(ev.overlaps.length, 1);
    assert.equal(pointInRing(offsetMetres(ORIGIN, 150, 50), hectareSquare), false);
  });

  it('keeps the raw data of each vertex', () => {
    const v: Vertex[] = [
      { position: hectareSquare[0]!, accuracy: 3.24, altitude: 212.37, capturedAt: Date.UTC(2026, 11, 1, 10), source: 'auto' },
      { position: hectareSquare[1]!, accuracy: 14, capturedAt: null, source: 'manual', justification: 'Relief' },
      { position: hectareSquare[2]!, accuracy: null, edited: true, source: 'map' },
      { position: hectareSquare[3]!, accuracy: 2, mocked: true },
    ];
    assert.deepEqual(verticesMeta(v), [
      { t: '2026-12-01T10:00:00.000Z', acc: 3.2, alt: 212.4, src: 'auto' },
      { t: null, acc: 14, alt: null, src: 'manual', why: 'Relief' },
      { t: null, acc: null, alt: null, src: 'map' },
      { t: null, acc: 2, alt: null, src: 'ext' },
    ]);
  });

  it('flags a large gap with the declared area as a warning only', () => {
    const ev = evaluateCapture({ mode: 'walked_contour', vertices: vertices(hectareSquare) }, 2);
    assert.equal(ev.ready, true);
    const gap = ev.issues.find((i) => i.code === 'area_gap');
    assert.equal(gap?.severity, 'warning');
    assert.ok(Math.abs(ev.areaGapRatio! + 0.5) < 1e-3);
    const close = evaluateCapture({ mode: 'walked_contour', vertices: vertices(hectareSquare) }, 1.25);
    assert.equal(close.issues.some((i) => i.code === 'area_gap'), false);
  });

  it('sends a good averaged point to validation under 4 ha', () => {
    const ev = evaluateCapture({ mode: 'point', point: goodPoint() }, 2.5);
    assert.deepEqual(ev.issues, []);
    assert.equal(mappingStatusAfterCapture('point', ev), 'point_only');
  });

  it('requires a contour from 4 ha declared', () => {
    const ev = evaluateCapture({ mode: 'point', point: goodPoint() }, 4);
    assert.equal(ev.ready, false);
    assert.equal(ev.storable, true);
    assert.ok(ev.issues.some((i) => i.code === 'polygon_required'));
    assert.equal(mappingStatusAfterCapture('point', ev), 'point_only');
  });

  it('refuses a point measured for less than 10 s, or a mocked one', () => {
    const short = averageFixes([fixAt(ORIGIN, 4, 0), fixAt(ORIGIN, 4, 4_000)]);
    assert.ok(evaluateCapture({ mode: 'point', point: short }, 1).issues.some((i) => i.code === 'point_too_short'));
    const mocked = averageFixes([fixAt(ORIGIN, 4, 0), fixAt(ORIGIN, 4, 12_000, true)]);
    const ev = evaluateCapture({ mode: 'point', point: mocked }, 1);
    assert.equal(ev.storable, false);
    assert.ok(ev.issues.some((i) => i.code === 'mocked_location'));
  });

  it('reports a missing position', () => {
    const ev = evaluateCapture({ mode: 'point', point: null }, 1);
    assert.equal(ev.storable, false);
    assert.equal(ev.issues[0]?.code, 'no_position');
  });
});

describe('GeoJSON', () => {
  it('writes a closed polygon ring with 6-decimal coordinates', () => {
    const ring = ringFromMetres([[0, 0], [100, 0], [100, 100], [0, 100]]);
    const draft = { mode: 'walked_contour' as const, vertices: vertices(ring) };
    const ev = evaluateCapture(draft, 1);
    const f = buildParcelFeature(draft, ev, { parcelleId: 'p1', capturedAt: '2026-11-15T10:00:00Z' });
    assert.equal(f.geometry.type, 'Polygon');
    const coords = (f.geometry as { coordinates: LngLat[][] }).coordinates[0]!;
    assert.equal(coords.length, 5);
    assert.deepEqual(coords[0], coords[4]);
    for (const [lng, lat] of coords) {
      assert.equal(Number(lng.toFixed(6)), lng);
      assert.equal(Number(lat.toFixed(6)), lat);
    }
    assert.equal(f.properties.vertex_count, 4);
    assert.equal(f.properties.perimeter_m, 400);
    assert.ok(Math.abs((f.properties.area_ha as number) - 1) < 1e-3);
    assert.deepEqual(parseParcelFeature(JSON.stringify(f)), f);
  });

  it('writes a point with its accuracy and sample count', () => {
    const point = averageFixes([fixAt(ORIGIN, 4, 0), fixAt(ORIGIN, 6, 12_000)]);
    const draft = { mode: 'point' as const, point };
    const f = buildParcelFeature(draft, evaluateCapture(draft, 1), {
      parcelleId: 'p1',
      capturedAt: '2026-11-15T10:00:00Z',
    });
    assert.deepEqual(f.geometry, { type: 'Point', coordinates: [-6.45, 6.88] });
    assert.equal(f.properties.accuracy_m, 5);
    assert.equal(f.properties.sample_count, 2);
    assert.equal(f.properties.duration_s, 12);
  });

  it('rejects JSON that is not a parcel feature', () => {
    assert.equal(parseParcelFeature('{"type":"Point"}'), null);
    assert.equal(parseParcelFeature('not json'), null);
  });
});

describe('preview projection', () => {
  it('fits a wide plot into the box without distorting it', () => {
    const ring = ringFromMetres([[0, 0], [200, 0], [200, 100], [0, 100]]);
    const { points, widthM, heightM } = fitToViewBox(ring, 300, 300, 10);
    assert.ok(Math.abs(widthM - 200) < 0.1 && Math.abs(heightM - 100) < 0.1);
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    assert.ok(Math.abs(Math.min(...xs) - 10) < 1e-6 && Math.abs(Math.max(...xs) - 290) < 1e-6);
    // Half as tall as wide, centred; north is up (smaller y).
    assert.ok(Math.abs(Math.max(...ys) - Math.min(...ys) - 140) < 0.1);
    assert.ok(points[3]![1] < points[0]![1]);
  });

  it('centres a single point', () => {
    const { points } = fitToViewBox([ORIGIN], 200, 100);
    assert.deepEqual(points, [[100, 50]]);
  });
});
