import { verticesOf, type MappedParcel } from '../domain/parcels';
import { csvCell } from './csv';
import { formatDateTime } from './format';

/**
 * Plots for a mapping software (QGIS, ArcGIS, Google Earth…). GeoJSON is always WGS 84 (EPSG:4326),
 * longitude first. Column names without accents: some software cuts or breaks them.
 */
export function parcelsGeoJson(parcels: readonly MappedParcel[]): string {
  return JSON.stringify(
    {
      type: 'FeatureCollection',
      features: parcels
        .filter((p) => p.geometry)
        .map((p) => ({
          type: 'Feature',
          id: p.id,
          geometry: p.geometry,
          properties: {
            code_parcelle: p.code,
            nom_parcelle: p.name,
            code_planteur: p.planterCode,
            planteur: p.planterName,
            site: p.siteName || null,
            type: p.kind,
            contour_valide: p.kind === 'contour' ? p.valid : null,
            // As on screen: the area of an outline that crosses itself means nothing.
            surface_ha: p.kind === 'contour' && p.valid ? p.measuredHa : null,
            releve_le: p.capturedAt,
          },
        })),
    },
    null,
    1
  );
}

/** A coordinate as every GPS and mapping software reads it: a dot, six decimals (about 10 cm). */
export const coordinate = (v: number) => v.toFixed(6);

/** One line per point of each outline, for a spreadsheet. */
export function parcelPointsCsv(parcels: readonly MappedParcel[]): string {
  const head = ['Code parcelle', 'Nom parcelle', 'Code planteur', 'Planteur', 'Site', 'Type', 'Tracé', 'Point', 'Latitude (WGS 84)', 'Longitude (WGS 84)', 'Relevé le (heure de Douala)'].map(csvCell);
  const lines = parcels.flatMap((p) =>
    p.geometry
      ? verticesOf(p.geometry).flatMap((trace, i) =>
          trace.points.map(([lat, lng], n) => [
            ...[p.code, p.name, p.planterCode, p.planterName, p.siteName, p.kind === 'point' ? 'Point GPS' : trace.hole ? 'Trou' : 'Contour'].map(csvCell),
            i + 1,
            n + 1,
            // Not through csvCell: a negative number is no formula.
            coordinate(lat),
            coordinate(lng),
            csvCell(p.capturedAt ? formatDateTime(p.capturedAt) : ''),
          ])
        )
      : []
  );
  return `\ufeff${[head, ...lines].map((l) => l.join(';')).join('\r\n')}\r\n`;
}

export function download(content: string, mime: string, filename: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** « parcelles-NKG-0001-P1-2026-12-29.geojson »: a code only, never a planter's name. */
export function exportName(label: string | null, extension: string, day = new Date().toISOString().slice(0, 10)): string {
  const clean = (label ?? '').normalize('NFD').replace(/\p{M}/gu, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `parcelles-${clean ? `${clean}-` : ''}${day}.${extension}`;
}
