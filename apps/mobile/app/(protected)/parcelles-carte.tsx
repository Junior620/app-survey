import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { AppHeader, AppScreen, SemanticIcon, StatusChip } from '../../src/components/common';
import { ParcelMap, PLOT_STATUS_COLOR, type MapPlot } from '../../src/components/mapping/ParcelMap';
import { colors, radius, spacing, typography } from '../../src/theme';
import { useAuthStore } from '../../src/stores/useAuthStore';
import { useSiteContext } from '../../src/stores/useSiteContext';
import { getSiteById, listSiteMapPlots, type SiteMapPlot } from '../../src/data';
import { Routes, useSmartBack, useSmartNavigation } from '../../src/navigation';
import { formatHa, mappingStatusChip, mappingStatusLabel } from '../../src/mapping/labels';
import { shareParcelExport } from '../../src/mapping/exportPlots';
import { useGpsStream } from '../../src/mapping/useGpsStream';
import type { ExportFormat } from '../../src/mapping/geoExport';
import { haptics } from '../../src/utils/haptics';

const LEGEND: Array<{ status: string; label: string }> = [
  { status: 'validated', label: 'Validée' },
  { status: 'pending_validation', label: 'À valider' },
  { status: 'point_only', label: 'Relevée, non soumise' },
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
  const gps = useGpsStream();

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        setLoading(true);
        try {
          const [rows, site] = await Promise.all([
            listSiteMapPlots(siteId),
            siteId ? getSiteById(accountId, siteId).catch(() => null) : Promise.resolve(null),
          ]);
          if (!alive) return;
          setPlots(rows);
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
  const current = gps.lastFix
    ? { position: [gps.lastFix.longitude, gps.lastFix.latitude] as [number, number], accuracy: gps.lastFix.accuracy }
    : null;

  const runExport = async (format: ExportFormat) => {
    setExporting(true);
    try {
      const n = await shareParcelExport(plots, format, siteName);
      haptics.notificationSuccess();
      if (n < plots.length) {
        Alert.alert('Export', `${n} parcelle(s) exportée(s). ${plots.length - n} ne sont pas encore cartographiées.`);
      }
    } catch (e) {
      Alert.alert('Export impossible', e instanceof Error ? e.message : 'Erreur inconnue.');
    } finally {
      setExporting(false);
    }
  };

  const askExport = () =>
    Alert.alert('Exporter les parcelles', 'GeoJSON pour QGIS et les dossiers EUDR, KML pour Google Earth.', [
      { text: 'Annuler', style: 'cancel' },
      { text: 'KML', onPress: () => void runExport('kml') },
      { text: 'GeoJSON', onPress: () => void runExport('geojson') },
    ]);

  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader
        title="Carte des parcelles"
        subtitle={`${mapPlots.length} cartographiée(s) sur ${plots.length}${siteName ? ` · ${siteName}` : ''}`}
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
            onPlotPress={setSelectedId}
            onMapPress={() => setSelectedId(null)}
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
          </View>
          {mapPlots.length === 0 ? (
            <View style={styles.sheet}>
              <Text style={styles.sheetTitle}>Aucune parcelle cartographiée</Text>
              <Text style={styles.meta}>
                Relevez une parcelle depuis sa fiche (« Relever la parcelle ») pour la voir ici.
              </Text>
            </View>
          ) : selected ? (
            <View style={styles.sheet}>
              <Text style={styles.sheetTitle}>
                {selected.code} — {selected.name}
              </Text>
              <Text style={styles.meta}>
                {selected.planteurName || 'Planteur —'} · déclarée {formatHa(selected.superficieDeclareeHa)}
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
  icon: 'layers' | 'exportFile';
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
