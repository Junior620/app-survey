import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { AppHeader, AppScreen, SemanticIcon, StatusChip } from '../../src/components/common';
import { ParcelMap, PLOT_STATUS_COLOR, type MapPlot, type MapPoi } from '../../src/components/mapping/ParcelMap';
import { colors, radius, spacing, typography } from '../../src/theme';
import { useAuthStore } from '../../src/stores/useAuthStore';
import { useSiteContext } from '../../src/stores/useSiteContext';
import { getSiteById, listMapFeatures, listSiteMapPlots, type SiteMapPlot } from '../../src/data';
import { isShownOnMap, mapFeatureTypeInfo, type MapFeature } from '../../src/mapping/mapFeatures';
import { Routes, useSmartBack, useSmartNavigation } from '../../src/navigation';
import { formatHa, mappingStatusChip, mappingStatusLabel } from '../../src/mapping/labels';
import { shareParcelExport } from '../../src/mapping/exportPlots';
import { useGpsStream } from '../../src/mapping/useGpsStream';
import type { ExportFormat, ExportPoi } from '../../src/mapping/geoExport';
import { haptics } from '../../src/utils/haptics';
import { plural } from '../../src/utils/format';

const EXPORT_FORMATS: Array<{ id: ExportFormat; label: string; hint: string }> = [
  { id: 'kml', label: 'KML', hint: 'Google Earth' },
  { id: 'geojson', label: 'GeoJSON', hint: 'QGIS, dossiers EUDR' },
  { id: 'gpx', label: 'GPX', hint: 'GPS Waypoints, OsmAnd, Garmin' },
  { id: 'csv', label: 'CSV', hint: 'Excel : un point par ligne' },
];

const LEGEND: Array<{ status: string; label: string }> = [
  { status: 'contour_complete', label: 'Cartographiée' },
  { status: 'not_started', label: 'Position seule' },
];

