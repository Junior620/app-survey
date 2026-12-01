/**
 * GeoJSON, KML, GPX and CSV export of mapped plots and points of interest: pure functions
 * (tested with node:test).
 * Coordinates stay WGS84 with 6 decimals, the format expected for an EUDR due-diligence file.
 */
import { closeRing, openRing, roundCoord, type LngLat, type ParcelFeature } from './geometry';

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

export type ExportFormat = 'geojson' | 'kml' | 'gpx' | 'csv';

/** A point of interest or a track (house, water point, path…). */
export type ExportPoi = {
  id: string;
  featureType: string;
  typeLabel: string;
  label: string;
  geometry: { type: 'Point'; coordinates: LngLat } | { type: 'LineString'; coordinates: LngLat[] };
  accuracyM: number | null;
  altitudeM: number | null;
  capturedAt: string | null;
};

type VertexInfo = { t: string | null; acc: number | null; alt: number | null; src: string | null; why: string | null };

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

/** Time, accuracy, altitude and source of each vertex of the contour (open ring), when recorded. */
export function plotVertexInfo(p: ExportPlot): VertexInfo[] {
  const props = p.feature?.properties ?? {};
  if (p.feature?.geometry.type === 'Point') {
    return [
      {
        t: str(props.captured_at) ?? p.capturedAt,
        acc: num(props.accuracy_m) ?? p.accuracyM,
        alt: num(props.altitude_m),
        src: 'point',
        why: str(props.accuracy_justification),
      },
    ];
  }
  const ring = p.feature ? openRing(p.feature.geometry.coordinates[0] as LngLat[]) : [];
  const meta = Array.isArray(props.vertices_meta) ? (props.vertices_meta as Array<Record<string, unknown>>) : [];
  return ring.map((_, i) => {
    const m = meta[i] ?? {};
    return { t: str(m.t), acc: num(m.acc), alt: num(m.alt), src: str(m.src), why: str(m.why) };
  });
}

const poiTitle = (f: ExportPoi) => (f.label ? `${f.typeLabel} — ${f.label}` : f.typeLabel);
const r6 = (p: LngLat): LngLat => [roundCoord(p[0]), roundCoord(p[1])];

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

