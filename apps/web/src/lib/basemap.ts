/**
 * Satellite background of the plot map: the same Esri imagery and labels as the phone
 * (apps/mobile/src/mapping/basemaps.ts), served without a key, credit always shown on the map.
 * Another provider: VITE_MAP_SATELLITE_TILES ({z}/{x}/{y} template) and its credit in
 * VITE_MAP_SATELLITE_ATTRIBUTION. A key placed there is visible in the browser: restrict it to
 * the portal's address at the provider.
 */
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services';

export type Basemap = {
  tiles: string;
  attribution: string;
  /** Last zoom with real images here; closer, the map enlarges them (Esri answers « no data » tiles). */
  maxNativeZoom: number;
  /** Transparent layers over the imagery: roads, then limits and place names. */
  overlays: string[];
};

export function satelliteBasemap(env: { tiles?: string; attribution?: string } = {}): Basemap {
  const custom = env.tiles?.trim();
  return {
    tiles: custom || `${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`,
    attribution: env.attribution?.trim() || (custom ? '' : 'Imagerie © Esri, Maxar, Earthstar Geographics'),
    maxNativeZoom: 18,
    overlays: [`${ESRI}/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}`, `${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`],
  };
}