/** All the mapped plots of a site on the map, like the KoboCollect "view data on map". */
export default function ParcellesCarteScreen() {
  const router = useRouter();
  const { goBack } = useSmartBack();
  const nav = useSmartNavigation();
  const params = useLocalSearchParams<{ siteId?: string }>();
  const currentSiteId = useSiteContext((s) => s.currentSiteId);
  const siteId = params.siteId || currentSiteId || null;
  const { user, profile } = useAuthStore();
  const accountId = user?.id || profile?.id || 'local-account';

  const [plots, setPlots] = useState<SiteMapPlot[]>([]);
  const [siteName, setSiteName] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [features, setFeatures] = useState<MapFeature[]>([]);
  const [selectedPoiId, setSelectedPoiId] = useState<string | null>(null);
  const gps = useGpsStream();

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        setLoading(true);
        try {
          const [rows, site, poi] = await Promise.all([
            listSiteMapPlots(siteId),
            siteId ? getSiteById(accountId, siteId).catch(() => null) : Promise.resolve(null),
            listMapFeatures({ siteId }).catch(() => [] as MapFeature[]),
          ]);
          if (!alive) return;
          setPlots(rows);
          setFeatures(poi.filter((f) => isShownOnMap(f.featureType)));
          setSiteName(site?.name ?? null);
        } finally {
          if (alive) setLoading(false);
        }
      })();
      void gps.start();
      return () => {
        alive = false;
        gps.stop();
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [siteId, accountId])
  );

  const mapPlots: MapPlot[] = useMemo(
    () =>
      plots
        .filter((p) => p.feature)
        .map((p) => ({ id: p.id, label: p.code, mappingStatus: p.mappingStatus, feature: p.feature! })),
    [plots]
  );
  const selected = plots.find((p) => p.id === selectedId) ?? null;
  const mapPois: MapPoi[] = useMemo(
    () =>
      features.map((f) => ({
        id: f.id,
        label: f.label || mapFeatureTypeInfo(f.featureType).label,
        color: mapFeatureTypeInfo(f.featureType).color,
        geometry: f.geometry,
      })),
    [features]
  );
  const exportPois: ExportPoi[] = useMemo(
    () =>
      features.map((f) => ({
        id: f.id,
        featureType: f.featureType,
        typeLabel: mapFeatureTypeInfo(f.featureType).label,
        label: f.label,
        geometry: f.geometry,
        accuracyM: f.accuracyM,
        altitudeM: f.altitudeM,
        capturedAt: f.capturedAt,
      })),
    [features]
  );
  const selectedPoi = features.find((f) => f.id === selectedPoiId) ?? null;
  const usedTypes = useMemo(
    () => Array.from(new Set(features.map((f) => f.featureType))).map((t) => mapFeatureTypeInfo(t)),
    [features]
  );

  const addPoi = () =>
    router.push({ pathname: Routes.mapFeatureForm, params: siteId ? { siteId } : {} } as never);
  const current = gps.lastFix
    ? { position: [gps.lastFix.longitude, gps.lastFix.latitude] as [number, number], accuracy: gps.lastFix.accuracy }
    : null;

  const runExport = async (format: ExportFormat) => {
    setExporting(true);
    try {
      setExportOpen(false);
      const n = await shareParcelExport(plots, format, siteName, exportPois);
      haptics.notificationSuccess();
      if (n < plots.length) {
        Alert.alert('Export', `${plural(n, 'parcelle exportée', 'parcelles exportées')}. ${plural(plots.length - n, 'autre n’est pas encore cartographiée', 'autres ne sont pas encore cartographiées')}.`);
      }
    } catch (e) {
      Alert.alert('Export impossible', e instanceof Error ? e.message : 'Erreur inconnue.');
    } finally {
      setExporting(false);
    }
  };

  // Android alerts take three buttons at most: the four formats go in a small sheet.
  const askExport = () => setExportOpen((o) => !o);

  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader
        title="Carte des parcelles"
        subtitle={`${plural(mapPlots.length, 'cartographiée', 'cartographiées')} sur ${plots.length}${siteName ? ` · ${siteName}` : ''}`}
        onBack={goBack}
        rightActions={
          <View style={styles.headerActions}>
            <HeaderButton
              icon="layers"
              label="Cartes hors ligne"
              onPress={() =>
                router.push({ pathname: Routes.cartesHorsLigne, params: siteId ? { siteId } : {} } as never)
              }
            />
            <HeaderButton icon="add" label="Ajouter une infrastructure" onPress={addPoi} />
            <HeaderButton icon="exportFile" label="Exporter" onPress={askExport} disabled={exporting} />
          </View>
        }
      />
      {loading ? (
        <ActivityIndicator color={colors.vert} style={{ marginTop: spacing.l }} />
      ) : (
        <View style={styles.body}>
          <ParcelMap
            height="fill"
            plots={mapPlots}
            pois={mapPois}
            onPlotPress={(id) => {
              setSelectedPoiId(null);
              setSelectedId(id);
            }}
            onPoiPress={(id) => {
              setSelectedId(null);
              setSelectedPoiId(id);
            }}
            onMapPress={() => {
              setSelectedId(null);
              setSelectedPoiId(null);
            }}
            current={current}
            fitKey={siteId ?? 'all'}
          />
          <View style={styles.legend}>
            {LEGEND.map((l) => (
              <View key={l.status} style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: PLOT_STATUS_COLOR[l.status] }]} />
                <Text style={styles.legendText}>{l.label}</Text>
              </View>
            ))}
            {usedTypes.map((t) => (
              <View key={t.id} style={styles.legendItem}>
                <View style={[styles.legendDot, styles.legendPoi, { backgroundColor: t.color }]} />
                <Text style={styles.legendText}>{t.label}</Text>
              </View>
            ))}
          </View>
          {exportOpen ? (
            <View style={styles.sheet}>
              <Text style={styles.sheetTitle}>Exporter les parcelles et les infrastructures</Text>
              {EXPORT_FORMATS.map((f) => (
                <Pressable
                  key={f.id}
                  style={styles.formatRow}
                  onPress={() => void runExport(f.id)}
                  disabled={exporting}
                  accessibilityRole="button"
                >
                  <Text style={styles.formatLabel}>{f.label}</Text>
                  <Text style={styles.meta}>{f.hint}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          {selectedPoi ? (
            <View style={styles.sheet}>
              <Text style={styles.sheetTitle}>
                {mapFeatureTypeInfo(selectedPoi.featureType).label}
                {selectedPoi.label ? ` — ${selectedPoi.label}` : ''}
              </Text>
              <Text style={styles.meta}>
                {selectedPoi.geometry.type === 'Point'
                  ? `${selectedPoi.geometry.coordinates[1].toFixed(6)}, ${selectedPoi.geometry.coordinates[0].toFixed(6)}`
                  : `${selectedPoi.geometry.coordinates.length} points`}
                {selectedPoi.accuracyM != null ? ` · ± ${selectedPoi.accuracyM} m` : ''}
              </Text>
              {selectedPoi.featureType !== 'maison' ? (
                <Pressable
                  style={styles.open}
                  onPress={() =>
                    router.push({ pathname: Routes.mapFeatureForm, params: { featureId: selectedPoi.id } } as never)
                  }
                  accessibilityRole="button"
                >
                  <Text style={styles.openText}>Modifier</Text>
                  <SemanticIcon name="next" size={18} color={colors.blanc} />
                </Pressable>
              ) : null}
            </View>
          ) : mapPlots.length === 0 ? (
            <View style={styles.sheet}>
              <Text style={styles.sheetTitle}>Aucune parcelle cartographiée</Text>
              <Text style={styles.meta}>
                Relevez une parcelle depuis sa fiche (« Lancer le Mapping ») pour la voir ici.
              </Text>
            </View>
          ) : selected ? (
            <View style={styles.sheet}>
              <Text style={styles.sheetTitle}>
                {selected.code} — {selected.name}
              </Text>
              <Text style={styles.meta}>
                {selected.planteurName || 'Planteur —'} · estimée {formatHa(selected.superficieDeclareeHa)}
                {selected.geometryAreaHa != null ? ` · mesurée ${formatHa(selected.geometryAreaHa)}` : ''}
              </Text>
              <StatusChip
                status={mappingStatusChip(selected.mappingStatus)}
                label={mappingStatusLabel(selected.mappingStatus)}
                style={{ alignSelf: 'flex-start' }}
              />
              <Pressable
                style={styles.open}
                onPress={() => {
                  haptics.selection();
                  void nav.openParcelle({
                    planteurId: selected.planteurId,
                    parcelleId: selected.id,
                    siteId: selected.siteId,
                  });
                }}
                accessibilityRole="button"
              >
                <Text style={styles.openText}>Ouvrir la parcelle</Text>
                <SemanticIcon name="next" size={18} color={colors.blanc} />
              </Pressable>
            </View>
          ) : null}
        </View>
      )}
    </AppScreen>
  );
}

function HeaderButton(props: {
  icon: 'layers' | 'exportFile' | 'add';
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={() => {
        haptics.selection();
        props.onPress();
      }}
      disabled={props.disabled}
      style={[styles.headerButton, props.disabled && { opacity: 0.5 }]}
      accessibilityRole="button"
      accessibilityLabel={props.label}
    >
      <SemanticIcon name={props.icon} size={22} color={colors.texte} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1, padding: spacing.s, gap: spacing.s },
  headerActions: { flexDirection: 'row', gap: spacing.xs },
  headerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.m, paddingHorizontal: spacing.xs },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 12, height: 12, borderRadius: 6 },
  legendPoi: { borderWidth: 2, borderColor: colors.blanc },
  formatRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.s,
    paddingVertical: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.bordure,
  },
  formatLabel: { ...typography.presets.labelLarge, color: colors.texte, fontFamily: typography.fontFamily.bold, width: 80 },
  legendText: { ...typography.presets.labelSmall, color: colors.texteSecondaire },
  sheet: {
    backgroundColor: colors.blanc,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.bordure,
    padding: spacing.m,
    gap: spacing.s,
  },
  sheetTitle: {
    ...typography.presets.titleSmall,
    fontFamily: typography.fontFamily.bold,
    color: colors.texte,
  },
  meta: { ...typography.presets.bodySmall, color: colors.texteSecondaire },
  open: {
    minHeight: 44,
    borderRadius: radius.m,
    backgroundColor: colors.vert,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.s,
  },
  openText: { ...typography.presets.labelLarge, color: colors.blanc, fontFamily: typography.fontFamily.bold },
});
