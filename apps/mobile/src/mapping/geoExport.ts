/**
 * GeoJSON and KML export of mapped plots: pure functions (tested with node:test).
 * Coordinates stay WGS84 with 6 decimals, the format expected for an EUDR due-diligence file.
 */
import { closeRing, roundCoord, type LngLat, type ParcelFeature } from './geometry';

export type ExportPlot = {
  id: string;
  code: string;
  name: string;
  planteurId: string;
  planteurName: string;
  siteId: string;
  mappingStatus: string;
  superficieDeclareeHa: number | null;
  superficieMesureeHa: number | null;
  geometryMode: string | null;
  accuracyM: number | null;
  capturedAt: string | null;
  feature: ParcelFeature | null;
};

export type ExportFormat = 'geojson' | 'kml';

function exportProperties(p: ExportPlot): Record<string, string | number | null> {
  return {
    plot_id: p.id,
    plot_code: p.code,
    plot_name: p.name,
    producer_id: p.planteurId,
    producer_name: p.planteurName || null,
    site_id: p.siteId,
    mapping_status: p.mappingStatus,
    area_declared_ha: p.superficieDeclareeHa,
    area_measured_ha: p.superficieMesureeHa,
    capture_method: p.geometryMode,
    accuracy_m: p.accuracyM,
    captured_at: p.capturedAt,
  };
}

function roundedGeometry(f: ParcelFeature): ParcelFeature['geometry'] {
  const r = (p: LngLat): LngLat => [roundCoord(p[0]), roundCoord(p[1])];
  if (f.geometry.type === 'Point') return { type: 'Point', coordinates: r(f.geometry.coordinates) };
  return { type: 'Polygon', coordinates: f.geometry.coordinates.map((ring) => closeRing(ring.map(r))) };
}

/** Plots that have a geometry (the others cannot be exported). */
export function exportablePlots(plots: ExportPlot[]): ExportPlot[] {
  return plots.filter((p) => p.feature != null);
}

export function toGeoJson(plots: ExportPlot[], meta: { generatedAt: string }): string {
  const features = exportablePlots(plots).map((p) => ({
    type: 'Feature' as const,
    id: p.id,
    geometry: roundedGeometry(p.feature!),
    properties: exportProperties(p),
  }));
  return JSON.stringify(
    { type: 'FeatureCollection', name: 'parcelles', generated_at: meta.generatedAt, features },
    null,
    1
  );
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const kmlCoords = (points: LngLat[]) => points.map(([lng, lat]) => `${lng},${lat},0`).join(' ');

export function toKml(plots: ExportPlot[], meta: { generatedAt: string; title: string }): string {
  const placemarks = exportablePlots(plots).map((p) => {
    const g = roundedGeometry(p.feature!);
    const data = Object.entries(exportProperties(p))
      .filter(([, v]) => v != null)
      .map(([k, v]) => `<Data name="${k}"><value>${escapeXml(String(v))}</value></Data>`)
      .join('');
    const geometry =
      g.type === 'Point'
        ? `<Point><coordinates>${kmlCoords([g.coordinates])}</coordinates></Point>`
        : `<Polygon><outerBoundaryIs><LinearRing><coordinates>${kmlCoords(g.coordinates[0]!)}</coordinates></LinearRing></outerBoundaryIs></Polygon>`;
    const title = [p.code, p.planteurName].filter(Boolean).join(' — ');
    return `<Placemark><name>${escapeXml(title)}</name><styleUrl>#${g.type === 'Point' ? 'point' : 'plot'}</styleUrl><ExtendedData>${data}</ExtendedData>${geometry}</Placemark>`;
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<kml xmlns="http://www.opengis.net/kml/2.2"><Document>',
    `<name>${escapeXml(meta.title)}</name>`,
    `<description>${escapeXml(`Export du ${meta.generatedAt}`)}</description>`,
    '<Style id="plot"><LineStyle><color>ff22adf6</color><width>2</width></LineStyle><PolyStyle><color>4022adf6</color></PolyStyle></Style>',
    '<Style id="point"><IconStyle><color>ff22adf6</color></IconStyle></Style>',
    ...placemarks,
    '</Document></kml>',
  ].join('\n');
}

/** `parcelles-<site>-2026-12-01.geojson`, without characters a file system may refuse. */
export function exportFileName(siteLabel: string | null, format: ExportFormat, date: Date): string {
  const slug = (siteLabel ?? 'tous-sites')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 40) || 'site';
  const day = date.toISOString().slice(0, 10);
  return `parcelles-${slug}-${day}.${format}`;
}
