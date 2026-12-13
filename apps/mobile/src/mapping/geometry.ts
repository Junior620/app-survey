/**
 * Parcel geometry: pure functions, no React Native or Expo import (tested with node:test).
 *
 * Coordinates are WGS84 `[longitude, latitude]` in degrees, the GeoJSON order.
 * Areas are computed on the WGS84 ellipsoid (equal-area cylindrical projection through
 * the authalic latitude), so they hold at any latitude without a basemap or a library.
 */

import { DEFAULT_MAPPING_SETTINGS, accuracyLevel, type MappingSettings } from './mappingSettings';

export type LngLat = [number, number];

/** One position reported by the GPS. */
export type GpsFix = {
  latitude: number;
  longitude: number;
  /** Horizontal accuracy in metres (68 % radius), null when the device does not report it. */
  accuracy: number | null;
  timestamp: number;
  /** Altitude above the WGS84 ellipsoid, in metres, when the device reports it. */
  altitude?: number | null;
  /** Android reports positions coming from a mock-location app (or an external GNSS receiver). */
  mocked?: boolean;
};

/**
 * `walked_contour`: vertices come from the GPS while walking the edge (some may be moved on
 * the map afterwards). `drawn_contour`: every vertex is placed on the map, over the imagery.
 */
export type CaptureMode = 'point' | 'walked_contour' | 'drawn_contour';

export type ContourMode = Exclude<CaptureMode, 'point'>;

export function isContourMode(mode: CaptureMode): mode is ContourMode {
  return mode !== 'point';
}

/** Reads a stored mode back; unknown values fall back to a walked contour. */
export function parseCaptureMode(raw: unknown): CaptureMode {
  return raw === 'point' || raw === 'drawn_contour' ? raw : 'walked_contour';
}

/** EUDR: a point is enough under 4 ha, a polygon is required from 4 ha. */
export const EUDR_POLYGON_THRESHOLD_HA = 4;
/** Worst accepted horizontal accuracy for a point or a vertex. */
export const MAX_ACCURACY_M = 10;
/** Distinct vertices (closing vertex not counted) a contour needs. */
export const MIN_POLYGON_VERTICES = 4;
/** Measured vs declared area gap above which the plot is flagged for the validator. */
export const AREA_GAP_RATIO = 0.3;
/** Averaged point: minimum sampling time (no maximum: the agent ends the measure). */
export const POINT_MIN_DURATION_MS = 10_000;
/** Walked contour: a vertex is added automatically after this distance. */
export const DEFAULT_VERTEX_SPACING_M = 5;
/** GeoJSON coordinate precision: 6 decimals ≈ 0.11 m, the EUDR recommendation. */
export const COORDINATE_DECIMALS = 6;

// WGS84
const A = 6378137;
const F = 1 / 298.257223563;
const E2 = F * (2 - F);
const E = Math.sqrt(E2);

const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Authalic `q` term: the equal-area projection maps latitude φ to y = a·q(φ)/2. */
function authalicQ(latDeg: number): number {
  const s = Math.sin(toRad(latDeg));
  return (1 - E2) * (s / (1 - E2 * s * s) - (1 / (2 * E)) * Math.log((1 - E * s) / (1 + E * s)));
}

/** Meridian (M) and prime-vertical (N) radii of curvature at a latitude, in metres. */
function radiiAt(latDeg: number): { m: number; n: number } {
  const s = Math.sin(toRad(latDeg));
  const w = 1 - E2 * s * s;
  return { m: (A * (1 - E2)) / Math.pow(w, 1.5), n: A / Math.sqrt(w) };
}

export function roundCoord(value: number, decimals = COORDINATE_DECIMALS): number {
  const k = Math.pow(10, decimals);
  return Math.round(value * k) / k;
}

/** Drops the closing vertex if the ring repeats its first vertex. */
export function openRing(ring: LngLat[]): LngLat[] {
  if (ring.length >= 2) {
    const first = ring[0]!;
    const last = ring[ring.length - 1]!;
    if (first[0] === last[0] && first[1] === last[1]) return ring.slice(0, -1);
  }
  return ring.slice();
}

/** Returns the ring with its first vertex repeated at the end (GeoJSON linear ring). */
export function closeRing(ring: LngLat[]): LngLat[] {
  const open = openRing(ring);
  if (open.length === 0) return [];
  return [...open, [open[0]![0], open[0]![1]]];
}

