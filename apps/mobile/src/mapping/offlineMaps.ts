/**
 * Map runtime: whether MapLibre is in this build, the chosen basemap, imported MBTiles files
 * and downloaded satellite areas (the KoboCollect "offline layers").
 *
 * MapLibre is loaded lazily: its native modules are looked up at import time, and a build made
 * before the map was added (or Expo Go) must still open every screen, with the plain trace.
 */
import { TurboModuleRegistry } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as SQLite from 'expo-sqlite';
import { create } from 'zustand';
import type * as MapLibreModule from '@maplibre/maplibre-react-native';
import {
  PLAN_BASEMAP,
  RASTER_MBTILES_FORMATS,
  mbtilesBasemap,
  parseMbtilesBounds,
  rasterStyle,
  satelliteBasemap,
  type BasemapId,
  type ImportedLayer,
  type LngLatBounds,
  type RasterBasemap,
} from './basemaps';

export type MapLibre = typeof MapLibreModule;

let cachedMapLibre: MapLibre | null | undefined;

/** MapLibre when this build contains it, else null (old development build, Expo Go, web). */
export function getMapLibre(): MapLibre | null {
  if (cachedMapLibre !== undefined) return cachedMapLibre;
  try {
    if (TurboModuleRegistry.get('MLRNMapViewModule') == null) {
      cachedMapLibre = null;
    } else {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      cachedMapLibre = require('@maplibre/maplibre-react-native') as MapLibre;
    }
  } catch {
    cachedMapLibre = null;
  }
  return cachedMapLibre;
}

export function isMapAvailable(): boolean {
  return getMapLibre() != null;
}

export const SATELLITE_BASEMAP: RasterBasemap = satelliteBasemap({
  tiles: process.env.EXPO_PUBLIC_MAP_SATELLITE_TILES,
  attribution: process.env.EXPO_PUBLIC_MAP_SATELLITE_ATTRIBUTION,
});

// ---------------------------------------------------------------------------
// Files

const MAPS_DIR = `${FileSystem.documentDirectory ?? ''}maps/`;
const INDEX_FILE = `${MAPS_DIR}layers.json`;
const SATELLITE_STYLE_FILE = `${MAPS_DIR}satellite-style.json`;

const toPath = (uri: string) => uri.replace(/^file:\/\//, '');

async function ensureMapsDir(): Promise<void> {
  const info = await FileSystem.getInfoAsync(MAPS_DIR);
  if (!info.exists) await FileSystem.makeDirectoryAsync(MAPS_DIR, { intermediates: true });
}

async function readIndex(): Promise<ImportedLayer[]> {
  try {
    const info = await FileSystem.getInfoAsync(INDEX_FILE);
    if (!info.exists) return [];
    const parsed = JSON.parse(await FileSystem.readAsStringAsync(INDEX_FILE)) as unknown;
    return Array.isArray(parsed) ? (parsed as ImportedLayer[]) : [];
  } catch {
    return [];
  }
}

async function writeIndex(layers: ImportedLayer[]): Promise<void> {
  await ensureMapsDir();
  await FileSystem.writeAsStringAsync(INDEX_FILE, JSON.stringify(layers));
}

// ---------------------------------------------------------------------------
// Store

type MapPrefsState = {
  basemapId: BasemapId;
  layers: ImportedLayer[];
  loaded: boolean;
  setBasemap: (id: BasemapId) => void;
  load: () => Promise<void>;
  setLayers: (layers: ImportedLayer[]) => void;
};

export const useMapPrefs = create<MapPrefsState>((set, get) => ({
  basemapId: 'satellite',
  layers: [],
  loaded: false,
  setBasemap: (id) => set({ basemapId: id }),
  setLayers: (layers) => {
    const current = get().basemapId;
    const stillThere =
      !current.startsWith('mbtiles:') || layers.some((l) => `mbtiles:${l.id}` === current);
    set({ layers, basemapId: stillThere ? current : 'satellite' });
  },
  load: async () => {
    if (get().loaded) return;
    const layers = await readIndex();
    set({ layers, loaded: true });
  },
}));

/** Every basemap the switcher offers: satellite, plan, then the imported files. */
export function availableBasemaps(layers: ImportedLayer[]): RasterBasemap[] {
  return [SATELLITE_BASEMAP, PLAN_BASEMAP, ...layers.map(mbtilesBasemap)];
}

export function resolveBasemap(id: BasemapId, layers: ImportedLayer[]): RasterBasemap {
  return availableBasemaps(layers).find((b) => b.id === id) ?? SATELLITE_BASEMAP;
}

// ---------------------------------------------------------------------------
// MBTiles import

type MbtilesMeta = { name?: string; format?: string; bounds?: string; minzoom?: string; maxzoom?: string };

async function readMbtilesMeta(path: string): Promise<MbtilesMeta> {
  const dir = toPath(path.substring(0, path.lastIndexOf('/')));
  const file = path.substring(path.lastIndexOf('/') + 1);
  const db = await SQLite.openDatabaseAsync(file, {}, dir);
  try {
    const rows = await db.getAllAsync<{ name: string; value: string }>('SELECT name, value FROM metadata');
    const meta: MbtilesMeta = {};
    for (const r of rows) (meta as Record<string, string>)[r.name] = r.value;
    if (!meta.minzoom || !meta.maxzoom) {
      const z = await db.getFirstAsync<{ lo: number | null; hi: number | null }>(
        'SELECT MIN(zoom_level) AS lo, MAX(zoom_level) AS hi FROM tiles'
      );
      if (z?.lo != null) meta.minzoom = meta.minzoom ?? String(z.lo);
      if (z?.hi != null) meta.maxzoom = meta.maxzoom ?? String(z.hi);
    }
    return meta;
  } finally {
    await db.closeAsync().catch(() => undefined);
  }
}

/**
 * Lets the user pick a .mbtiles file (raster: satellite or scanned map, made with QGIS or
 * MOBAC for instance) and keeps a copy in the app. Returns null when the picker is cancelled.
 */
export async function importMbtilesFile(): Promise<ImportedLayer | null> {
  // Loaded on demand: a build made before this feature has no document picker module.
  const DocumentPicker = await import('expo-document-picker');
  const picked = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false });
  if (picked.canceled || !picked.assets?.[0]) return null;
  const asset = picked.assets[0];
  if (!asset.name.toLowerCase().endsWith('.mbtiles')) {
    throw new Error('Choisissez un fichier .mbtiles.');
  }
  await ensureMapsDir();
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const target = `${MAPS_DIR}${id}.mbtiles`;
  await FileSystem.copyAsync({ from: asset.uri, to: target });
  await FileSystem.deleteAsync(asset.uri, { idempotent: true }).catch(() => undefined);

  let meta: MbtilesMeta;
  try {
    meta = await readMbtilesMeta(target);
  } catch {
    await FileSystem.deleteAsync(target, { idempotent: true });
    throw new Error('Ce fichier n’est pas un MBTiles lisible.');
  }
  const format = (meta.format ?? 'png').toLowerCase();
  if (!RASTER_MBTILES_FORMATS.includes(format)) {
    await FileSystem.deleteAsync(target, { idempotent: true });
    throw new Error(
      `Format « ${format} » non pris en charge : il faut un MBTiles d’images (png, jpg ou webp).`
    );
  }
  const layer: ImportedLayer = {
    id,
    name: meta.name?.trim() || asset.name.replace(/\.mbtiles$/i, ''),
    path: toPath(target),
    format,
    bounds: parseMbtilesBounds(meta.bounds),
    minzoom: Number(meta.minzoom ?? 0) || 0,
    maxzoom: Number(meta.maxzoom ?? 18) || 18,
    sizeBytes: asset.size ?? null,
    importedAt: new Date().toISOString(),
  };
  const layers = [...(await readIndex()), layer];
  await writeIndex(layers);
  useMapPrefs.getState().setLayers(layers);
  return layer;
}

