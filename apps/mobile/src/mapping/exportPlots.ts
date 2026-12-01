import * as FileSystem from 'expo-file-system/legacy';
import { exportFileName, exportablePlots, toGeoJson, toKml, type ExportFormat, type ExportPlot } from './geoExport';

const MIME: Record<ExportFormat, string> = {
  geojson: 'application/geo+json',
  kml: 'application/vnd.google-earth.kml+xml',
};

/**
 * Writes the mapped plots to a GeoJSON or KML file and opens the Android share sheet
 * (e-mail, WhatsApp, Drive…). Returns the number of plots written.
 */
export async function shareParcelExport(
  plots: ExportPlot[],
  format: ExportFormat,
  siteLabel: string | null
): Promise<number> {
  const exportable = exportablePlots(plots);
  if (exportable.length === 0) throw new Error('Aucune parcelle cartographiée à exporter.');
  const generatedAt = new Date();
  const content =
    format === 'geojson'
      ? toGeoJson(exportable, { generatedAt: generatedAt.toISOString() })
      : toKml(exportable, {
          generatedAt: generatedAt.toISOString(),
          title: `Parcelles ${siteLabel ?? 'tous sites'}`,
        });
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
