import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useCanActOnSite } from '../../src/data/siteAccess';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { AppHeader, AppScreen, EmptyState, PrimaryButton, ReadOnlySiteBanner, SemanticIcon } from '../../src/components/common';
import { colors, radius, spacing, typography } from '../../src/theme';
import { useSiteContext } from '../../src/stores/useSiteContext';
import { useAuthStore } from '../../src/stores/useAuthStore';
import { getSiteById, listMapFeatures } from '../../src/data';
import { Routes, useSmartBack } from '../../src/navigation';
import { haptics } from '../../src/utils/haptics';
import {
  INFRASTRUCTURE_TYPES,
  isInfrastructure,
  mapFeatureTypeInfo,
  type MapFeature,
} from '../../src/mapping/mapFeatures';
import { formatPlantationPosition } from '../../src/mapping/plantationPosition';

/**
 * Infrastructures of the site (water points, schools, health centres, stores), shared by the
 * agents of the site whatever the cooperative; they also show on the site map.
 */
export default function InfrastructuresScreen() {
  const router = useRouter();
  const { goBack } = useSmartBack();
  const params = useLocalSearchParams<{ siteId?: string }>();
  const currentSiteId = useSiteContext((s) => s.currentSiteId);
  const siteId = params.siteId || currentSiteId || null;
  const canAct = useCanActOnSite(siteId);
  const { user, profile } = useAuthStore();
  const accountId = user?.id || profile?.id || 'local-account';

  const [items, setItems] = useState<MapFeature[]>([]);
  const [siteName, setSiteName] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        setLoading(true);
        try {
          const [features, site] = await Promise.all([
            listMapFeatures({ siteId }).catch(() => [] as MapFeature[]),
            siteId ? getSiteById(accountId, siteId).catch(() => null) : Promise.resolve(null),
          ]);
          if (!alive) return;
          setItems(features.filter((f) => isInfrastructure(f.featureType)));
          setSiteName(site?.name ?? null);
        } finally {
          if (alive) setLoading(false);
        }
      })();
      return () => {
        alive = false;
      };
    }, [siteId, accountId])
  );

  const add = () => {
    haptics.selection();
    router.push({ pathname: Routes.mapFeatureForm, params: siteId ? { siteId } : {} } as never);
  };

  const open = (f: MapFeature) => {
    haptics.selection();
    router.push({ pathname: Routes.mapFeatureForm, params: { featureId: f.id } } as never);
  };

  // Grouped by type, in the order of the type list.
  const groups = INFRASTRUCTURE_TYPES.map((t) => ({ type: t, items: items.filter((f) => f.featureType === t.id) })).filter(
    (g) => g.items.length > 0
  );

  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader title="Infrastructures" subtitle={siteName ?? undefined} onBack={goBack} />
      <ScrollView contentContainerStyle={styles.container}>
        {loading ? (
          <ActivityIndicator color={colors.vert} />
        ) : !siteId ? (
          <EmptyState semanticIcon="map" title="Aucun site" description="Ouvrez d’abord un site." />
        ) : items.length === 0 ? (
          <EmptyState
            semanticIcon="map"
            title="Aucune infrastructure"
            description="Relevez les points d’eau, écoles, centres de santé et magasins du site."
            actionTitle="Ajouter une infrastructure"
            onAction={add}
          />
        ) : (
          <>
            {groups.map((g) => (
              <View key={g.type.id} style={styles.group}>
                <View style={styles.groupHeader}>
                  <View style={[styles.dot, { backgroundColor: g.type.color }]} />
                  <Text style={styles.groupTitle}>
                    {g.type.label} ({g.items.length})
                  </Text>
                </View>
                {g.items.map((f) => (
                  <Pressable
                    key={f.id}
                    style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                    onPress={() => open(f)}
                    accessibilityRole="button"
                    accessibilityLabel={f.label || mapFeatureTypeInfo(f.featureType).label}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowTitle}>{f.label || mapFeatureTypeInfo(f.featureType).label}</Text>
                      {f.geometry.type === 'Point' ? (
                        <Text style={styles.rowMeta}>
                          {formatPlantationPosition({ lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] })}
                          {f.accuracyM != null ? ` · ${Math.round(f.accuracyM)} m` : ''}
                        </Text>
                      ) : null}
                    </View>
                    <SemanticIcon name="next" size={18} color={colors.texteSecondaire} />
                  </Pressable>
                ))}
              </View>
            ))}
            {canAct ? <PrimaryButton title="Ajouter une infrastructure" onPress={add} /> : <ReadOnlySiteBanner />}
          </>
        )}
      </ScrollView>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.m, paddingBottom: spacing.xxl, gap: spacing.m },
  group: { gap: spacing.xs },
  groupHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.s },
  dot: { width: 12, height: 12, borderRadius: 6 },
  groupTitle: { ...typography.presets.titleSmall, fontFamily: typography.fontFamily.bold, color: colors.texte },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.s,
    minHeight: 56,
    padding: spacing.s,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.bordure,
    backgroundColor: colors.blanc,
  },
  pressed: { opacity: 0.7 },
  rowTitle: { ...typography.presets.labelLarge, fontFamily: typography.fontFamily.semibold, color: colors.texte },
  rowMeta: { ...typography.presets.labelSmall, color: colors.texteSecondaire },
});
