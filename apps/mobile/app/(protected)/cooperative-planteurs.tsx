import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, SectionList, StyleSheet, Text, TextInput, View } from 'react-native';
import { useCanActOnSite } from '../../src/data/siteAccess';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  ActionMenu,
  AppHeader,
  AppScreen,
  EmptyState,
  MenuButton,
  SemanticIcon,
  type ActionMenuItem,
  ReadOnlySiteBanner,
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
import { groupByInitial, planterDisplayName } from '../../src/utils/planterSort';
import { haptics } from '../../src/utils/haptics';
import { plural } from '../../src/utils/format';

/**
 * Opened when a cooperative is tapped: its planters, in alphabetical order, cut by letter
 * (A, B, C… stay at the top while scrolling) so a list of 100 planters or more stays easy to read.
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
  const canAct = useCanActOnSite(siteId);

  const [rows, setRows] = useState<PlanteurListItem[]>([]);
  const [query, setQuery] = useState('');
  /** The search runs 300 ms after the last letter typed, not on every key. */
  const [search, setSearch] = useState('');
  const [total, setTotal] = useState(0);
  const [title, setTitle] = useState('');
  const [siteName, setSiteName] = useState('');
  const [loading, setLoading] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);

  const sections = useMemo(() => groupByInitial(rows), [rows]);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        setLoading(true);
        try {
          const [list, all, site, coop] = await Promise.all([
            listPlanteursForSite(accountId, siteId || null, search, cooperativeId),
            search ? listPlanteursForSite(accountId, siteId || null, '', cooperativeId) : Promise.resolve(null),
            siteId ? getSiteById(accountId, siteId) : Promise.resolve(null),
            cooperativeId && cooperativeId !== NO_COOPERATIVE ? getSiteCooperative(cooperativeId) : Promise.resolve(null),
          ]);
          if (!alive) return;
          setRows(list);
          setTotal(all ? all.length : list.length);
          setSiteName(site?.name ?? '');
          setTitle(cooperativeId === NO_COOPERATIVE ? 'Sans coopérative' : coop?.name ?? 'Planteurs');
        } finally {
          if (alive) setLoading(false);
        }
      })();
      return () => {
        alive = false;
      };
    }, [accountId, siteId, cooperativeId, search])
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
      hint: 'Point d’eau, école, centre de santé, magasin, coopérative…',
      icon: 'building',
      onPress: () => router.push({ pathname: Routes.mapFeatureForm, params: { siteId } } as never),
    },
  ];

  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader
        title={title || 'Planteurs'}
        subtitle={siteName ? `${siteName} · ${plural(total, 'planteur')}` : plural(total, 'planteur')}
        onBack={() => void goBack()}
        rightActions={canAct ? <MenuButton onPress={() => setMenuOpen(true)} label="Menu de la coopérative" /> : undefined}
      />
      <ActionMenu visible={menuOpen} title={title || 'Coopérative'} items={menuItems} onClose={() => setMenuOpen(false)} />
      <View style={styles.body}>
        {!canAct ? <ReadOnlySiteBanner /> : null}
        <View style={styles.search}>
          <SemanticIcon name="search" size={18} color={colors.texteSecondaire} />
          <TextInput
            style={styles.input}
            value={query}
            onChangeText={setQuery}
            placeholder="Rechercher un planteur (nom, code)"
            placeholderTextColor={colors.horsLigne}
            returnKeyType="search"
          />
          {query ? (
            <Pressable onPress={() => setQuery('')} hitSlop={12} accessibilityRole="button" accessibilityLabel="Effacer la recherche">
              <SemanticIcon name="close" size={18} color={colors.texteSecondaire} />
            </Pressable>
          ) : null}
        </View>
        {search ? (
          <Text style={styles.resultCount}>
            {rows.length === 0 ? 'Aucun résultat' : `${plural(rows.length, 'résultat')} sur ${plural(total, 'planteur')}`}
          </Text>
        ) : null}
        {loading && rows.length === 0 ? (
          <ActivityIndicator color={colors.vert} />
        ) : (
          <SectionList
            sections={sections}
            keyExtractor={(i) => i.id}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            stickySectionHeadersEnabled
            initialNumToRender={20}
            maxToRenderPerBatch={20}
            windowSize={11}
            renderSectionHeader={({ section }) => (
              <View style={styles.letterRow}>
                <Text style={styles.letter}>{section.title}</Text>
                <Text style={styles.letterCount}>{section.data.length}</Text>
              </View>
            )}
            ListEmptyComponent={
              <EmptyState
                semanticIcon="producer"
                title={search ? 'Aucun planteur trouvé' : 'Aucun planteur'}
                description={
                  search
                    ? `Aucun nom ni code ne contient « ${search} ».`
                    : canAct
                      ? 'Ajoutez le premier planteur de cette coopérative.'
                      : 'Aucun planteur dans cette coopérative.'
                }
                actionTitle={canAct && !search ? 'Ajouter un nouveau planteur' : undefined}
                onAction={canAct && !search ? newPlanter : undefined}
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
  resultCount: { ...typography.presets.bodySmall, color: colors.texteSecondaire, marginTop: -spacing.s, marginBottom: spacing.s },
  letterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.fond,
    paddingVertical: spacing.xxs,
    paddingHorizontal: spacing.xxs,
    marginBottom: spacing.xxs,
  },
  letter: { ...typography.presets.titleSmall, fontFamily: typography.fontFamily.bold, color: colors.vert },
  letterCount: { ...typography.presets.bodySmall, color: colors.texteSecondaire },
  meta: { ...typography.presets.bodySmall, color: colors.texteSecondaire },
});