/** Area of a ring on the WGS84 ellipsoid, in square metres (always positive). */
export function ellipsoidalAreaM2(ring: LngLat[]): number {
  const pts = openRing(ring);
  if (pts.length < 3) return 0;
  const lon0 = pts[0]![0];
  let sum = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    // Longitudes relative to the first vertex so a plot across ±180° stays small.
    const x1 = toRad(normalizeLonDelta(p[0] - lon0));
    const x2 = toRad(normalizeLonDelta(q[0] - lon0));
    sum += x1 * authalicQ(q[1]) - x2 * authalicQ(p[1]);
  }
  return Math.abs(((A * A) / 2) * sum) / 2;
}

export function ellipsoidalAreaHa(ring: LngLat[]): number {
  return ellipsoidalAreaM2(ring) / 10_000;
}

function normalizeLonDelta(d: number): number {
  let v = d;
  while (v > 180) v -= 360;
  while (v < -180) v += 360;
  return v;
}

/** Local plane in metres around an origin (east, north). Good to a few cm over a plot. */
export function makeLocalProjection(origin: LngLat): (p: LngLat) => [number, number] {
  const { m, n } = radiiAt(origin[1]);
  const cosLat = Math.cos(toRad(origin[1]));
  return (p) => [
    toRad(normalizeLonDelta(p[0] - origin[0])) * n * cosLat,
    toRad(p[1] - origin[1]) * m,
  ];
}

/** Inverse of {@link makeLocalProjection}: metres east/north of an origin → lng/lat. */
export function offsetMetres(origin: LngLat, east: number, north: number): LngLat {
  const { m, n } = radiiAt(origin[1]);
  const cosLat = Math.cos(toRad(origin[1]));
  return [origin[0] + (east / (n * cosLat)) * (180 / Math.PI), origin[1] + (north / m) * (180 / Math.PI)];
}

/** Distance between two nearby positions, in metres. */
export function distanceM(a: LngLat, b: LngLat): number {
  const mid: LngLat = [a[0], (a[1] + b[1]) / 2];
  const project = makeLocalProjection(mid);
  const pa = project(a);
  const pb = project(b);
  return Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
}

/** Length of the open path, plus the closing edge when `closed`. */
export function pathLengthM(points: LngLat[], closed = false): number {
  const pts = openRing(points);
  let total = 0;
  for (let i = 1; i < pts.length; i += 1) total += distanceM(pts[i - 1]!, pts[i]!);
  if (closed && pts.length > 2) total += distanceM(pts[pts.length - 1]!, pts[0]!);
  return total;
}

type Vec = [number, number];

function orient(a: Vec, b: Vec, c: Vec): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function onSegment(a: Vec, b: Vec, p: Vec, eps: number): boolean {
  return (
    Math.min(a[0], b[0]) - eps <= p[0] &&
    p[0] <= Math.max(a[0], b[0]) + eps &&
    Math.min(a[1], b[1]) - eps <= p[1] &&
    p[1] <= Math.max(a[1], b[1]) + eps
  );
}

/** True if segments ab and cd share at least one point (touching and collinear overlap count). */
export function segmentsIntersect(a: Vec, b: Vec, c: Vec, d: Vec, eps = 1e-9): boolean {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  const s = (v: number) => (Math.abs(v) <= eps ? 0 : Math.sign(v));
  if (s(o1) * s(o2) < 0 && s(o3) * s(o4) < 0) return true;
  if (s(o1) === 0 && onSegment(a, b, c, eps)) return true;
  if (s(o2) === 0 && onSegment(a, b, d, eps)) return true;
  if (s(o3) === 0 && onSegment(c, d, a, eps)) return true;
  if (s(o4) === 0 && onSegment(c, d, b, eps)) return true;
  return false;
}

/**
 * Edge pairs of the closed ring that cross or touch, other than neighbours sharing a vertex.
 * Returns the index pairs (edge i goes from vertex i to vertex i+1).
 */
export function findSelfIntersections(ring: LngLat[]): Array<[number, number]> {
  const pts = openRing(ring);
  const n = pts.length;
  if (n < 4) return [];
  const project = makeLocalProjection(pts[0]!);
  const xy = pts.map(project);
  const hits: Array<[number, number]> = [];
  // 1 mm tolerance in the local plane.
  const eps = 1e-6;
  for (let i = 0; i < n; i += 1) {
    const a = xy[i]!;
    const b = xy[(i + 1) % n]!;
    for (let j = i + 1; j < n; j += 1) {
      const adjacent = j === i + 1 || (i === 0 && j === n - 1);
      if (adjacent) continue;
      const c = xy[j]!;
      const d = xy[(j + 1) % n]!;
      if (segmentsIntersect(a, b, c, d, eps)) hits.push([i, j]);
    }
  }
  return hits;
}

