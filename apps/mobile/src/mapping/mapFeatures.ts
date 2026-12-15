/**
 * Infrastructures of the site (store, water point, school, health centre, cooperative) and the planter's
 * household, as GPS Waypoints “waypoints”. Pure functions (tested with node:test).
 */
import type { LngLat } from './geometry';

export type MapFeatureType =
  | 'maison'
  | 'magasin'
  | 'point_eau'
  | 'ecole'
  | 'centre_sante'
  | 'cooperative'
  // No longer offered; kept so that older records still read and draw.
  | 'entree_plantation'
  | 'arbre_remarquable'
  | 'piste'
  | 'autre';

export type MapFeatureKind = 'point' | 'line';

export type MapFeatureTypeInfo = { id: MapFeatureType; label: string; kind: MapFeatureKind; color: string };

/** Every known type; 'autre' stays last: it is the fallback of unknown values. */
export const MAP_FEATURE_TYPES: MapFeatureTypeInfo[] = [
  { id: 'maison', label: 'Ménage du planteur', kind: 'point', color: '#8E44AD' },
  { id: 'magasin', label: 'Magasin / séchoir', kind: 'point', color: '#D35400' },
  { id: 'point_eau', label: 'Point d’eau', kind: 'point', color: '#2980B9' },
  { id: 'ecole', label: 'École', kind: 'point', color: '#C0392B' },
  { id: 'centre_sante', label: 'Centre de santé', kind: 'point', color: '#E91E63' },
  { id: 'cooperative', label: 'Coopérative', kind: 'point', color: '#6D4C41' },
  { id: 'entree_plantation', label: 'Entrée de plantation', kind: 'point', color: '#16A085' },
  { id: 'arbre_remarquable', label: 'Arbre remarquable', kind: 'point', color: '#27AE60' },
  { id: 'piste', label: 'Piste ou chemin d’accès', kind: 'line', color: '#7F8C8D' },
  { id: 'autre', label: 'Autre', kind: 'point', color: '#34495E' },
];

/** Infrastructures the agent records for the site, in the order shown. */
export const INFRASTRUCTURE_TYPE_IDS: readonly MapFeatureType[] = ['point_eau', 'ecole', 'centre_sante', 'magasin', 'cooperative'];

export const INFRASTRUCTURE_TYPES: MapFeatureTypeInfo[] = INFRASTRUCTURE_TYPE_IDS.map(
  (id) => MAP_FEATURE_TYPES.find((t) => t.id === id)!
);

export function isInfrastructure(type: string): boolean {
  return (INFRASTRUCTURE_TYPE_IDS as readonly string[]).includes(type);
}

/** Shown on the site map: the infrastructures and the planters' households. */
export function isShownOnMap(type: string): boolean {
  return type === 'maison' || isInfrastructure(type);
}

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
