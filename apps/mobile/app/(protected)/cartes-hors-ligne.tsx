import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { AppHeader, AppScreen, PrimaryButton, SecondaryButton, SemanticIcon } from '../../src/components/common';
import { colors, radius, spacing, typography } from '../../src/theme';
import { useSiteContext } from '../../src/stores/useSiteContext';
import { listSiteMapPlots } from '../../src/data';
import { useSmartBack } from '../../src/navigation';
import {
  AVERAGE_TILE_BYTES,
  OFFLINE_MAX_ZOOM,
  OFFLINE_MIN_ZOOM,
  boundsAreaKm2,
  boundsOf,
  fitMaxZoom,
  tileCount,
  type LngLatBounds,
} from '../../src/mapping/basemaps';
import type { LngLat } from '../../src/mapping/geometry';
import {
  SATELLITE_BASEMAP,
  deleteOfflineArea,
  downloadOfflineArea,
  importMbtilesFile,
  isMapAvailable,
  listOfflineAreas,
  removeImportedLayer,
  useMapPrefs,
  type OfflineArea,
} from '../../src/mapping/offlineMaps';
import { useGpsStream } from '../../src/mapping/useGpsStream';
import { haptics } from '../../src/utils/haptics';

const SITE_MARGIN_M = 500;
const AROUND_ME_RADIUS_M = 2000;

const fmtMb = (bytes: number) => `${(bytes / 1_000_000).toFixed(bytes < 10_000_000 ? 1 : 0).replace('.', ',')} Mo`;

/**
 * Offline maps, as in KoboCollect: satellite areas downloaded while online, and MBTiles files
 * (prepared with QGIS, MOBAC…) imported on the phone. Both work with no network in the field.
 */