/** Removes consecutive vertices closer than `minSpacingM` (GPS jitter while standing). */
export function dropDuplicateVertices(points: LngLat[], minSpacingM = 0.5): LngLat[] {
  const out: LngLat[] = [];
  for (const p of openRing(points)) {
    const last = out[out.length - 1];
    if (!last || distanceM(last, p) >= minSpacingM) out.push(p);
  }
  if (out.length > 1 && distanceM(out[out.length - 1]!, out[0]!) < minSpacingM) out.pop();
  return out;
}

/**
 * Cleans a walked contour before it is closed: drops vertices within `duplicateM` of the
 * previous one (a tap on top of an automatic vertex), then trailing vertices within
 * `closingToleranceM` of the start (the walker steps past the starting corner). Either would
 * otherwise read as a self-intersection. Never goes below {@link MIN_POLYGON_VERTICES}.
 */
export function cleanContour<T extends { position: LngLat }>(
  vertices: T[],
  closingToleranceM = DEFAULT_VERTEX_SPACING_M,
  duplicateM = 0.5
): T[] {
  const out: T[] = [];
  for (const v of vertices) {
    const last = out[out.length - 1];
    if (!last || distanceM(last.position, v.position) >= duplicateM) out.push(v);
  }
  while (
    out.length > MIN_POLYGON_VERTICES &&
    distanceM(out[out.length - 1]!.position, out[0]!.position) < closingToleranceM
  ) {
    out.pop();
  }
  return out;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((x, y) => x - y);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export type AveragedPoint = {
  position: LngLat;
  /** Median accuracy reported by the fixes used. Averaging is not claimed to improve it. */
  accuracyM: number | null;
  /** RMS distance of the fixes used from the averaged position. */
  spreadM: number;
  sampleCount: number;
  rejectedCount: number;
  durationMs: number;
  mocked: boolean;
  /** Median altitude of the fixes used, when reported. */
  altitudeM?: number | null;
};

/**
 * Averages a series of fixes into one point. Fixes worse than `maxAccuracyM` are left out
 * when better ones exist; each kept fix is weighted by 1/accuracy².
 */
export function averageFixes(fixes: GpsFix[], maxAccuracyM = MAX_ACCURACY_M): AveragedPoint | null {
  if (fixes.length === 0) return null;
  const good = fixes.filter((f) => f.accuracy != null && f.accuracy <= maxAccuracyM);
  const used = good.length > 0 ? good : fixes;
  let wSum = 0;
  let lat = 0;
  let lon = 0;
  for (const f of used) {
    const w = 1 / Math.pow(Math.max(f.accuracy ?? maxAccuracyM * 2, 1), 2);
    wSum += w;
    lat += f.latitude * w;
    lon += f.longitude * w;
  }
  const position: LngLat = [lon / wSum, lat / wSum];
  const spread = Math.sqrt(
    used.reduce((acc, f) => acc + Math.pow(distanceM(position, [f.longitude, f.latitude]), 2), 0) /
      used.length
  );
  const times = fixes.map((f) => f.timestamp);
  return {
    position,
    accuracyM: median(used.map((f) => f.accuracy).filter((a): a is number => a != null)),
    spreadM: spread,
    sampleCount: used.length,
    rejectedCount: fixes.length - used.length,
    durationMs: Math.max(...times) - Math.min(...times),
    mocked: fixes.some((f) => f.mocked === true),
    altitudeM: roundOrNull(median(used.map((f) => f.altitude).filter((a): a is number => a != null)), 1),
  };
}

function roundOrNull(v: number | null | undefined, decimals: number): number | null {
  if (v == null || !Number.isFinite(v)) return null;
  const k = Math.pow(10, decimals);
  return Math.round(v * k) / k;
}

/** Walked contour: should this fix become the next vertex? */
export function shouldAddVertex(
  lastVertex: LngLat | null,
  fix: GpsFix,
  spacingM = DEFAULT_VERTEX_SPACING_M,
  maxAccuracyM = MAX_ACCURACY_M
): boolean {
  if (fix.accuracy == null || fix.accuracy > maxAccuracyM) return false;
  if (!lastVertex) return true;
  return distanceM(lastVertex, [fix.longitude, fix.latitude]) >= spacingM;
}

/**
 * Automatic vertices while walking, as in KoboCollect: one every N metres, or one every N seconds.
 * Time-based recording still skips a fix taken less than 1 m from the previous vertex, so standing
 * still does not pile points up.
 */
export type AutoVertexRule = { kind: 'distance'; spacingM: number } | { kind: 'time'; intervalS: number };

export const TIME_RULE_MIN_MOVE_M = 1;

export function shouldAutoAddVertex(
  last: { position: LngLat; at: number } | null,
  fix: GpsFix,
  rule: AutoVertexRule,
  maxAccuracyM = MAX_ACCURACY_M
): boolean {
  if (rule.kind === 'distance') return shouldAddVertex(last?.position ?? null, fix, rule.spacingM, maxAccuracyM);
  if (fix.accuracy == null || fix.accuracy > maxAccuracyM) return false;
  if (!last) return true;
  if (fix.timestamp - last.at < rule.intervalS * 1000) return false;
  return distanceM(last.position, [fix.longitude, fix.latitude]) >= TIME_RULE_MIN_MOVE_M;
}

/** Distance under which the walker is considered back at the first vertex. */
export const BACK_AT_START_M = 10;

/**
 * True when the walker has gone round and is back near the first vertex: time to offer to close
 * the polygon. Needs enough vertices and a walk clearly longer than the tolerance, so it does not
 * fire right after the start.
 */
export function isBackAtStart(vertices: LngLat[], current: LngLat, toleranceM = BACK_AT_START_M): boolean {
  if (vertices.length < MIN_POLYGON_VERTICES) return false;
  if (pathLengthM(vertices) < toleranceM * 4) return false;
  return distanceM(vertices[0]!, current) <= toleranceM;
}

/** Default mode from the declared area. Unknown area: contour, the form that always complies. */
export function defaultCaptureMode(declaredHa: number | null | undefined): CaptureMode {
  if (declaredHa == null || !Number.isFinite(declaredHa)) return 'walked_contour';
  return declaredHa < EUDR_POLYGON_THRESHOLD_HA ? 'point' : 'walked_contour';
}

export type IssueCode =
  | 'no_position'
  | 'too_few_vertices'
  | 'self_intersection'
  | 'accuracy_unknown'
  | 'accuracy_too_low'
  | 'point_too_short'
  | 'mocked_location'
  | 'polygon_required'
  | 'area_gap'
  | 'drawn_on_map'
  | 'weak_accuracy'
  | 'overlaps_neighbour'
  | 'external_receiver';

export type CaptureIssue = {
  code: IssueCode;
  /** `error`: the capture cannot be sent for validation. `warning`: shown to the validator. */
  severity: 'error' | 'warning';
  message: string;
};

export type VertexSource = 'auto' | 'manual' | 'map';

export type Vertex = {
  position: LngLat;
  accuracy: number | null;
  mocked?: boolean;
  /** Placed or moved by hand on the map: no GPS accuracy, checked by the validator instead. */
  edited?: boolean;
  /** Raw capture data, kept as proof of collection. */
  altitude?: number | null;
  /** Epoch milliseconds of the GPS fix (or of the tap, for a vertex placed on the map). */
  capturedAt?: number | null;
  source?: VertexSource;
  /** Taken with a weak accuracy, with the agent's reason. */
  justification?: string | null;
};

export type CaptureDraft =
  | { mode: 'point'; point: AveragedPoint | null; justification?: string | null }
  | { mode: ContourMode; vertices: Vertex[] };

/** A mapped neighbouring plot, to detect overlaps. */
export type NeighbourPlot = {
  id: string;
  label: string;
  geometry: { type: 'Point'; coordinates: LngLat } | { type: 'Polygon'; coordinates: LngLat[][] };
};

export type OverlapHit = { id: string; label: string; overlapHa: number; overlapPct: number };

export type EvaluateOptions = {
  settings?: MappingSettings;
  neighbours?: NeighbourPlot[];
};

export type CaptureEvaluation = {
  issues: CaptureIssue[];
  /** No error: the capture goes to validation. */
  ready: boolean;
  /** The geometry itself is usable (stored even if accuracy or EUDR rules block validation). */
  storable: boolean;
  areaHa: number | null;
  /** Measured vs declared, signed: 0.5 = measured 50 % above declared. */
  areaGapRatio: number | null;
  accuracyM: number | null;
  /** Neighbouring plots this capture overlaps (or falls in, for a point). */
  overlaps: OverlapHit[];
};

const fmt = (v: number, digits = 1) => v.toFixed(digits).replace('.', ',');

// --- Overlaps with neighbouring plots ------------------------------------------------------

function pointInPolygonXY(p: Vec, poly: Vec[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) {
      inside = !inside;
    }
  }
  return inside;
}

