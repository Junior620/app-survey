import React, { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import {
  AppScreen,
  AppHeader,
  EmptyState,
  ErrorState,
  FormTextField,
  MappingStatusChip,
} from '../../../src/components/common';
import { colors, radius, shadows, spacing, typography } from '../../../src/theme';
import { loadSearchableCopy, useLocalCopy } from '../../../src/data/localCopy';
import { plotOwnerName, searchLocalCopy, type SearchPlanter, type SearchPlot } from '../../../src/data/localCopyViews';
import { formatHa } from '../../../src/mapping/labels';
import { planterDisplayName } from '../../../src/utils/planterSort';

type Category = 'all' | 'planters' | 'plots';
type Row = { kind: 'planter'; planter: SearchPlanter } | { kind: 'plot'; plot: SearchPlot };

/**
 * Finds a planter or a plot among the records received on this phone, to read only: no phone number
 * and no conformity status. Cocoa lots are not searched: the phone keeps none.
 */
export default function DurabiliteRechercheScreen() {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<Category>('all');
  const { data: copy, failed, reload } = useLocalCopy(loadSearchableCopy);

  const results = useMemo(() => (copy ? searchLocalCopy(copy, query) : null), [copy, query]);
  const rows = useMemo<Row[]>(() => {
    if (!results) return [];
    const planters = results.planters.map((planter): Row => ({ kind: 'planter', planter }));
    const plots = results.plots.map((plot): Row => ({ kind: 'plot', plot }));
    return category === 'planters' ? planters : category === 'plots' ? plots : [...planters, ...plots];
  }, [results, category]);

  const count = (n: number | undefined) => (n === undefined ? '' : ` (${n})`);
  const categories: Array<{ id: Category; label: string }> = [
    { id: 'all', label: `Tout${count(results ? results.planters.length + results.plots.length : undefined)}` },
    { id: 'planters', label: `Planteurs${count(results?.planters.length)}` },
    { id: 'plots', label: `Parcelles${count(results?.plots.length)}` },
  ];

  const emptyView = () => {
    if (failed) {
      return (
        <ErrorState
          title="Recherche impossible"
          message="Les données de ce téléphone n’ont pas pu être lues."
          onRetry={reload}
        />
      );
    }
    if (!copy) return <ActivityIndicator color={colors.vert} style={styles.loading} />;
    if (copy.planters.length + copy.plots.length === 0) {
      return (
        <EmptyState
          semanticIcon="cloud"
          title="Rien à chercher pour le moment"
          description="Aucun planteur n’est encore arrivé sur ce téléphone. Gardez l’application ouverte avec du réseau : les données arrivent toutes seules."
        />
      );
    }
    if (!results) {
      return (
        <EmptyState
          semanticIcon="search"
          title="Tapez un nom ou un code"
          description="Il faut au moins deux lettres. La recherche marche aussi sans réseau."
        />
      );
    }
    return (
      <EmptyState semanticIcon="search" title="Aucun résultat" description="Vérifiez le nom ou le code, puis réessayez." />
    );
  };

  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader title="Recherche" subtitle="Planteurs et parcelles" showBack={false} />

      <View style={styles.top}>
        <FormTextField
          label="Nom du planteur, code du planteur ou de la parcelle"
          value={query}
          onChangeText={setQuery}
          placeholder="Nom ou code"
          leftIcon="magnify"
          rightIcon={query ? 'close-circle-outline' : undefined}
          onRightIconPress={() => setQuery('')}
        />
        <View style={styles.categoryRow}>
          {categories.map((c) => {
            const active = category === c.id;
            return (
              <TouchableOpacity
                key={c.id}
                style={[styles.catChip, active && styles.catChipActive]}
                onPress={() => setCategory(c.id)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
              >
                <Text style={[styles.catText, active && styles.catTextActive]}>{c.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      <FlatList
        data={rows}
        keyExtractor={(row) => (row.kind === 'planter' ? `planter-${row.planter.id}` : `plot-${row.plot.id}`)}
        renderItem={({ item }) => (item.kind === 'planter' ? <PlanterCard planter={item.planter} /> : <PlotCard plot={item.plot} />)}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={emptyView()}
      />
    </AppScreen>
  );
}

function PlanterCard({ planter }: { planter: SearchPlanter }) {
  const place = [planter.siteName, planter.cooperativeName].filter(Boolean).join(' · ');
  return (
    <View style={styles.card}>
      <Text style={styles.type}>Planteur</Text>
      <Text style={styles.title}>{planterDisplayName(planter)}</Text>
      <Text style={styles.code}>{planter.code}</Text>
      {place ? <Text style={styles.sub}>{place}</Text> : null}
    </View>
  );
}

function PlotCard({ plot }: { plot: SearchPlot }) {
  const place = [plotOwnerName(plot), plot.siteName].filter(Boolean).join(' · ');
  return (
    <View style={styles.card}>
      <View style={styles.cardTop}>
        <Text style={styles.type}>Parcelle</Text>
        <MappingStatusChip status={plot.mappingStatus} />
      </View>
      <Text style={styles.title}>{plot.name || plot.code}</Text>
      <Text style={styles.code}>{plot.code}</Text>
      {place ? <Text style={styles.sub}>{place}</Text> : null}
      {plot.superficieMesureeHa != null ? (
        <Text style={styles.sub}>Surface mesurée : {formatHa(plot.superficieMesureeHa)}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: spacing.m, paddingTop: spacing.m },
  categoryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginVertical: spacing.s },
  catChip: {
    backgroundColor: colors.surface2,
    borderRadius: radius.full,
    paddingHorizontal: spacing.m,
    minHeight: 44,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.bordure,
  },
  catChipActive: { backgroundColor: colors.vert, borderColor: colors.vert },
  catText: { ...typography.presets.labelMedium, color: colors.texte, fontFamily: typography.fontFamily.semibold },
  catTextActive: { color: colors.blanc, fontFamily: typography.fontFamily.bold },
  list: { padding: spacing.m, paddingBottom: spacing.xxl, gap: spacing.m },
  loading: { marginVertical: spacing.xl },
  card: {
    backgroundColor: colors.blanc,
    borderRadius: radius.m,
    padding: spacing.m,
    borderWidth: 1,
    borderColor: colors.bordure,
    ...shadows.sm,
  },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.s },
  type: { ...typography.presets.labelSmall, color: colors.vert, fontFamily: typography.fontFamily.bold },
  title: { ...typography.presets.titleMedium, color: colors.texte, fontFamily: typography.fontFamily.bold, marginTop: 2 },
  code: { ...typography.presets.bodySmall, color: colors.brun, fontFamily: typography.fontFamily.bold, marginTop: 2 },
  sub: { ...typography.presets.bodySmall, color: colors.texteSecondaire, marginTop: 2 },
});
