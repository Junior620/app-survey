/**
 * Position of the plantation: one GPS reading taken on the spot with « Prendre ma position ici ».
 * It tells where the plantation is, apart from the contour (the mapping proper).
 * Pure functions, no React Native import (tested with node:test).
 */
import type { ParcelFeature } from './geometry';

export type PlantationPosition = {
  lat: number;
  lng: number;
  accuracyM: number | null;
  altitude: number | null;
  capturedAt: string;
};

/** Reads a stored or synced position (JSON text or object); null when absent or invalid. */
export function parsePlantationPosition(raw: unknown): PlantationPosition | null {
  let value = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const lat = Number(v.lat);
  const lng = Number(v.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const opt = (x: unknown) => (x == null || x === '' || !Number.isFinite(Number(x)) ? null : Number(x));
  return {
    lat,
    lng,
    accuracyM: opt(v.accuracyM),
    altitude: opt(v.altitude),
    capturedAt: typeof v.capturedAt === 'string' ? v.capturedAt : '',
  };
}

/** « 5,34567° N · 4,01234° O », as read to someone on the phone. */
export function formatPlantationPosition(p: Pick<PlantationPosition, 'lat' | 'lng'>): string {
  const fmt = (x: number) => Math.abs(x).toFixed(5).replace('.', ',');
  return `${fmt(p.lat)}° ${p.lat >= 0 ? 'N' : 'S'} · ${fmt(p.lng)}° ${p.lng >= 0 ? 'E' : 'O'}`;
}

/** Point feature for the site map and exports, when the plot has no contour yet. */
export function plantationPositionFeature(p: PlantationPosition): ParcelFeature {
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
    properties: { source: 'plantation_position', accuracy_m: p.accuracyM, captured_at: p.capturedAt },
  };
}