/** True if a position lies inside a ring (WGS84, open or closed). */
export function pointInRing(point: LngLat, ring: LngLat[]): boolean {
  const pts = openRing(ring);
  if (pts.length < 3) return false;
  const project = makeLocalProjection(pts[0]!);
  return pointInPolygonXY(project(point), pts.map(project));
}

const OVERLAP_GRID = 80;

/**
 * Area shared by two rings, in square metres. Exact detection (crossing edges, vertex inside),
 * area estimated on an 80×80 grid over the common bounding box: a few % of error, enough to
 * flag an overlap to the validator.
 */
export function ringOverlapM2(a: LngLat[], b: LngLat[]): number {
  const pa = openRing(a);
  const pb = openRing(b);
  if (pa.length < 3 || pb.length < 3) return 0;
  const project = makeLocalProjection(pa[0]!);
  const xa = pa.map(project);
  const xb = pb.map(project);
  const box = (xy: Vec[]) => ({
    minX: Math.min(...xy.map((p) => p[0])),
    maxX: Math.max(...xy.map((p) => p[0])),
    minY: Math.min(...xy.map((p) => p[1])),
    maxY: Math.max(...xy.map((p) => p[1])),
  });
  const ba = box(xa);
  const bb = box(xb);
  const minX = Math.max(ba.minX, bb.minX);
  const maxX = Math.min(ba.maxX, bb.maxX);
  const minY = Math.max(ba.minY, bb.minY);
  const maxY = Math.min(ba.maxY, bb.maxY);
  if (minX >= maxX || minY >= maxY) return 0;

  let touching = xa.some((p) => pointInPolygonXY(p, xb)) || xb.some((p) => pointInPolygonXY(p, xa));
  for (let i = 0; !touching && i < xa.length; i += 1) {
    for (let j = 0; j < xb.length; j += 1) {
      if (segmentsIntersect(xa[i]!, xa[(i + 1) % xa.length]!, xb[j]!, xb[(j + 1) % xb.length]!, 1e-6)) {
        touching = true;
        break;
      }
    }
  }
  if (!touching) return 0;

  const dx = (maxX - minX) / OVERLAP_GRID;
  const dy = (maxY - minY) / OVERLAP_GRID;
  let hits = 0;
  for (let i = 0; i < OVERLAP_GRID; i += 1) {
    for (let j = 0; j < OVERLAP_GRID; j += 1) {
      const p: Vec = [minX + (i + 0.5) * dx, minY + (j + 0.5) * dy];
      if (pointInPolygonXY(p, xa) && pointInPolygonXY(p, xb)) hits += 1;
    }
  }
  return hits * dx * dy;
}

