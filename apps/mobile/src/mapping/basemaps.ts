/**
 * Basemaps and map arithmetic: pure functions, no React Native or Expo import (tested with node:test).
 *
 * Like KoboCollect, the map offers an online satellite layer, an online street plan, and
 * offline layers: areas downloaded from the satellite layer, or MBTiles files imported on the phone.
 */
import type { LngLat } from './geometry';

/** [west, south, east, north], the MapLibre order. */
export type LngLatBounds = [number, number, number, number];

export type BasemapId = 'satellite' | 'plan' | `mbtiles:${string}`;

export type RasterBasemap = {
  id: BasemapId;
  label: string;
  /** XYZ tile templates, or a `mbtiles://` URL for an imported file. */
  tiles?: string[];
  url?: string;
  attribution: string;
  minzoom: number;
  maxzoom: number;
  /** Tiles may be downloaded for offline use (the OpenStreetMap policy forbids it for its plan). */
  offlineAllowed: boolean;
  /**
   * Transparent layers drawn over the basemap (XYZ templates, bottom first): roads and the names
   * of regions, towns and neighbourhoods. Online only; a missing tile just leaves the imagery.
   */
  overlays?: string[];
};

/**
 * Satellite imagery. Override with EXPO_PUBLIC_MAP_SATELLITE_TILES (an XYZ template with
 * {z}/{x}/{y}) and EXPO_PUBLIC_MAP_SATELLITE_ATTRIBUTION, for instance a MapTiler or Mapbox
 * layer with the cooperative's key. Check the provider's terms before downloading areas.
 */
export const DEFAULT_SATELLITE_TILES =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
export const DEFAULT_SATELLITE_ATTRIBUTION = 'Imagerie © Esri, Maxar, Earthstar Geographics';

/**
 * Street plan: roads (national roads stand out), water, and the names of towns, neighbourhoods
 * and streets. Esri « World Street Map », the same provider as the satellite imagery, served
 * without a key. (CARTO « Voyager », used before, now answers every tile with « API KEY REQUIRED ».)
 * Override with EXPO_PUBLIC_MAP_PLAN_TILES for a provider with the cooperative's key.
 */
export const DEFAULT_PLAN_TILES =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}';
export const PLAN_TILES = [process.env.EXPO_PUBLIC_MAP_PLAN_TILES?.trim() || DEFAULT_PLAN_TILES];
export const PLAN_ATTRIBUTION = 'Plan © Esri, HERE, Garmin, © les contributeurs d’OpenStreetMap';

/** Over the satellite imagery: roads, then administrative limits and place names (no shops). */
export const SATELLITE_LABEL_OVERLAYS = [
  'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',
  'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
];

export function satelliteBasemap(env: {
  tiles?: string | undefined;
  attribution?: string | undefined;
} = {}): RasterBasemap {
  const tiles = env.tiles?.trim() || DEFAULT_SATELLITE_TILES;
  return {
    id: 'satellite',
    label: 'Satellite',
    tiles: [tiles],
    attribution: env.attribution?.trim() || DEFAULT_SATELLITE_ATTRIBUTION,
    minzoom: 0,
    maxzoom: 19,
    offlineAllowed: true,
    overlays: SATELLITE_LABEL_OVERLAYS,
  };
}

export const PLAN_BASEMAP: RasterBasemap = {
  id: 'plan',
  label: 'Plan',
  tiles: PLAN_TILES,
  attribution: PLAN_ATTRIBUTION,
  minzoom: 0,
  maxzoom: 19,
  offlineAllowed: false,
};

export type ImportedLayer = {
  id: string;
  name: string;
  /** Absolute file path of the .mbtiles copy (no scheme). */
  path: string;
  format: string;
  bounds: LngLatBounds | null;
  minzoom: number;
  maxzoom: number;
  sizeBytes: number | null;
  importedAt: string;
};

export function mbtilesBasemap(layer: ImportedLayer): RasterBasemap {
  const path = layer.path.replace(/^file:\/\//, '');
  return {
    id: `mbtiles:${layer.id}`,
    label: layer.name,
    url: `mbtiles://${path.startsWith('/') ? path : `/${path}`}`,
    attribution: '',
    minzoom: layer.minzoom,
    maxzoom: layer.maxzoom,
    offlineAllowed: false,
  };
}

/** Raster formats MapLibre draws from an MBTiles file (vector `pbf` needs a style: refused). */
export const RASTER_MBTILES_FORMATS = ['png', 'jpg', 'jpeg', 'webp'];

/** MapLibre style with one raster basemap under the app's own layers. */
export function rasterStyle(basemap: RasterBasemap): Record<string, unknown> {
  const source: Record<string, unknown> = {
    type: 'raster',
    tileSize: 256,
    minzoom: basemap.minzoom,
    maxzoom: basemap.maxzoom,
  };
  if (basemap.url) source.url = basemap.url;
  else source.tiles = basemap.tiles;
  if (basemap.attribution) source.attribution = basemap.attribution;
  const sources: Record<string, unknown> = { basemap: source };
  const layers: Record<string, unknown>[] = [
    { id: 'background', type: 'background', paint: { 'background-color': '#E8EBE4' } },
    { id: 'basemap', type: 'raster', source: 'basemap' },
  ];
  (basemap.overlays ?? []).forEach((template, i) => {
    const id = `overlay-${i}`;
    sources[id] = { type: 'raster', tiles: [template], tileSize: 256, minzoom: 0, maxzoom: 19 };
    layers.push({ id, type: 'raster', source: id });
  });
  return { version: 8, name: basemap.label, sources, layers };
}

// ---------------------------------------------------------------------------
// Tile arithmetic (Web Mercator)

const MAX_LAT = 85.05112878;

export function lngToTileX(lng: number, z: number): number {
  return Math.floor(((lng + 180) / 360) * 2 ** z);
}

export function latToTileY(lat: number, z: number): number {
  const clamped = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));
  const r = (clamped * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
}

