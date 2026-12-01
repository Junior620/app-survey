/**
 * Points of interest and tracks of the site (as GPS Waypoints “waypoints” and “tracks”):
 * the planter's house, the plantation entrance, a store, a water point, a path…
 * Pure functions (tested with node:test).
 */
import type { LngLat } from './geometry';

export type MapFeatureType =
  | 'maison'
  | 'entree_plantation'
  | 'magasin'
  | 'point_eau'
  | 'ecole'
  | 'arbre_remarquable'
  | 'piste'
  | 'autre';

export type MapFeatureKind = 'point' | 'line';

export const MAP_FEATURE_TYPES: Array<{ id: MapFeatureType; label: string; kind: MapFeatureKind; color: string }> = [
  { id: 'maison', label: 'Maison du planteur', kind: 'point', color: '#8E44AD' },
  { id: 'entree_plantation', label: 'Entrée de plantation', kind: 'point', color: '#16A085' },
  { id: 'magasin', label: 'Magasin / séchoir', kind: 'point', color: '#D35400' },
  { id: 'point_eau', label: 'Point d’eau', kind: 'point', color: '#2980B9' },
  { id: 'ecole', label: 'École', kind: 'point', color: '#C0392B' },
  { id: 'arbre_remarquable', label: 'Arbre remarquable', kind: 'point', color: '#27AE60' },
  { id: 'piste', label: 'Piste ou chemin d’accès', kind: 'line', color: '#7F8C8D' },
  { id: 'autre', label: 'Autre repère', kind: 'point', color: '#34495E' },
];

export function mapFeatureTypeInfo(type: string) {
  return MAP_FEATURE_TYPES.find((t) => t.id === type) ?? MAP_FEATURE_TYPES[MAP_FEATURE_TYPES.length - 1]!;
}

export function parseMapFeatureType(raw: unknown): MapFeatureType {
  return MAP_FEATURE_TYPES.some((t) => t.id === raw) ? (raw as MapFeatureType) : 'autre';
}

export type MapFeatureGeometry = { type: 'Point'; coordinates: LngLat } | { type: 'LineString'; coordinates: LngLat[] };

const isLngLat = (p: unknown): p is LngLat =>
  Array.isArray(p) &&
  p.length >= 2 &&
  typeof p[0] === 'number' &&
  typeof p[1] === 'number' &&
  Math.abs(p[0]) <= 180 &&
  Math.abs(p[1]) <= 90;

/** Reads a stored geometry (JSON text or object); null when it is not a point or a line. */
export function parseMapFeatureGeometry(raw: unknown): MapFeatureGeometry | null {
  let g: unknown = raw;
  if (typeof raw === 'string') {
    try {
      g = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  const o = g as { type?: unknown; coordinates?: unknown };
  if (o?.type === 'Point' && isLngLat(o.coordinates)) {
    return { type: 'Point', coordinates: [o.coordinates[0], o.coordinates[1]] };
  }
  if (
    o?.type === 'LineString' &&
    Array.isArray(o.coordinates) &&
    o.coordinates.length >= 2 &&
    o.coordinates.every(isLngLat)
  ) {
    return { type: 'LineString', coordinates: (o.coordinates as LngLat[]).map((p) => [p[0], p[1]] as LngLat) };
  }
  return null;
}

export type MapFeature = {
  id: string;
  siteId: string | null;
  planteurId: string | null;
  parcelleId: string | null;
  featureType: MapFeatureType;
  label: string;
  geometry: MapFeatureGeometry;
  accuracyM: number | null;
  altitudeM: number | null;
  capturedAt: string | null;
  revision: number;
  createdAt: string;
};

export type MapFeatureInput = {
  siteId: string | null;
  planteurId?: string | null;
  parcelleId?: string | null;
  featureType: MapFeatureType;
  label: string;
  geometry: MapFeatureGeometry | null;
  accuracyM?: number | null;
  altitudeM?: number | null;
  capturedAt?: string | null;
};

/** Checks a point of interest before it is saved; returns a message, or null when valid. */
export function mapFeatureInputError(input: MapFeatureInput): string | null {
  if (!input.geometry) return 'Relevez la position avant d’enregistrer.';
  const kind = mapFeatureTypeInfo(input.featureType).kind;
  if (kind === 'line' && input.geometry.type !== 'LineString') return 'Une piste se relève comme une ligne.';
  if (kind === 'point' && input.geometry.type !== 'Point') return 'Ce repère se relève comme un point.';
  if (input.label.trim().length > 120) return 'Nom trop long (120 caractères au plus).';
  return null;
}
