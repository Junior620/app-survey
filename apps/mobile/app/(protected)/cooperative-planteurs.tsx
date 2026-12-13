import React, { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  ActionMenu,
  AppHeader,
  AppScreen,
  EmptyState,
  MenuButton,
  SemanticIcon,
  type ActionMenuItem,
} from '../../src/components/common';
import { colors, radius, spacing, typography } from '../../src/theme';
import { useAuthStore } from '../../src/stores/useAuthStore';
import { useSiteContext } from '../../src/stores/useSiteContext';
import {
  getSiteById,
  getSiteCooperative,
  listPlanteursForSite,
  NO_COOPERATIVE,
  type PlanteurListItem,
} from '../../src/data';
import { Routes, useSmartBack, useSmartNavigation } from '../../src/navigation';
import { planterDisplayName } from '../../src/utils/planterSort';
import { haptics } from '../../src/utils/haptics';
import { plural } from '../../src/utils/format';

/**
 * Opened when a cooperative is tapped: its planters, in alphabetical order.
 * The ☰ menu holds the other actions (new planter, trainings, infrastructures, mapping).
 */
export default function CooperativePlanteursScreen() {
  const router = useRouter();
  const { goBack } = useSmartBack();
  const nav = useSmartNavigation();
  const params = useLocalSearchParams<{ siteId?: string }>();
  const { user, profile } = useAuthStore();
  const accountId = user?.id || profile?.id || 'local-account';
  const currentSiteId = useSiteContext((s) => s.currentSiteId);
  const cooperativeId = useSiteContext((s) => s.currentCooperativeId);
  const siteId = params.siteId || currentSiteId || '';

  const [rows, setRows] = useState<PlanteurListItem[]>([]);
  const [query, setQuery] = useState('');
  const [title, setTitle] = useState('');
  const [siteName, setSiteName] = useState('');
  const [loading, setLoading] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        setLoading(true);
        try {
          const [list, site, coop] = await Promise.all([
            listPlanteursForSite(accountId, siteId || null, query, cooperativeId),
            siteId ? getSiteById(accountId, siteId) : Promise.resolve(null),
            cooperativeId && cooperativeId !== NO_COOPERATIVE ? getSiteCooperative(cooperativeId) : Promise.resolve(null),
          ]);
          if (!alive) return;
          setRows(list);
          setSiteName(site?.name ?? '');
          setTitle(cooperativeId === NO_COOPERATIVE ? 'Sans coopérative' : coop?.name ?? 'Planteurs');
        } finally {
          if (alive) setLoading(false);
        }
      })();
      return () => {
        alive = false;
      };
    }, [accountId, siteId, cooperativeId, query])
  );

  const newPlanter = () => void nav.openPlanteurForm({ siteId: siteId || undefined, origin: 'terrain' });

  const menuItems: ActionMenuItem[] = [
    {
      key: 'new-planter',
      label: 'Ajouter un nouveau planteur',
      hint: 'Enregistrement sur le téléphone',
      icon: 'add',
      onPress: newPlanter,
    },
    {
      key: 'add-training',
      label: 'Ajouter une formation',
      icon: 'school',
      onPress: () =>
        router.push({ pathname: Routes.formations, params: { siteId, create: '1', ...(cooperativeId && cooperativeId !== NO_COOPERATIVE ? { cooperativeId } : {}) } } as never),
    },
    {
      key: 'add-infra',
      label: 'Ajouter une infrastructure',
      hint: 'Point d’eau, école, centre de santé, magasin…',
      icon: 'building',
      onPress: () => router.push({ pathname: Routes.mapFeatureForm, params: { siteId } } as never),
    },
    {
      key: 'mapping',
      label: 'Parcelles et mapping',
      icon: 'parcel',
      onPress: () => void nav.openMapping(siteId, { origin: 'terrain' }),
    },
    {
      key: 'list-training',
      label: 'Voir les formations',
      icon: 'calendar',
      onPress: () =>
        router.push({ pathname: Routes.formations, params: { siteId, ...(cooperativeId && cooperativeId !== NO_COOPERATIVE ? { cooperativeId } : {}) } } as never),
    },
    {
      key: 'list-infra',
      label: 'Voir les infrastructures',
      icon: 'map',
      onPress: () => router.push({ pathname: Routes.infrastructures, params: { siteId } } as never),
    },
    {
      key: 'dashboard',
      label: 'Tableau de bord du site',
      icon: 'chart',
      onPress: () => void nav.openSiteDashboard(siteId),
    },
  ];

  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader
        title={title || 'Planteurs'}
        subtitle={siteName ? `${siteName} · ${plural(rows.length, 'planteur')}` : plural(rows.length, 'planteur')}
        onBack={() => void goBack()}
        rightActions={<MenuButton onPress={() => setMenuOpen(true)} label="Menu de la coopérative" />}
      />
      <ActionMenu visible={menuOpen} title={title || 'Coopérative'} items={menuItems} onClose={() => setMenuOpen(false)} />
      <View style={styles.body}>
        <View style={styles.search}>
          <SemanticIcon name="search" size={18} color={colors.texteSecondaire} />
          <TextInput
            style={styles.input}
            value={query}
            onChangeText={setQuery}
            placeholder="Rechercher un planteur (nom, code)"
            placeholderTextColor={colors.horsLigne}
          />
        </View>
        {loading && rows.length === 0 ? (
          <ActivityIndicator color={colors.vert} />
        ) : (
          <FlatList
            data={rows}
            keyExtractor={(i) => i.id}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={
              <EmptyState
                semanticIcon="producer"
                title="Aucun planteur"
                description="Ajoutez le premier planteur de cette coopérative."
                actionTitle="Ajouter un nouveau planteur"
                onAction={newPlanter}
              />
            }
            renderItem={({ item }) => (
              <Pressable
                style={styles.card}
                onPress={() => {
                  haptics.selection();
                  void nav.openPlanteur(item.id, { siteId: item.siteId ?? siteId, origin: 'terrain' });
                }}
                accessibilityRole="button"
              >
                <SemanticIcon name="producer" size={20} color={colors.vert} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.name} numberOfLines={2}>
                    {planterDisplayName(item) || '—'}
                  </Text>
                  <Text style={styles.meta} numberOfLines={1}>
                    {item.code}
                    {item.telephone ? ` · ${item.telephone}` : ''}
                  </Text>
                </View>
                <SemanticIcon name="next" size={18} color={colors.texteSecondaire} />
              </Pressable>
            )}
          />
        )}
      </View>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1, padding: spacing.m },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    borderWidth: 1,
    borderColor: colors.bordure,
    borderRadius: radius.m,
    backgroundColor: colors.blanc,
    paddingHorizontal: spacing.s,
    minHeight: 48,
    marginBottom: spacing.m,
  },
  input: { flex: 1, ...typography.presets.bodyMedium, color: colors.texte, paddingVertical: spacing.s },
  card: {
    flexDirection: 'row',
    gap: spacing.s,
    alignItems: 'center',
    backgroundColor: colors.blanc,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.bordure,
    padding: spacing.m,
    marginBottom: spacing.s,
    minHeight: 64,
  },
  name: { ...typography.presets.titleMedium, color: colors.texte },
  meta: { ...typography.presets.bodySmall, color: colors.texteSecondaire },
});
