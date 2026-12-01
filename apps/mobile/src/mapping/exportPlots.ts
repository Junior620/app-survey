import * as FileSystem from 'expo-file-system/legacy';
import {
  exportFileName,
  exportablePlots,
  toCsv,
  toGeoJson,
  toGpx,
  toKml,
  type ExportFormat,
  type ExportPlot,
  type ExportPoi,
} from './geoExport';

const MIME: Record<ExportFormat, string> = {
  geojson: 'application/geo+json',
  kml: 'application/vnd.google-earth.kml+xml',
  gpx: 'application/gpx+xml',
  csv: 'text/csv',
};

/**
 * Writes the mapped plots (and the points of interest) to a GeoJSON, KML, GPX or CSV file and
 * opens the Android share sheet (e-mail, WhatsApp, Drive…). Returns the number of plots written.
 */
export async function shareParcelExport(
  plots: ExportPlot[],
  format: ExportFormat,
  siteLabel: string | null,
  pois: ExportPoi[] = []
): Promise<number> {
  const exportable = exportablePlots(plots);
  if (exportable.length === 0 && pois.length === 0) throw new Error('Aucune parcelle cartographiée à exporter.');
  const generatedAt = new Date();
  const iso = generatedAt.toISOString();
  const title = `Parcelles ${siteLabel ?? 'tous sites'}`;
  const content =
    format === 'geojson'
      ? toGeoJson(exportable, { generatedAt: iso, pois })
      : format === 'kml'
        ? toKml(exportable, { generatedAt: iso, title, pois })
        : format === 'gpx'
          ? toGpx(exportable, { generatedAt: iso, title, pois })
          : toCsv(exportable, { pois });
  const uri = `${FileSystem.cacheDirectory ?? ''}${exportFileName(siteLabel, format, generatedAt)}`;
  await FileSystem.writeAsStringAsync(uri, content);
  // Loaded on demand: a build made before this feature has no sharing module.
  const Sharing = await import('expo-sharing').catch(() => null);
  if (!Sharing || !(await Sharing.isAvailableAsync())) {
    throw new Error('Le partage de fichiers n’est pas disponible sur ce téléphone.');
  }
  await Sharing.shareAsync(uri, { mimeType: MIME[format], dialogTitle: 'Exporter les parcelles' });
  return exportable.length;
}
