import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  AppHeader,
  AppScreen,
  EmptyState,
  SemanticIcon,
  StatusChip,
} from '../../src/components/common';
import { colors, radius, spacing, typography } from '../../src/theme';
import { useAuthStore } from '../../src/stores/useAuthStore';
import { useSiteContext } from '../../src/stores/useSiteContext';
import { canValidateMapping, listParcellesForMapping, type MappingListItem } from '../../src/data';
import { Routes, useSmartBack, useSmartNavigation } from '../../src/navigation';
import { formatHa, mappingStatusChip, mappingStatusLabel } from '../../src/mapping/labels';
import { haptics } from '../../src/utils/haptics';

type Filter = 'todo' | 'pending' | 'all';

/**
 * Site mapping: the active plots of the site with their mapping status. Opens the plot,
 * where the GPS capture and (for site managers) the validation are.
 */
export default function MappingSiteScreen() {
  const { goBack } = useSmartBack();
  const nav = useSmartNavigation();
  const router = useRouter();
  const params = useLocalSearchParams<{ siteId?: string }>();
  const currentSiteId = useSiteContext((s) => s.currentSiteId);
  const siteId = params.siteId || currentSiteId || null;
  const role = useAuthStore((s) => s.userRole);
  const validator = canValidateMapping(role);

  const [items, setItems] = useState<MappingListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>(validator ? 'pending' : 'todo');

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        setLoading(true);
        try {
          const rows = await listParcellesForMapping(siteId);
          if (alive) setItems(rows);
        } finally {
          if (alive) setLoading(false);
        }
      })();
      return () => {
        alive = false;
      };
    }, [siteId])
  );

  const counts = useMemo(
    () => ({
      todo: items.filter((i) => i.mappingStatus !== 'validated' && i.mappingStatus !== 'pending_validation').length,
      pending: items.filter((i) => i.mappingStatus === 'pending_validation').length,
      all: items.length,
    }),
    [items]
  );
  const visible = items.filter((i) =>
    filter === 'all'
      ? true
      : filter === 'pending'
        ? i.mappingStatus === 'pending_validation'
        : i.mappingStatus !== 'validated' && i.mappingStatus !== 'pending_validation'
  );

  const filters: Array<{ id: Filter; label: string }> = [
    { id: 'todo', label: `À relever (${counts.todo})` },
    { id: 'pending', label: `À valider (${counts.pending})` },
    { id: 'all', label: `Toutes (${counts.all})` },
  ];

  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader title="Cartographie" subtitle="Point ou contour GPS des parcelles" onBack={goBack} />
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.note}>
          <SemanticIcon name="info" size={18} color={colors.info} />
          <Text style={styles.noteText}>
            Point moyenné sous 4 ha, contour à partir de 4 ha (EUDR). Téléchargez l’imagerie du site avant
            d’aller sur le terrain pour avoir le fond satellite sans réseau.
          </Text>
        </View>
        <View style={styles.mapLinks}>
          <Pressable
            style={styles.mapLink}
            onPress={() => {
              haptics.selection();
              router.push({ pathname: Routes.parcellesCarte, params: siteId ? { siteId } : {} } as never);
            }}
            accessibilityRole="button"
          >
            <SemanticIcon name="map" size={20} color={colors.blanc} />
            <Text style={styles.mapLinkText}>Voir sur la carte</Text>
          </Pressable>
          <Pressable
            style={[styles.mapLink, styles.mapLinkSecondary]}
            onPress={() => {
              haptics.selection();
              router.push({ pathname: Routes.cartesHorsLigne, params: siteId ? { siteId } : {} } as never);
            }}
            accessibilityRole="button"
          >
            <SemanticIcon name="layers" size={20} color={colors.vert} />
            <Text style={[styles.mapLinkText, { color: colors.vert }]}>Cartes hors ligne</Text>
          </Pressable>
        </View>
        <View style={styles.filters}>
          {filters.map((f) => (
            <Pressable
              key={f.id}
              onPress={() => {
                haptics.selection();
                setFilter(f.id);
              }}
              style={[styles.filter, filter === f.id && styles.filterActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: filter === f.id }}
            >
              <Text style={[styles.filterText, filter === f.id && styles.filterTextActive]}>{f.label}</Text>
            </Pressable>
          ))}
        </View>
        {loading ? (
          <ActivityIndicator color={colors.vert} />
        ) : visible.length === 0 ? (
          <EmptyState
            semanticIcon="map"
            title={filter === 'pending' ? 'Aucun relevé à valider' : 'Aucune parcelle'}
            description={
              siteId
                ? 'Les parcelles se créent depuis la fiche du planteur.'
                : 'Choisissez un site pour voir ses parcelles.'
            }
          />
        ) : (
          visible.map((p) => (
            <Pressable
              key={p.id}
              style={styles.row}
              onPress={() => {
                haptics.selection();
                void nav.openParcelle({ planteurId: p.planteurId, parcelleId: p.id, siteId: p.siteId });
              }}
              accessibilityRole="button"
            >
              <SemanticIcon name="parcel" size={20} color={colors.vert} />
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={styles.title}>
                  {p.code} — {p.name}
                </Text>
                <Text style={styles.meta}>
                  {p.planteurName || 'Planteur —'} · déclarée {formatHa(p.superficieDeclareeHa)}
                  {p.superficieMesureeHa != null ? ` · mesurée ${formatHa(p.superficieMesureeHa)}` : ''}
                </Text>
                <StatusChip
                  status={mappingStatusChip(p.mappingStatus)}
                  label={mappingStatusLabel(p.mappingStatus)}
                  style={{ alignSelf: 'flex-start' }}
                />
              </View>
              <SemanticIcon name="next" size={18} color={colors.texteSecondaire} />
            </Pressable>
          ))
        )}
      </ScrollView>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  mapLinks: { flexDirection: 'row', gap: spacing.s },
  mapLink: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.m,
    backgroundColor: colors.vert,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.s,
    paddingHorizontal: spacing.s,
  },
  mapLinkSecondary: { backgroundColor: colors.blanc, borderWidth: 1, borderColor: colors.vert },
  mapLinkText: { ...typography.presets.labelLarge, color: colors.blanc, fontFamily: typography.fontFamily.bold },
  container: { padding: spacing.m, paddingBottom: spacing.xxl, gap: spacing.s },
  note: {
    flexDirection: 'row',
    gap: spacing.s,
    padding: spacing.m,
    borderRadius: radius.m,
    backgroundColor: colors.blanc,
    borderWidth: 1,
    borderColor: colors.bordure,
  },
  noteText: { ...typography.presets.bodySmall, color: colors.texteSecondaire, flex: 1, lineHeight: 20 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.s, marginVertical: spacing.s },
  filter: {
    minHeight: 40,
    paddingHorizontal: spacing.m,
    borderRadius: radius.l,
    borderWidth: 1,
    borderColor: colors.bordure,
    backgroundColor: colors.blanc,
    justifyContent: 'center',
  },
  filterActive: { backgroundColor: colors.vertClair, borderColor: colors.vert },
  filterText: { ...typography.presets.labelMedium, color: colors.texte },
  filterTextActive: { color: colors.vertFonce, fontFamily: typography.fontFamily.bold },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.m,
    padding: spacing.m,
    borderRadius: radius.m,
    backgroundColor: colors.blanc,
    borderWidth: 1,
    borderColor: colors.bordure,
  },
  title: {
    ...typography.presets.titleSmall,
    fontFamily: typography.fontFamily.bold,
    color: colors.texte,
  },
  meta: { ...typography.presets.bodySmall, color: colors.texteSecondaire },
});
