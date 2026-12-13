import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TextInput,
  ActivityIndicator,
  Pressable,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import {
  AppScreen,
  AppHeader,
  EmptyState,
  SemanticIcon,
  TertiaryButton,
} from '../../../src/components/common';
import { DemoModeBanner } from '../../../src/components/agent';
import { colors, radius, spacing, typography } from '../../../src/theme';
import { useAuthStore } from '../../../src/stores/useAuthStore';
import { useDemoModeStore } from '../../../src/stores/useDemoModeStore';
import { useSiteContext } from '../../../src/stores/useSiteContext';
import {
  ensureDemoSeed,
  listPlanteursForSite,
  type PlanteurListItem,
} from '../../../src/data';
import { useListUiStateStore } from '../../../src/stores/useListUiStateStore';
import { useSmartNavigation } from '../../../src/navigation';
import { haptics } from '../../../src/utils/haptics';

function formatPlanteurName(item: { prenoms?: string | null; nom?: string | null; code?: string }) {
  const full = `${item.prenoms ?? ''} ${item.nom ?? ''}`.trim().replace(/\s+/g, ' ');
  return full || item.code || '—';
}

export default function PlanteursTabScreen() {
  const { t } = useTranslation();
  const nav = useSmartNavigation();
  const { user, profile } = useAuthStore();
  const demoEnabled = useDemoModeStore((s) => s.enabled);
  const currentSiteId = useSiteContext((s) => s.currentSiteId);
  const currentCooperativeId = useSiteContext((s) => s.currentCooperativeId);
  const accountId = user?.id || profile?.id || 'local-account';
  const listUi = useListUiStateStore((s) => s.get('planteurs'));
  const setQueryStore = useListUiStateStore((s) => s.setQuery);
  const setScrollOffset = useListUiStateStore((s) => s.setScrollOffset);
  const [rows, setRows] = useState<PlanteurListItem[]>([]);
  const query = listUi.query;
  const [loading, setLoading] = useState(true);

  const setQuery = (q: string) => setQueryStore('planteurs', q);

  const openCreate = () => {
    haptics.selection();
    void nav.openPlanteurForm({ siteId: currentSiteId ?? undefined, origin: 'terrain' });
  };

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        setLoading(true);
        try {
          if (demoEnabled) await ensureDemoSeed(accountId);
          const data = await listPlanteursForSite(accountId, currentSiteId, query, currentCooperativeId);
          if (alive) setRows(data);
        } finally {
          if (alive) setLoading(false);
        }
      })();
      return () => {
        alive = false;
      };
    }, [accountId, currentSiteId, currentCooperativeId, demoEnabled, query])
  );

  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader
        title={t('farmers.title')}
        subtitle={t('farmers.subtitle')}
        showBack={false}
        rightActions={
          <Pressable
            onPress={openCreate}
            style={styles.headerBtn}
            accessibilityRole="button"
            accessibilityLabel={t('farmers.new')}
          >
            <SemanticIcon name="add" size={22} color={colors.vert} />
          </Pressable>
        }
      />
      <View style={styles.body}>
        {demoEnabled ? <DemoModeBanner /> : null}
        {!currentSiteId ? (
          <Text style={styles.hint}>{t('farmers.allSitesHint')}</Text>
        ) : null}

        <View style={styles.search}>
          <SemanticIcon name="search" size={18} color={colors.texteSecondaire} />
          <TextInput
            style={styles.input}
            value={query}
            onChangeText={setQuery}
            placeholder={t('farmers.searchPlaceholder')}
            placeholderTextColor={colors.horsLigne}
          />
        </View>

        {loading ? (
          <ActivityIndicator color={colors.vert} />
        ) : (
          <FlatList
            data={rows}
            keyExtractor={(i) => i.id}
            contentOffset={{ x: 0, y: listUi.scrollOffset }}
            onScroll={(e) => setScrollOffset('planteurs', e.nativeEvent.contentOffset.y)}
            scrollEventThrottle={64}
            ListEmptyComponent={
              <EmptyState
                semanticIcon="producer"
                title={t('farmers.emptyTitle')}
                description={t('farmers.emptyDescription')}
                actionTitle={t('farmers.new')}
                onAction={openCreate}
              />
            }
            renderItem={({ item }) => (
              <Pressable
                style={styles.card}
                onPress={() => {
                  haptics.selection();
                  void nav.openPlanteur(item.id, {
                    siteId: item.siteId ?? currentSiteId ?? undefined,
                    origin: 'terrain',
                  });
                }}
              >
                <SemanticIcon name="producer" size={20} color={colors.vert} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.name} numberOfLines={2}>
                    {formatPlanteurName(item)}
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

        <TertiaryButton title={t('farmers.new')} icon="plus" onPress={openCreate} />
      </View>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1, padding: spacing.m },
  headerBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hint: {
    ...typography.presets.bodySmall,
    color: colors.texteSecondaire,
    marginBottom: spacing.s,
  },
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
  input: {
    flex: 1,
    ...typography.presets.bodyMedium,
    color: colors.texte,
    paddingVertical: spacing.s,
  },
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
  name: {
    ...typography.presets.titleMedium,
    color: colors.texte,
  },
  meta: {
    ...typography.presets.bodySmall,
    color: colors.texteSecondaire,
  },
  link: {
    ...typography.presets.labelLarge,
    color: colors.vert,
    textAlign: 'center',
    marginTop: spacing.m,
  },
});