/**
 * Neighbouring plots a capture overlaps. Polygon vs polygon: shared area, ignored under
 * `tolerancePct` of the capture's area (GPS jitter along a shared edge). Point vs polygon (either
 * way): the point lying inside the other plot.
 */
export function findOverlaps(
  capture: { type: 'Point'; position: LngLat } | { type: 'Polygon'; ring: LngLat[] },
  neighbours: NeighbourPlot[],
  tolerancePct = DEFAULT_MAPPING_SETTINGS.overlapTolerancePct
): OverlapHit[] {
  const hits: OverlapHit[] = [];
  for (const n of neighbours) {
    const g = n.geometry;
    if (capture.type === 'Point') {
      if (g.type === 'Polygon' && pointInRing(capture.position, g.coordinates[0] ?? [])) {
        hits.push({ id: n.id, label: n.label, overlapHa: 0, overlapPct: 100 });
      }
      continue;
    }
    if (capture.ring.length < 3) continue;
    if (g.type === 'Point') {
      if (pointInRing(g.coordinates, capture.ring)) hits.push({ id: n.id, label: n.label, overlapHa: 0, overlapPct: 0 });
      continue;
    }
    const own = ellipsoidalAreaM2(capture.ring);
    const shared = ringOverlapM2(capture.ring, g.coordinates[0] ?? []);
    if (shared <= 0 || own <= 0) continue;
    const pct = (shared / own) * 100;
    if (pct < tolerancePct) continue;
    hits.push({
      id: n.id,
      label: n.label,
      overlapHa: Math.round((shared / 10_000) * 10_000) / 10_000,
      overlapPct: Math.round(pct * 10) / 10,
    });
  }
  return hits;
}

