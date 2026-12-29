/**
 * Mapped plots (migration 027, web_parcel_map): the latest capture of every active plot, for the
 * satellite map and its figures. Pure rules, no map library here (tested with node:test).
 */

/** contour: walked outline; point: a single GPS position; illisible: capture the server cannot read. */
export type ParcelKind = 'contour' | 'point' | 'illisible';

/** WGS84, in the GeoJSON order: [longitude, latitude]. */
type LngLat = [number, number];
/** The order Leaflet expects. */
export type LatLng = [number, number];
export type LatLngBounds = [LatLng, LatLng];

export type ParcelGeometry =
  | { type: 'Point'; coordinates: LngLat }
  | { type: 'Polygon'; coordinates: LngLat[][] }
  | { type: 'MultiPolygon'; coordinates: LngLat[][][] };

export type MappedParcel = {
  id: string;
  code: string | null;
  name: string | null;
  siteId: string | null;
  siteName: string;
  planterId: string | null;
  planterCode: string | null;
  planterName: string | null;
  kind: ParcelKind;
  /** False for an outline that crosses itself: drawn, but to be corrected. */
  valid: boolean;
  /** Area computed by the server from the outline; null for a point. */
  measuredHa: number | null;
  capturedAt: string | null;
  geometry: ParcelGeometry | null;
};

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const isPosition = (v: unknown): v is LngLat =>
  Array.isArray(v) && Number.isFinite(v[0]) && Number.isFinite(v[1]) && Math.abs(v[0] as number) <= 180 && Math.abs(v[1] as number) <= 90;
const isRing = (v: unknown): v is LngLat[] => Array.isArray(v) && v.length >= 3 && v.every(isPosition);
const isPolygon = (v: unknown): v is LngLat[][] => Array.isArray(v) && v.length > 0 && v.every(isRing);

/** The geometry when every position can be drawn, else null (a broken one must not break the map). */
export function readGeometry(raw: unknown): ParcelGeometry | null {
  const g = (raw && typeof raw === 'object' ? raw : {}) as { type?: unknown; coordinates?: unknown };
  if (g.type === 'Point' && isPosition(g.coordinates)) return { type: 'Point', coordinates: g.coordinates };
  if (g.type === 'Polygon' && isPolygon(g.coordinates)) return { type: 'Polygon', coordinates: g.coordinates };
  if (g.type === 'MultiPolygon' && Array.isArray(g.coordinates) && g.coordinates.length > 0 && g.coordinates.every(isPolygon))
    return { type: 'MultiPolygon', coordinates: g.coordinates };
  return null;
}

/** Reads the answer of web_parcel_map. */
export function parseParcelMap(raw: unknown): MappedParcel[] {
  if (!Array.isArray(raw)) return [];
  return (raw as Array<Record<string, unknown>>).map((x) => {
    const measured = x.measuredHa == null ? null : Number(x.measuredHa);
    return {
      id: String(x.id ?? ''),
      code: text(x.code),
      name: text(x.name),
      siteId: text(x.siteId),
      siteName: text(x.siteName) ?? '',
      planterId: text(x.planterId),
      planterCode: text(x.planterCode),
      planterName: text(x.planterName),
      kind: x.kind === 'contour' || x.kind === 'point' ? x.kind : 'illisible',
      valid: x.valid === true,
      measuredHa: measured != null && Number.isFinite(measured) ? measured : null,
      capturedAt: text(x.capturedAt),
      geometry: readGeometry(x.geometry),
    };
  });
}

export type ParcelSummary = {
  /** Plots with at least one capture: the number of mappings done. */
  mapped: number;
  contours: number;
  points: number;
  /** Captures the server cannot read: counted, but not on the map. */
  unreadable: number;
  /** Total measured area of the valid outlines. */
  measuredHa: number;
  /** Distinct planters with at least one mapped plot. */
  planters: number;
  lastCapturedAt: string | null;
};

export function summarizeParcels(parcels: MappedParcel[]): ParcelSummary {
  const contours = parcels.filter((p) => p.kind === 'contour');
  return {
    mapped: parcels.length,
    contours: contours.length,
    points: parcels.filter((p) => p.kind === 'point').length,
    unreadable: parcels.filter((p) => p.kind === 'illisible').length,
    // The area of an outline that crosses itself means nothing: it is left out.
    measuredHa: contours.reduce((sum, p) => sum + (p.valid ? (p.measuredHa ?? 0) : 0), 0),
    planters: new Set(parcels.map((p) => p.planterId).filter(Boolean)).size,
    lastCapturedAt: parcels.reduce<string | null>(
      (max, p) => (p.capturedAt && (!max || new Date(p.capturedAt).getTime() > new Date(max).getTime()) ? p.capturedAt : max),
      null
    ),
  };
}

/** Mapped plots per planter, for the Planteurs page. */
export function parcelsByPlanter(parcels: ReadonlyArray<Pick<MappedParcel, 'planterId'>>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const p of parcels) if (p.planterId) counts.set(p.planterId, (counts.get(p.planterId) ?? 0) + 1);
  return counts;
}

const flip = ([lng, lat]: LngLat): LatLng => [lat, lng];

/** Polygons to draw, each one an outer ring then its holes. Empty for a point. */
export function outlineOf(geometry: ParcelGeometry): LatLng[][][] {
  if (geometry.type === 'Point') return [];
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  return polygons.map((rings) => rings.map((ring) => ring.map(flip)));
}

/** Each outline (then its holes) as [latitude, longitude] points, without the last one, equal to the first. */
export function verticesOf(geometry: ParcelGeometry): Array<{ hole: boolean; points: LatLng[] }> {
  if (geometry.type === 'Point') return [{ hole: false, points: [flip(geometry.coordinates)] }];
  return outlineOf(geometry).flatMap((rings) =>
    rings.map((ring, i) => {
      const [first, last] = [ring[0]!, ring[ring.length - 1]!];
      const closed = ring.length > 1 && first[0] === last[0] && first[1] === last[1];
      return { hole: i > 0, points: closed ? ring.slice(0, -1) : ring };
    })
  );
}

export function boundsOf(geometries: ParcelGeometry[]): LatLngBounds | null {
  let [s, w, n, e] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const g of geometries) {
    const positions = g.type === 'Point' ? [flip(g.coordinates)] : outlineOf(g).flat(2);
    for (const [lat, lng] of positions) {
      s = Math.min(s, lat);
      n = Math.max(n, lat);
      w = Math.min(w, lng);
      e = Math.max(e, lng);
    }
  }
  return Number.isFinite(s) ? [[s, w], [n, e]] : null;
}

export function centerOf(geometry: ParcelGeometry): LatLng {
  const [[s, w], [n, e]] = boundsOf([geometry])!;
  return [(s + n) / 2, (w + e) / 2];
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('fr');

/** Planter (name or code) or plot (code or name), case and accents ignored. */
export function matchesParcel(p: MappedParcel, query: string): boolean {
  const q = fold(query.trim());
  return !q || fold([p.planterName, p.planterCode, p.code, p.name].filter(Boolean).join(' ')).includes(q);
}