export default function CartesHorsLigneScreen() {
  const { goBack } = useSmartBack();
  const params = useLocalSearchParams<{ siteId?: string }>();
  const currentSiteId = useSiteContext((s) => s.currentSiteId);
  const siteId = params.siteId || currentSiteId || null;
  const { layers, load } = useMapPrefs();
  const gps = useGpsStream();
  const available = isMapAvailable();

  const [areas, setAreas] = useState<OfflineArea[]>([]);
  const [sitePositions, setSitePositions] = useState<LngLat[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<Record<string, number>>({});

  const refresh = useCallback(async () => {
    setAreas(await listOfflineAreas().catch(() => []));
  }, []);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        setLoading(true);
        try {
          await load();
          const plots = await listSiteMapPlots(siteId).catch(() => []);
          const positions: LngLat[] = [];
          for (const p of plots) {
            const g = p.feature?.geometry;
            if (!g) continue;
            if (g.type === 'Point') positions.push(g.coordinates);
            else for (const ring of g.coordinates) positions.push(...ring);
          }
          if (!alive) return;
          setSitePositions(positions);
          await refresh();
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
    }, [siteId])
  );

  // Refresh the list while a download runs.
  useEffect(() => {
    if (!areas.some((a) => a.state === 'active')) return;
    const t = setInterval(() => void refresh(), 3000);
    return () => clearInterval(t);
  }, [areas, refresh]);

  const startDownload = (name: string, bounds: LngLatBounds) => {
    const maxZoom = fitMaxZoom(bounds, OFFLINE_MIN_ZOOM, OFFLINE_MAX_ZOOM);
    if (maxZoom == null) {
      Alert.alert('Zone trop grande', 'Choisissez une zone plus petite.');
      return;
    }
    const tiles = tileCount(bounds, OFFLINE_MIN_ZOOM, maxZoom);
    const detail =
      `Surface ≈ ${Math.max(1, Math.round(boundsAreaKm2(bounds)))} km², zoom ${OFFLINE_MIN_ZOOM} à ${maxZoom}` +
      `${maxZoom < OFFLINE_MAX_ZOOM ? ' (limité pour rester raisonnable)' : ''}.\n` +
      `${tiles.toLocaleString('fr-FR')} images, environ ${fmtMb(tiles * AVERAGE_TILE_BYTES)}. ` +
      'Faites-le en Wi-Fi si possible.';
    Alert.alert(`Télécharger « ${name} » ?`, detail, [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Télécharger',
        onPress: async () => {
          setBusy(true);
          try {
            await downloadOfflineArea(
              { name, bounds, minZoom: OFFLINE_MIN_ZOOM, maxZoom },
              (packId, pct, state) => {
                setProgress((p) => ({ ...p, [packId]: pct }));
                if (state === 'complete') {
                  haptics.notificationSuccess();
                  void refresh();
                }
              },
              (message) => Alert.alert('Téléchargement interrompu', message)
            );
            await refresh();
          } catch (e) {
            Alert.alert('Téléchargement impossible', e instanceof Error ? e.message : 'Erreur inconnue.');
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  };

  const siteBounds = boundsOf(sitePositions, SITE_MARGIN_M);
  const here: LngLat | null = gps.lastFix ? [gps.lastFix.longitude, gps.lastFix.latitude] : null;
  const aroundMe = here ? boundsOf([here], AROUND_ME_RADIUS_M) : null;

  const onImport = async () => {
    setBusy(true);
    try {
      const layer = await importMbtilesFile();
      if (layer) {
        haptics.notificationSuccess();
        Alert.alert('Fichier importé', `« ${layer.name} » apparaît maintenant dans les fonds de carte.`);
      }
    } catch (e) {
      Alert.alert('Import impossible', e instanceof Error ? e.message : 'Erreur inconnue.');
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = (label: string, run: () => Promise<void>) =>
    Alert.alert('Supprimer', `Supprimer « ${label} » de ce téléphone ?`, [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Supprimer',
        style: 'destructive',
        onPress: async () => {
          try {
            await run();
            await refresh();
          } catch (e) {
            Alert.alert('Erreur', e instanceof Error ? e.message : 'Suppression impossible.');
          }
        },
      },
    ]);

  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader title="Cartes hors ligne" subtitle="Fonds de carte utilisables sans réseau" onBack={goBack} />
      {!available ? (
        <View style={[styles.card, { margin: spacing.m }]}>
          <Text style={styles.body}>
            La carte n’est pas disponible dans cette version de l’application. Installez la nouvelle version.
          </Text>
        </View>
      ) : loading ? (
        <ActivityIndicator color={colors.vert} style={{ marginTop: spacing.l }} />
      ) : (
        <ScrollView contentContainerStyle={styles.container}>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Télécharger l’imagerie satellite</Text>
            <Text style={styles.hint}>
              À faire avec du réseau, avant d’aller sur le terrain. Source : {SATELLITE_BASEMAP.attribution}.
            </Text>
            <PrimaryButton
              title={siteBounds ? 'Zone des parcelles du site' : 'Zone du site (aucune parcelle relevée)'}
              onPress={() => siteBounds && startDownload('Parcelles du site', siteBounds)}
              disabled={!siteBounds || busy}
            />
            <SecondaryButton
              title={aroundMe ? 'Autour de ma position (2 km)' : 'Autour de ma position (en attente du GPS)'}
              onPress={() => aroundMe && startDownload('Autour de ma position', aroundMe)}
              disabled={!aroundMe || busy}
            />
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Zones téléchargées</Text>
            {areas.length === 0 ? (
              <Text style={styles.hint}>Aucune zone pour l’instant.</Text>
            ) : (
              areas.map((a) => {
                const pct = Math.round(progress[a.id] ?? a.percentage);
                return (
                  <View key={a.id} style={styles.row}>
                    <SemanticIcon name={a.state === 'complete' ? 'success' : 'download'} size={20} color={colors.vert} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowTitle}>{a.name}</Text>
                      <Text style={styles.hint}>
                        {a.state === 'complete'
                          ? `Prête · ${fmtMb(a.sizeBytes)} · zoom jusqu’à ${a.maxZoom}`
                          : `${pct} % téléchargés${a.state === 'inactive' ? ' (en pause)' : ''}`}
                      </Text>
                    </View>
                    <SecondaryButton title="Supprimer" onPress={() => confirmDelete(a.name, () => deleteOfflineArea(a.id))} />
                  </View>
                );
              })
            )}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Fichiers MBTiles</Text>
            <Text style={styles.hint}>
              Comme dans KoboCollect : un fond de carte préparé sur ordinateur (QGIS, MOBAC…) au format MBTiles
              image, copié sur le téléphone puis importé ici.
            </Text>
            {layers.map((l) => (
              <View key={l.id} style={styles.row}>
                <SemanticIcon name="layers" size={20} color={colors.vert} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>{l.name}</Text>
                  <Text style={styles.hint}>
                    {l.format.toUpperCase()} · zoom {l.minzoom} à {l.maxzoom}
                    {l.sizeBytes ? ` · ${fmtMb(l.sizeBytes)}` : ''}
                  </Text>
                </View>
                <SecondaryButton title="Supprimer" onPress={() => confirmDelete(l.name, () => removeImportedLayer(l.id))} />
              </View>
            ))}
            <SecondaryButton title="Importer un fichier MBTiles" onPress={() => void onImport()} disabled={busy} />
          </View>
        </ScrollView>
      )}
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.m, paddingBottom: spacing.xxl, gap: spacing.m },
  card: {
    backgroundColor: colors.blanc,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.bordure,
    padding: spacing.m,
    gap: spacing.s,
  },
  cardTitle: {
    ...typography.presets.titleSmall,
    fontFamily: typography.fontFamily.bold,
    color: colors.texte,
  },
  body: { ...typography.presets.bodySmall, color: colors.texte, lineHeight: 20 },
  hint: { ...typography.presets.labelSmall, color: colors.texteSecondaire, lineHeight: 18 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.s, paddingVertical: spacing.xs },
  rowTitle: { ...typography.presets.bodyMedium, color: colors.texte, fontFamily: typography.fontFamily.bold },
});