function overlapMessage(hit: OverlapHit, isPoint: boolean): string {
  if (isPoint) return `Le point tombe dans la parcelle ${hit.label}, déjà relevée.`;
  if (hit.overlapHa === 0) return `La parcelle ${hit.label} (relevée par un point) se trouve dans ce contour.`;
  return `Chevauche la parcelle ${hit.label} sur ${fmt(hit.overlapHa, 2)} ha (${fmt(hit.overlapPct, 0)} %).`;
}

// --- Rules -----------------------------------------------------------------------------------

/** Applies every rule to a capture in progress or finished. */
export function evaluateCapture(
  draft: CaptureDraft,
  declaredHa: number | null | undefined,
  options: EvaluateOptions = {}
): CaptureEvaluation {
  const s = options.settings ?? DEFAULT_MAPPING_SETTINGS;
  const issues: CaptureIssue[] = [];
  let areaHa: number | null = null;
  let accuracyM: number | null = null;
  let storable = true;
  let overlaps: OverlapHit[] = [];

  const mockedIssue = () => {
    if (s.allowExternalGnss) {
      issues.push({
        code: 'external_receiver',
        severity: 'warning',
        message: 'Positions fournies par un récepteur GNSS externe (position fictive Android).',
      });
    } else {
      issues.push({
        code: 'mocked_location',
        severity: 'error',
        message: 'Position simulée détectée (application de fausse localisation).',
      });
      storable = false;
    }
  };

  if (draft.mode === 'point') {
    const p = draft.point;
    if (!p) {
      return {
        issues: [{ code: 'no_position', severity: 'error', message: 'Aucune position GPS reçue.' }],
        ready: false,
        storable: false,
        areaHa: null,
        areaGapRatio: null,
        accuracyM: null,
        overlaps: [],
      };
    }
    accuracyM = p.accuracyM;
    if (p.durationMs < s.pointMinS * 1000) {
      issues.push({
        code: 'point_too_short',
        severity: 'error',
        message: `Mesure trop courte : ${Math.round(p.durationMs / 1000)} s (minimum ${s.pointMinS} s).`,
      });
      storable = false;
    }
    if (p.mocked) mockedIssue();
    const level = accuracyLevel(accuracyM, s);
    if (level === 'unknown') {
      issues.push({ code: 'accuracy_unknown', severity: 'error', message: 'Précision GPS inconnue.' });
    } else if (level === 'weak') {
      if (draft.justification) {
        issues.push({
          code: 'weak_accuracy',
          severity: 'warning',
          message: `Précision faible (${fmt(accuracyM!)} m), justifiée : ${draft.justification}.`,
        });
      } else {
        issues.push({
          code: 'accuracy_too_low',
          severity: 'error',
          message: `Précision ${fmt(accuracyM!)} m : au-delà de ${s.accuracyAcceptableM} m, indiquez pourquoi.`,
        });
      }
    } else if (level === 'blocked') {
      issues.push({
        code: 'accuracy_too_low',
        severity: 'error',
        message: `Précision ${fmt(accuracyM!)} m : il faut ${s.accuracyWeakM} m ou mieux. Attendez un meilleur signal, à découvert si possible.`,
      });
    }
    if (declaredHa != null && declaredHa >= EUDR_POLYGON_THRESHOLD_HA) {
      issues.push({
        code: 'polygon_required',
        severity: 'error',
        message: `Parcelle estimée à ${fmt(declaredHa, 2)} ha : le contour est obligatoire à partir de ${EUDR_POLYGON_THRESHOLD_HA} ha.`,
      });
    }
    if (options.neighbours?.length) {
      overlaps = findOverlaps({ type: 'Point', position: p.position }, options.neighbours, s.overlapTolerancePct);
    }
  } else {
    const vertices = draft.vertices;
    const ring = vertices.map((v) => v.position);
    if (ring.length < MIN_POLYGON_VERTICES) {
      issues.push({
        code: 'too_few_vertices',
        severity: 'error',
        message: `${ring.length} sommet(s) : il en faut au moins ${MIN_POLYGON_VERTICES}.`,
      });
      storable = false;
    } else {
      areaHa = ellipsoidalAreaHa(ring);
      if (findSelfIntersections(ring).length > 0) {
        issues.push({
          code: 'self_intersection',
          severity: 'error',
          message:
            'Le contour se croise : il peut être enregistré, mais l’erreur reste signalée sur la parcelle. Refaites le tracé dans un seul sens dès que possible.',
        });
        // Still stored (the agent keeps the walk); the error stays on the plot and `ready` stays false.
      }
      if (options.neighbours?.length) {
        overlaps = findOverlaps({ type: 'Polygon', ring }, options.neighbours, s.overlapTolerancePct);
      }
    }
    const gpsVertices = vertices.filter((v) => !v.edited);
    const accuracies = gpsVertices.map((v) => v.accuracy);
    const known = accuracies.filter((a): a is number => a != null);
    accuracyM = known.length ? Math.max(...known) : null;
    const editedCount = vertices.length - gpsVertices.length;
    if (draft.mode === 'drawn_contour' && vertices.length > 0) {
      issues.push({
        code: 'drawn_on_map',
        severity: 'warning',
        message: 'Contour dessiné sur l’image satellite : le responsable de site doit le comparer au terrain.',
      });
    } else if (editedCount > 0) {
      issues.push({
        code: 'drawn_on_map',
        severity: 'warning',
        message: `${editedCount} sommet(s) placé(s) ou déplacé(s) à la main sur la carte.`,
      });
    }
    if (gpsVertices.some((v) => v.mocked)) mockedIssue();
    if (known.length < accuracies.length) {
      issues.push({
        code: 'accuracy_unknown',
        severity: 'error',
        message: 'Précision inconnue pour certains sommets.',
      });
    }
    const levels = gpsVertices.map((v) => ({ v, level: accuracyLevel(v.accuracy, s) }));
    const blocked = levels.filter((x) => x.level === 'blocked').length;
    const weak = levels.filter((x) => x.level === 'weak');
    const unjustified = weak.filter((x) => !x.v.justification).length;
    if (blocked > 0 || unjustified > 0) {
      issues.push({
        code: 'accuracy_too_low',
        severity: 'error',
        message:
          blocked > 0
            ? `${blocked} sommet(s) au-delà de ${s.accuracyWeakM} m de précision : reprenez-les avec un meilleur signal.`
            : `${unjustified} sommet(s) entre ${s.accuracyAcceptableM} et ${s.accuracyWeakM} m sans justification.`,
      });
    } else if (weak.length > 0) {
      issues.push({
        code: 'weak_accuracy',
        severity: 'warning',
        message: `${weak.length} sommet(s) pris avec une précision faible, justifiée (${[
          ...new Set(weak.map((x) => x.v.justification)),
        ].join(', ')}).`,
      });
    }
  }

  for (const hit of overlaps) {
    issues.push({ code: 'overlaps_neighbour', severity: 'warning', message: overlapMessage(hit, draft.mode === 'point') });
  }

  let areaGapRatio: number | null = null;
  if (areaHa != null && declaredHa != null && declaredHa > 0) {
    areaGapRatio = (areaHa - declaredHa) / declaredHa;
    if (Math.abs(areaGapRatio) > s.areaGapPct / 100) {
      issues.push({
        code: 'area_gap',
        severity: 'warning',
        message: `Surface mesurée ${fmt(areaHa, 2)} ha contre ${fmt(declaredHa, 2)} ha estimés (${areaGapRatio > 0 ? '+' : ''}${Math.round(areaGapRatio * 100)} %).`,
      });
    }
  }

  return {
    issues,
    ready: storable && !issues.some((i) => i.severity === 'error'),
    storable,
    areaHa,
    areaGapRatio,
    accuracyM,
    overlaps,
  };
}