export async function removeImportedLayer(id: string): Promise<void> {
  const layers = await readIndex();
  const layer = layers.find((l) => l.id === id);
  if (layer) await FileSystem.deleteAsync(`file://${layer.path}`, { idempotent: true }).catch(() => undefined);
  const next = layers.filter((l) => l.id !== id);
  await writeIndex(next);
  useMapPrefs.getState().setLayers(next);
}

// ---------------------------------------------------------------------------
// Downloaded satellite areas (MapLibre offline packs)

export type OfflineArea = {
  id: string;
  name: string;
  bounds: LngLatBounds;
  minZoom: number;
  maxZoom: number;
  createdAt: string | null;
  state: 'inactive' | 'active' | 'complete';
  percentage: number;
  sizeBytes: number;
  tileCount: number;
};

/** The offline downloader needs a style URL: the satellite style is written to a local file. */
async function satelliteStyleUrl(): Promise<string> {
  await ensureMapsDir();
  await FileSystem.writeAsStringAsync(SATELLITE_STYLE_FILE, JSON.stringify(rasterStyle({ ...SATELLITE_BASEMAP, overlays: [] })));
  return SATELLITE_STYLE_FILE.startsWith('file://') ? SATELLITE_STYLE_FILE : `file://${SATELLITE_STYLE_FILE}`;
}

function requireMapLibre(): MapLibre {
  const ml = getMapLibre();
  if (!ml) {
    throw new Error('La carte n’est pas disponible dans cette version de l’application : installez la nouvelle version.');
  }
  return ml;
}

export async function listOfflineAreas(): Promise<OfflineArea[]> {
  const ml = getMapLibre();
  if (!ml) return [];
  const packs = await ml.OfflineManager.getPacks();
  const out: OfflineArea[] = [];
  for (const pack of packs) {
    const status = await pack.status().catch(() => null);
    const meta = pack.metadata ?? {};
    out.push({
      id: pack.id,
      name: typeof meta.name === 'string' ? meta.name : 'Zone',
      bounds: pack.bounds,
      minZoom: Number(meta.minZoom ?? 0),
      maxZoom: Number(meta.maxZoom ?? 0),
      createdAt: typeof meta.createdAt === 'string' ? meta.createdAt : null,
      state: status?.state ?? 'inactive',
      percentage: status?.percentage ?? 0,
      sizeBytes: status?.completedResourceSize ?? 0,
      tileCount: status?.completedTileCount ?? 0,
    });
  }
  return out;
}

export async function downloadOfflineArea(
  input: { name: string; bounds: LngLatBounds; minZoom: number; maxZoom: number },
  onProgress: (packId: string, percentage: number, state: OfflineArea['state']) => void,
  onError: (message: string) => void
): Promise<string> {
  const ml = requireMapLibre();
  const mapStyle = await satelliteStyleUrl();
  ml.OfflineManager.setTileCountLimit(100_000);
  const pack = await ml.OfflineManager.createPack(
    {
      mapStyle,
      bounds: input.bounds,
      minZoom: input.minZoom,
      maxZoom: input.maxZoom,
      metadata: {
        name: input.name,
        minZoom: input.minZoom,
        maxZoom: input.maxZoom,
        createdAt: new Date().toISOString(),
      },
    },
    (pack, status) => onProgress(pack.id, status.percentage, status.state),
    (_pack, error) => onError(error.message)
  );
  return pack.id;
}

export async function deleteOfflineArea(id: string): Promise<void> {
  const ml = requireMapLibre();
  ml.OfflineManager.removeListener(id);
  await ml.OfflineManager.deletePack(id);
}
