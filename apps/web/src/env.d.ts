/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Optional: another satellite provider than the default one (see lib/basemap.ts). */
  readonly VITE_MAP_SATELLITE_TILES?: string;
  readonly VITE_MAP_SATELLITE_ATTRIBUTION?: string;
}