/** Plot mapping status after a capture is saved. */
export function mappingStatusAfterCapture(
  mode: CaptureMode,
  evaluation: Pick<CaptureEvaluation, 'ready'>
): 'point_only' | 'contour_complete' {
  // No validation step: a saved capture is final and sent at once. Its checks stay on the plot.
  void evaluation;
  return mode === 'point' ? 'point_only' : 'contour_complete';
}

export type ParcelFeature = {
  type: 'Feature';
  geometry: { type: 'Point'; coordinates: LngLat } | { type: 'Polygon'; coordinates: LngLat[][] };
  properties: Record<string, unknown>;
};

/**
 * Raw data of each vertex, in ring order (closing vertex not repeated): kept as proof of
 * collection and exported to CSV. `src`: auto (GPS, automatic), manual (GPS, on tap), map
 * (placed on the imagery), ext (external GNSS receiver).
 */
export type VertexMeta = {
  t: string | null;
  acc: number | null;
  alt: number | null;
  src: VertexSource | 'ext';
  why?: string;
};

export function verticesMeta(vertices: Vertex[]): VertexMeta[] {
  return vertices.map((v) => {
    const src: VertexMeta['src'] = v.edited ? 'map' : v.mocked ? 'ext' : (v.source ?? 'auto');
    const meta: VertexMeta = {
      t: v.capturedAt != null && Number.isFinite(v.capturedAt) ? new Date(v.capturedAt).toISOString() : null,
      acc: v.edited ? null : roundOrNull(v.accuracy, 1),
      alt: v.edited ? null : roundOrNull(v.altitude, 1),
      src,
    };
    if (v.justification) meta.why = v.justification;
    return meta;
  });
}