export function toGeoJson(plots: ExportPlot[], meta: { generatedAt: string; pois?: ExportPoi[] }): string {
  const features: unknown[] = exportablePlots(plots).map((p) => ({
    type: 'Feature' as const,
    id: p.id,
    geometry: roundedGeometry(p.feature!),
    properties: { ...exportProperties(p), vertices_meta: p.feature!.properties.vertices_meta ?? null },
  }));
  for (const f of meta.pois ?? []) {
    features.push({
      type: 'Feature',
      id: f.id,
      geometry:
        f.geometry.type === 'Point'
          ? { type: 'Point', coordinates: r6(f.geometry.coordinates) }
          : { type: 'LineString', coordinates: f.geometry.coordinates.map(r6) },
      properties: {
        feature_type: f.featureType,
        type_label: f.typeLabel,
        label: f.label,
        accuracy_m: f.accuracyM,
        altitude_m: f.altitudeM,
        captured_at: f.capturedAt,
      },
    });
  }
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

export function toKml(plots: ExportPlot[], meta: { generatedAt: string; title: string; pois?: ExportPoi[] }): string {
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
  for (const f of meta.pois ?? []) {
    const geometry =
      f.geometry.type === 'Point'
        ? `<Point><coordinates>${kmlCoords([r6(f.geometry.coordinates)])}</coordinates></Point>`
        : `<LineString><coordinates>${kmlCoords(f.geometry.coordinates.map(r6))}</coordinates></LineString>`;
    placemarks.push(
      `<Placemark><name>${escapeXml(poiTitle(f))}</name><styleUrl>#poi</styleUrl><ExtendedData><Data name="feature_type"><value>${escapeXml(f.featureType)}</value></Data></ExtendedData>${geometry}</Placemark>`
    );
  }
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<kml xmlns="http://www.opengis.net/kml/2.2"><Document>',
    `<name>${escapeXml(meta.title)}</name>`,
    `<description>${escapeXml(`Export du ${meta.generatedAt}`)}</description>`,
    '<Style id="plot"><LineStyle><color>ff22adf6</color><width>2</width></LineStyle><PolyStyle><color>4022adf6</color></PolyStyle></Style>',
    '<Style id="point"><IconStyle><color>ff22adf6</color></IconStyle></Style>',
    '<Style id="poi"><IconStyle><color>ffad448e</color></IconStyle><LineStyle><color>ff8d8c7f</color><width>3</width></LineStyle></Style>',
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

const gpxPt = (tag: string, p: LngLat, info: Partial<VertexInfo> | null, name?: string) => {
  const [lng, lat] = r6(p);
  const parts = [`<${tag} lat="${lat}" lon="${lng}">`];
  if (info?.alt != null) parts.push(`<ele>${info.alt}</ele>`);
  if (info?.t) parts.push(`<time>${escapeXml(info.t)}</time>`);
  if (name) parts.push(`<name>${escapeXml(name)}</name>`);
  if (info?.acc != null) parts.push(`<hdop>${info.acc}</hdop>`);
  parts.push(`</${tag}>`);
  return parts.join('');
};

/**
 * GPX 1.1 (GPS Waypoints, OsmAnd, Garmin): points as waypoints, contours and tracks as tracks.
 * The accuracy in metres goes in `hdop`, the field GPS tools read.
 */
export function toGpx(plots: ExportPlot[], meta: { generatedAt: string; title: string; pois?: ExportPoi[] }): string {
  const wpts: string[] = [];
  const trks: string[] = [];
  for (const p of exportablePlots(plots)) {
    const title = [p.code, p.planteurName].filter(Boolean).join(' — ');
    const info = plotVertexInfo(p);
    const g = p.feature!.geometry;
    if (g.type === 'Point') {
      wpts.push(gpxPt('wpt', g.coordinates, info[0] ?? null, title));
      continue;
    }
    const ring = openRing(g.coordinates[0] as LngLat[]);
    const pts = ring.map((pt, i) => gpxPt('trkpt', pt, info[i] ?? null));
    if (ring.length > 0) pts.push(gpxPt('trkpt', ring[0]!, info[0] ?? null));
    trks.push(`<trk><name>${escapeXml(title)}</name><type>parcelle</type><trkseg>${pts.join('')}</trkseg></trk>`);
  }
  for (const f of meta.pois ?? []) {
    const info = { alt: f.altitudeM, t: f.capturedAt, acc: f.accuracyM };
    if (f.geometry.type === 'Point') wpts.push(gpxPt('wpt', f.geometry.coordinates, info, poiTitle(f)));
    else {
      const pts = f.geometry.coordinates.map((pt) => gpxPt('trkpt', pt, null)).join('');
      trks.push(`<trk><name>${escapeXml(poiTitle(f))}</name><type>${escapeXml(f.featureType)}</type><trkseg>${pts}</trkseg></trk>`);
    }
  }
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="SCPB Survey" xmlns="http://www.topografix.com/GPX/1/1">',
    `<metadata><name>${escapeXml(meta.title)}</name><time>${escapeXml(meta.generatedAt)}</time></metadata>`,
    ...wpts,
    ...trks,
    '</gpx>',
  ].join('\n');
}

const csvCell = (v: string | number | null | undefined) => {
  if (v == null) return '';
  const s = String(v);
  return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const CSV_HEADER = [
  'type',
  'code',
  'nom',
  'planteur',
  'ordre',
  'latitude',
  'longitude',
  'altitude_m',
  'precision_m',
  'heure',
  'origine',
  'justification',
];

/** One line per vertex (plots), per point, and per track vertex (points of interest), for Excel. */
export function toCsv(plots: ExportPlot[], meta: { pois?: ExportPoi[] } = {}): string {
  const rows: Array<Array<string | number | null>> = [CSV_HEADER];
  for (const p of exportablePlots(plots)) {
    const g = p.feature!.geometry;
    const info = plotVertexInfo(p);
    const pts = g.type === 'Point' ? [g.coordinates] : openRing(g.coordinates[0] as LngLat[]);
    pts.forEach((pt, i) => {
      const [lng, lat] = r6(pt);
      const m = info[i];
      rows.push([
        g.type === 'Point' ? 'parcelle_point' : 'parcelle_sommet',
        p.code,
        p.name,
        p.planteurName || null,
        i + 1,
        lat,
        lng,
        m?.alt ?? null,
        m?.acc ?? null,
        m?.t ?? null,
        m?.src ?? null,
        m?.why ?? null,
      ]);
    });
  }
  for (const f of meta.pois ?? []) {
    const pts = f.geometry.type === 'Point' ? [f.geometry.coordinates] : f.geometry.coordinates;
    pts.forEach((pt, i) => {
      const [lng, lat] = r6(pt);
      const single = f.geometry.type === 'Point';
      rows.push([
        f.featureType,
        null,
        f.label || f.typeLabel,
        null,
        i + 1,
        lat,
        lng,
        single ? f.altitudeM : null,
        single ? f.accuracyM : null,
        f.capturedAt,
        null,
        null,
      ]);
    });
  }
  // BOM so Excel opens the accents correctly.
  return '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
}