/** Number of tiles covering the bounds from minZoom to maxZoom, both included. */
export function tileCount(bounds: LngLatBounds, minZoom: number, maxZoom: number): number {
  const [w, s, e, n] = bounds;
  let total = 0;
  for (let z = minZoom; z <= maxZoom; z++) {
    const max = 2 ** z - 1;
    const x0 = Math.max(0, Math.min(max, lngToTileX(w, z)));
    const x1 = Math.max(0, Math.min(max, lngToTileX(e, z)));
    const y0 = Math.max(0, Math.min(max, latToTileY(n, z)));
    const y1 = Math.max(0, Math.min(max, latToTileY(s, z)));
    total += (x1 - x0 + 1) * (y1 - y0 + 1);
  }
  return total;
}

/** Average satellite JPEG tile, used for the size estimate shown before a download. */
export const AVERAGE_TILE_BYTES = 25_000;
/** Above this, a download is refused: ask for a smaller area or fewer zoom levels. */
export const OFFLINE_TILE_LIMIT = 30_000;
export const OFFLINE_MIN_ZOOM = 10;
export const OFFLINE_MAX_ZOOM = 18;

/** Largest max zoom (≤ wanted) that keeps the download under the limit, or null if even minZoom is too big. */
export function fitMaxZoom(
  bounds: LngLatBounds,
  minZoom: number,
  wantedMaxZoom: number,
  limit = OFFLINE_TILE_LIMIT
): number | null {
  for (let z = wantedMaxZoom; z >= minZoom; z--) {
    if (tileCount(bounds, minZoom, z) <= limit) return z;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Bounds

/** Bounds of the positions, widened by a margin in metres on each side. Null if empty. */
export function boundsOf(positions: LngLat[], marginM = 0): LngLatBounds | null {
  const valid = positions.filter(
    (p) => Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[1]) <= 90
  );
  if (valid.length === 0) return null;
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  for (const [lng, lat] of valid) {
    w = Math.min(w, lng);
    e = Math.max(e, lng);
    s = Math.min(s, lat);
    n = Math.max(n, lat);
  }
  if (marginM > 0) {
    const dLat = marginM / 111_320;
    const midLat = ((s + n) / 2) * (Math.PI / 180);
    const dLng = marginM / (111_320 * Math.max(Math.cos(midLat), 0.01));
    w -= dLng;
    e += dLng;
    s -= dLat;
    n += dLat;
  }
  return [w, Math.max(s, -90), e, Math.min(n, 90)];
}

export function boundsCenter(b: LngLatBounds): LngLat {
  return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
}

/** Approximate area of the bounds in km², for the download summary. */
export function boundsAreaKm2(b: LngLatBounds): number {
  const midLat = ((b[1] + b[3]) / 2) * (Math.PI / 180);
  const widthKm = (b[2] - b[0]) * 111.32 * Math.cos(midLat);
  const heightKm = (b[3] - b[1]) * 111.32;
  return Math.abs(widthKm * heightKm);
}

/** Circle polygon (closed ring) of a radius in metres, to draw a GPS accuracy disc. */
export function circleRing(center: LngLat, radiusM: number, steps = 48): LngLat[] {
  const [lng, lat] = center;
  const dLat = radiusM / 111_320;
  const dLng = radiusM / (111_320 * Math.max(Math.cos((lat * Math.PI) / 180), 0.01));
  const ring: LngLat[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * 2 * Math.PI;
    ring.push([lng + dLng * Math.cos(a), lat + dLat * Math.sin(a)]);
  }
  return ring;
}

/** Reads the MBTiles `bounds` metadata ("w,s,e,n"). */
export function parseMbtilesBounds(raw: string | null | undefined): LngLatBounds | null {
  if (!raw) return null;
  const parts = raw.split(',').map((v) => Number(v.trim()));
  if (parts.length !== 4 || parts.some((v) => !Number.isFinite(v))) return null;
  const [w, s, e, n] = parts as [number, number, number, number];
  if (w >= e || s >= n || Math.abs(s) > 90 || Math.abs(n) > 90) return null;
  return [w, s, e, n];
}