/** GeoJSON Feature stored in `geometry_versions.geojson` (WGS84, 6 decimals, ring closed). */
export function buildParcelFeature(
  draft: CaptureDraft,
  evaluation: CaptureEvaluation,
  meta: { parcelleId: string; capturedAt: string }
): ParcelFeature {
  const flags = evaluation.issues.map((i) => i.code);
  if (draft.mode === 'point') {
    const p = draft.point;
    if (!p) throw new Error('Aucune position à enregistrer.');
    return {
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [roundCoord(p.position[0]), roundCoord(p.position[1])],
      },
      properties: {
        parcelle_id: meta.parcelleId,
        mode: 'point',
        captured_at: meta.capturedAt,
        accuracy_m: p.accuracyM,
        spread_m: Math.round(p.spreadM * 10) / 10,
        sample_count: p.sampleCount,
        duration_s: Math.round(p.durationMs / 1000),
        altitude_m: p.altitudeM ?? null,
        accuracy_justification: draft.justification ?? null,
        flags,
      },
    };
  }
  const ring = closeRing(
    draft.vertices.map((v) => [roundCoord(v.position[0]), roundCoord(v.position[1])] as LngLat)
  );
  return {
    type: 'Feature',
    geometry: { type: 'Polygon', coordinates: [ring] },
    properties: {
      parcelle_id: meta.parcelleId,
      mode: draft.mode,
      captured_at: meta.capturedAt,
      area_ha: evaluation.areaHa == null ? null : Math.round(evaluation.areaHa * 10_000) / 10_000,
      max_accuracy_m: evaluation.accuracyM,
      vertex_count: ring.length - 1,
      edited_vertex_count: draft.vertices.filter((v) => v.edited).length,
      perimeter_m: Math.round(pathLengthM(ring, true)),
      vertices_meta: verticesMeta(draft.vertices),
      flags,
    },
  };
}

/** Reads a stored Feature back (null if the JSON is not a parcel geometry). */
export function parseParcelFeature(json: string): ParcelFeature | null {
  try {
    const f = JSON.parse(json) as ParcelFeature;
    if (f?.type !== 'Feature' || !f.geometry) return null;
    if (f.geometry.type === 'Point' && Array.isArray(f.geometry.coordinates)) return f;
    if (f.geometry.type === 'Polygon' && Array.isArray(f.geometry.coordinates?.[0])) return f;
    return null;
  } catch {
    return null;
  }
}

export type ViewBoxProjection = {
  points: Array<[number, number]>;
  /** Pixels per metre. */
  scale: number;
  widthM: number;
  heightM: number;
};

/**
 * Fits positions into a `width`×`height` box (y down) keeping the aspect ratio, for the
 * offline SVG preview. A lone point is centred with a scale of `singlePointMetres` per box.
 */
export function fitToViewBox(
  positions: LngLat[],
  width: number,
  height: number,
  padding = 16,
  singlePointMetres = 40
): ViewBoxProjection {
  if (positions.length === 0) return { points: [], scale: 1, widthM: 0, heightM: 0 };
  const project = makeLocalProjection(positions[0]!);
  const xy = positions.map(project);
  const xs = xy.map((p) => p[0]);
  const ys = xy.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const widthM = Math.max(maxX - minX, 0);
  const heightM = Math.max(maxY - minY, 0);
  const span = Math.max(widthM, heightM);
  const innerW = Math.max(width - 2 * padding, 1);
  const innerH = Math.max(height - 2 * padding, 1);
  const scale =
    span < 1e-6
      ? Math.min(innerW, innerH) / singlePointMetres
      : Math.min(innerW / Math.max(widthM, 1e-6), innerH / Math.max(heightM, 1e-6));
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return {
    points: xy.map(([x, y]) => [width / 2 + (x - cx) * scale, height / 2 - (y - cy) * scale]),
    scale,
    widthM,
    heightM,
  };
}
