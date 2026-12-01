/**
 * Answers to GPS questions (KoboCollect geopoint / geotrace / geoshape), stored as a GeoJSON
 * geometry serialised in a string, so the rest of the survey engine treats them like text.
 * Pure functions (tested with node:test).
 */
import {
  closeRing,
  ellipsoidalAreaHa,
  findSelfIntersections,
  openRing,
  pathLengthM,
  roundCoord,
  type LngLat,
} from '../mapping/geometry';

export type GeoQuestionKind = 'geopoint' | 'geotrace' | 'geoshape';

export const GEO_QUESTION_KINDS: GeoQuestionKind[] = ['geopoint', 'geotrace', 'geoshape'];

export function isGeoQuestionType(type: string): type is GeoQuestionKind {
  return (GEO_QUESTION_KINDS as string[]).includes(type);
}

/** Vertices a trace (line) and a shape (polygon) need at least. */
export const MIN_GEO_VERTICES: Record<GeoQuestionKind, number> = { geopoint: 1, geotrace: 2, geoshape: 3 };

export type GeoAnswer =
  | { type: 'Point'; coordinates: LngLat; accuracy_m: number | null; method: 'gps' | 'map'; captured_at: string }
  | {
      type: 'LineString';
      coordinates: LngLat[];
      length_m: number;
      accuracy_m: number | null;
      method: 'gps' | 'map' | 'mixed';
      captured_at: string;
    }
  | {
      type: 'Polygon';
      coordinates: LngLat[][];
      area_ha: number;
      perimeter_m: number;
      accuracy_m: number | null;
      method: 'gps' | 'map' | 'mixed';
      captured_at: string;
    };

export type GeoVertex = { position: LngLat; accuracy: number | null; fromGps: boolean };

const round = (p: LngLat): LngLat => [roundCoord(p[0]), roundCoord(p[1])];

function methodOf(vertices: GeoVertex[]): 'gps' | 'map' | 'mixed' {
  const gps = vertices.filter((v) => v.fromGps).length;
  if (gps === vertices.length) return 'gps';
  return gps === 0 ? 'map' : 'mixed';
}

function worstAccuracy(vertices: GeoVertex[]): number | null {
  const known = vertices.filter((v) => v.fromGps && v.accuracy != null).map((v) => v.accuracy!);
  return known.length ? Math.round(Math.max(...known) * 10) / 10 : null;
}

/** Checks a capture before it is saved; returns an error message, or null when it is valid. */
export function geoCaptureError(kind: GeoQuestionKind, vertices: GeoVertex[]): string | null {
  const min = MIN_GEO_VERTICES[kind];
  if (vertices.length < min) {
    return kind === 'geopoint' ? 'Aucune position.' : `Il faut au moins ${min} points (${vertices.length} pour l’instant).`;
  }
  if (kind === 'geoshape' && findSelfIntersections(vertices.map((v) => v.position)).length > 0) {
    return 'Le contour se croise : déplacez ou supprimez un point.';
  }
  return null;
}

export function buildGeoAnswer(kind: GeoQuestionKind, vertices: GeoVertex[], capturedAt: string): GeoAnswer {
  const err = geoCaptureError(kind, vertices);
  if (err) throw new Error(err);
  const pts = vertices.map((v) => round(v.position));
  if (kind === 'geopoint') {
    const v = vertices[0]!;
    return {
      type: 'Point',
      coordinates: pts[0]!,
      accuracy_m: v.fromGps && v.accuracy != null ? Math.round(v.accuracy * 10) / 10 : null,
      method: v.fromGps ? 'gps' : 'map',
      captured_at: capturedAt,
    };
  }
  if (kind === 'geotrace') {
    return {
      type: 'LineString',
      coordinates: pts,
      length_m: Math.round(pathLengthM(pts)),
      accuracy_m: worstAccuracy(vertices),
      method: methodOf(vertices),
      captured_at: capturedAt,
    };
  }
  return {
    type: 'Polygon',
    coordinates: [closeRing(pts)],
    area_ha: Math.round(ellipsoidalAreaHa(pts) * 10_000) / 10_000,
    perimeter_m: Math.round(pathLengthM(pts, true)),
    accuracy_m: worstAccuracy(vertices),
    method: methodOf(vertices),
    captured_at: capturedAt,
  };
}

export function encodeGeoAnswer(answer: GeoAnswer): string {
  return JSON.stringify(answer);
}

const isLngLat = (p: unknown): p is LngLat =>
  Array.isArray(p) &&
  p.length >= 2 &&
  typeof p[0] === 'number' &&
  typeof p[1] === 'number' &&
  Math.abs(p[0]) <= 180 &&
  Math.abs(p[1]) <= 90;

/** Reads a stored answer back; null for an empty or unreadable value. */
export function decodeGeoAnswer(value: unknown): GeoAnswer | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const a = JSON.parse(value) as GeoAnswer;
    if (a?.type === 'Point' && isLngLat(a.coordinates)) return a;
    if (a?.type === 'LineString' && Array.isArray(a.coordinates) && a.coordinates.every(isLngLat)) return a;
    if (
      a?.type === 'Polygon' &&
      Array.isArray(a.coordinates) &&
      Array.isArray(a.coordinates[0]) &&
      a.coordinates[0].every(isLngLat)
    ) {
      return a;
    }
    return null;
  } catch {
    return null;
  }
}

/** Vertices of a stored answer (ring opened), to edit it again. */
export function geoAnswerVertices(answer: GeoAnswer | null): GeoVertex[] {
  if (!answer) return [];
  const fromGps = answer.method === 'gps';
  const acc = answer.accuracy_m;
  if (answer.type === 'Point') return [{ position: answer.coordinates, accuracy: acc, fromGps }];
  const pts = answer.type === 'LineString' ? answer.coordinates : openRing(answer.coordinates[0] ?? []);
  return pts.map((position) => ({ position, accuracy: acc, fromGps }));
}

/** The answer's own kind must match the question. */
export function geoAnswerMatches(kind: GeoQuestionKind, answer: GeoAnswer): boolean {
  return (
    (kind === 'geopoint' && answer.type === 'Point') ||
    (kind === 'geotrace' && answer.type === 'LineString') ||
    (kind === 'geoshape' && answer.type === 'Polygon')
  );
}

const fmt = (v: number, digits: number) => v.toFixed(digits).replace('.', ',');

/** One line for the question card and the read-only view. */
export function describeGeoAnswer(answer: GeoAnswer): string {
  const acc = answer.accuracy_m != null ? ` · précision ${fmt(answer.accuracy_m, 1)} m` : '';
  const how = answer.method === 'map' ? ' · placé sur la carte' : answer.method === 'mixed' ? ' · GPS et carte' : '';
  if (answer.type === 'Point') {
    const [lng, lat] = answer.coordinates;
    return `${fmt(lat, 6)}, ${fmt(lng, 6)}${acc}${how}`;
  }
  if (answer.type === 'LineString') {
    return `${answer.coordinates.length} points · ${fmt(answer.length_m, 0)} m${acc}${how}`;
  }
  return `${(answer.coordinates[0]?.length ?? 1) - 1} sommets · ${fmt(answer.area_ha, 2)} ha · périmètre ${fmt(answer.perimeter_m, 0)} m${acc}${how}`;
}
