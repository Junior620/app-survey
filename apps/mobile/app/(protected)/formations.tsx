import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  Alert,
  ActivityIndicator,
  Pressable,
} from 'react-native';
import { accessReasonNow, useAccessChecker, useTrainingAccess } from '../../src/data/siteAccess';
import { useLocalSearchParams, useRouter, useFocusEffect, useSegments } from 'expo-router';
import {
  AppScreen,
  AppHeader,
  EmptyState,
  PrimaryButton,
  SecondaryButton,
  SemanticIcon,
  TrainingStatusChip,
  ReadOnlySiteBanner,
} from '../../src/components/common';
import { DemoModeBanner } from '../../src/components/agent';
import { colors, radius, spacing, typography } from '../../src/theme';
import { useAuthStore } from '../../src/stores/useAuthStore';
import { useDemoModeStore } from '../../src/stores/useDemoModeStore';
import { useSiteContext } from '../../src/stores/useSiteContext';
import { useListUiStateStore } from '../../src/stores/useListUiStateStore';
import { ensureDemoSeed, listSiteCooperatives, type SiteCooperativeListItem } from '../../src/data';
import {
  cancelFormation,
  createFormation,
  getTrainingRates,
  listFormations,
  type FormationRow,
} from '../../src/data/repositories/formationsRepository';
import { haptics } from '../../src/utils/haptics';
import { useTranslation } from 'react-i18next';
import { useSmartBack } from '../../src/navigation';
import { TRAINING_THEMES, type RateLine, type TrainingRates } from '../../src/training/trainingStats';
import { plural } from '../../src/utils/format';

const THEMES = TRAINING_THEMES;

/** A training not yet saved by the agent is « en cours »; once saved, it is « soumise ». */
function trainingPhase(status: string): 'in_progress' | 'submitted' | 'cancelled' {
  if (status === 'cancelled') return 'cancelled';
  if (status === 'submitted' || status === 'completed' || status === 'closed') return 'submitted';
  return 'in_progress';
}


export default function FormationsScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { goBack } = useSmartBack();
  const segments = useSegments();
  const isAgentTab = (segments as string[]).includes('(agent)');
  const {
    siteId: siteIdParam,
    create: createParam,
    askCoop,
    cooperativeId: coopParam,
  } = useLocalSearchParams<{ siteId?: string; create?: string; askCoop?: string; cooperativeId?: string }>();
  /** Opened from a cooperative: only its trainings, and new trainings go to it. */
  const coopFilter = coopParam || null;
  const currentCooperativeId = useSiteContext((s) => s.currentCooperativeId);
  const currentSiteId = useSiteContext((s) => s.currentSiteId);
  const siteId = siteIdParam || currentSiteId || undefined;
  /** From a cooperative: only its agents (or the chef of the sector) add trainings; else the site rule. */
  const checkAccess = useAccessChecker();
  const accessReason = useTrainingAccess(siteId, coopFilter);
  const canAct = accessReason === 'ok';
  const { user, profile, userRole } = useAuthStore();
  /** Participation rates are for the administrator only. */
  const isAdmin = (userRole || profile?.role) === 'ADMIN';
  const demoEnabled = useDemoModeStore((s) => s.enabled);
  const accountId = user?.id || profile?.id || 'local-account';
  const listUi = useListUiStateStore((s) => s.get('formations'));
  const setFilterStore = useListUiStateStore((s) => s.setFilter);
  const setScrollOffset = useListUiStateStore((s) => s.setScrollOffset);

  const [rows, setRows] = useState<FormationRow[]>([]);
  const [theme, setTheme] = useState<string>(THEMES[0]);
  const filter = (['all', 'in_progress', 'submitted', 'cancelled'].includes(listUi.filter || '')
    ? listUi.filter
    : 'all') as 'all' | 'in_progress' | 'submitted' | 'cancelled';
  const setFilter = (f: typeof filter) => setFilterStore('formations', f);
  const [loading, setLoading] = useState(true);
  /** True once the screen has been shown: later refreshes keep it on screen. */
  const loadedRef = useRef(false);
  const [creating, setCreating] = useState(false);
  const [rates, setRates] = useState<TrainingRates | null>(null);
  const [showRates, setShowRates] = useState(false);
  const [saving, setSaving] = useState(false);
  const [cooperatives, setCooperatives] = useState<SiteCooperativeListItem[]>([]);
  const [newCoopId, setNewCoopId] = useState<string | null>(null);
  /** Opened from the site menu « Ajouter une formation »: the new-training form is shown at once. */
  const createOpened = useRef(false);
  useEffect(() => {
    if (createParam === '1' && !createOpened.current && canAct) {
      createOpened.current = true;
      setCreating(true);
    }
  }, [createParam, canAct]);

  const load = useCallback(async () => {
    if (!siteId) {
      setRows([]);
      setLoading(false);
      return;
    }
    // Spinner only the first time: after an action the screen stays shown while it refreshes.
    if (!loadedRef.current) setLoading(true);
    try {
      if (demoEnabled) await ensureDemoSeed(accountId);
      const [data, r, coops] = await Promise.all([
        listFormations(accountId, siteId, coopFilter),
        isAdmin ? getTrainingRates(siteId).catch(() => null) : Promise.resolve(null),
        listSiteCooperatives(siteId).catch(() => [] as SiteCooperativeListItem[]),
      ]);
      setRows(data);
      setRates(r);
      setCooperatives(coops);
      // New training: the cooperative opened (or the only one); from the site menu the agent chooses,
      // among the cooperatives he works on.
      const mine = coops.filter((c) => accessReasonNow({ siteId, siteCooperativeId: c.id }) === 'ok');
      const onlyOne = mine.length === 1 ? mine[0]!.id : null;
      const opened = mine.find((c) => c.id === (coopFilter ?? currentCooperativeId))?.id ?? null;
      setNewCoopId((prev) =>
        prev && mine.some((c) => c.id === prev) ? prev : askCoop === '1' ? onlyOne : opened ?? onlyOne
      );
    } finally {
      loadedRef.current = true;
      setLoading(false);
    }
  }, [accountId, demoEnabled, isAdmin, siteId, coopFilter, currentCooperativeId, askCoop]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  /** Cooperatives where the agent may add a training. */
  const coopChoices = cooperatives.filter((c) => checkAccess({ siteId, siteCooperativeId: c.id }) === 'ok');

  const filtered = rows.filter((r) => (filter === 'all' ? true : trainingPhase(r.status) === filter));

  const onCreate = async () => {
    if (!siteId) return;
    if (cooperatives.length > 0 && !newCoopId) {
      Alert.alert('Coopérative requise', 'Choisissez la coopérative de la formation.');
      return;
    }
    setSaving(true);
    try {
      // The chosen theme is the training's title.
      const id = await createFormation(accountId, {
        siteId,
        title: theme,
        theme,
        siteCooperativeId: newCoopId,
      });
      haptics.notificationSuccess();
      setCreating(false);
      await load();
      router.push({
        pathname: '/(protected)/formation-detail',
        // From the site menu, the agent chooses the cooperative where the training takes place.
        params: { formationId: id, siteId },
      } as never);
    } catch (e: unknown) {
      Alert.alert('Erreur', e instanceof Error ? e.message : 'Échec');
    } finally {
      setSaving(false);
    }
  };

  const openCreate = () => {
    haptics.selection();
    setCreating(true);
  };

  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader
        title={t('training.title')}
        subtitle={t('training.sitePrograms')}
        showBack={!isAgentTab}
        onBack={isAgentTab ? undefined : goBack}
        rightActions={
          siteId && !creating && canAct ? (
            <Pressable
              onPress={openCreate}
              style={styles.headerBtn}
              accessibilityRole="button"
              accessibilityLabel={t('training.create')}
            >
              <SemanticIcon name="add" size={22} color={colors.vert} />
            </Pressable>
          ) : null
        }
      />
      <View style={styles.body}>
        {siteId && !canAct ? <ReadOnlySiteBanner reason={accessReason} /> : null}
        {demoEnabled ? <DemoModeBanner /> : null}
        {!siteId ? (
          <Text style={styles.note}>{t('training.selectSiteHint')}</Text>
        ) : creating ? (
          <View style={styles.createPanel}>
            <Text style={styles.createTitle}>{t('training.create')}</Text>
            <Text style={styles.label}>{t('training.theme')}</Text>
            <View style={styles.themeWrap}>
              {THEMES.map((th) => (
                <Pressable
                  key={th}
                  onPress={() => setTheme(th)}
                  style={[styles.themeChip, theme === th && styles.themeChipOn]}
                >
                  <Text style={[styles.themeChipText, theme === th && styles.themeChipTextOn]}>
                    {th}
                  </Text>
                </Pressable>
              ))}
            </View>
            {cooperatives.length > 0 && coopChoices.length === 0 ? (
              <Text style={styles.note}>Aucune coopérative de ce site ne vous est affectée : demandez à l’administrateur.</Text>
            ) : null}
            {coopChoices.length > 0 ? (
              <>
                <Text style={styles.label}>Coopérative *</Text>
                <View style={styles.themeWrap}>
                  {coopChoices.map((c) => (
                    <Pressable
                      key={c.id}
                      onPress={() => setNewCoopId(c.id)}
                      style={[styles.themeChip, newCoopId === c.id && styles.themeChipOn]}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: newCoopId === c.id }}
                    >
                      <Text style={[styles.themeChipText, newCoopId === c.id && styles.themeChipTextOn]}>
                        {c.name}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </>
            ) : null}
            <PrimaryButton
              title={t('training.create')}
              onPress={onCreate}
              loading={saving}
              style={{ marginTop: spacing.s }}
            />
            <SecondaryButton
              title={t('common.cancel')}
              onPress={() => setCreating(false)}
              style={{ marginTop: spacing.s }}
            />
          </View>
        ) : (
          <>
            {isAdmin && rates && rates.overall.total > 0 ? (
              <Pressable
                style={styles.rates}
                onPress={() => {
                  haptics.selection();
                  setShowRates((v) => !v);
                }}
                accessibilityRole="button"
                accessibilityState={{ expanded: showRates }}
              >
                <View style={styles.rateHead}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rateTitle}>Taux de participation</Text>
                    <Text style={styles.meta}>
                      {plural(rates.overall.participants, 'planteur formé', 'planteurs formés')} sur {rates.overall.total}
                    </Text>
                  </View>
                  <Text style={styles.ratePercent}>{rates.overall.percent} %</Text>
                </View>
                {showRates ? (
                  <>
                    {rates.byCooperative.length > 0 ? (
                      <>
                        <Text style={styles.rateSection}>Par coopérative</Text>
                        {rates.byCooperative.map((l) => (
                          <RateBar key={`c-${l.key}`} line={l} />
                        ))}
                      </>
                    ) : null}
                    <Text style={styles.rateSection}>Par thème</Text>
                    {rates.byTheme.length === 0 ? (
                      <Text style={styles.meta}>Aucun planteur pointé présent pour l’instant.</Text>
                    ) : (
                      rates.byTheme.map((l) => <RateBar key={`t-${l.key}`} line={l} />)
                    )}
                  </>
                ) : (
                  <Text style={styles.rateMore}>Voir par coopérative et par thème</Text>
                )}
              </Pressable>
            ) : null}
            <View style={styles.filters}>
              {(
                [
                  ['all', t('training.filterAll')],
                  ['in_progress', 'En cours'],
                  ['submitted', 'Soumises'],
                  ['cancelled', t('training.filterCancelled')],
                ] as const
              ).map(([k, label]) => (
                <Pressable
                  key={k}
                  onPress={() => setFilter(k)}
                  style={[styles.chip, filter === k && styles.chipOn]}
                >
                  <Text style={[styles.chipText, filter === k && styles.chipTextOn]}>{label}</Text>
                </Pressable>
              ))}
            </View>

            {loading ? (
              <ActivityIndicator color={colors.vert} style={{ marginTop: spacing.l }} />
            ) : (
              <FlatList
                style={styles.list}
                data={filtered}
                keyExtractor={(i) => i.id}
                contentContainerStyle={styles.listContent}
                contentOffset={{ x: 0, y: listUi.scrollOffset }}
                onScroll={(e) => setScrollOffset('formations', e.nativeEvent.contentOffset.y)}
                scrollEventThrottle={64}
                ListEmptyComponent={
                  <EmptyState
                    semanticIcon="school"
                    title={t('training.empty')}
                    description={t('training.emptyHint')}
                    actionTitle={t('training.create')}
                    onAction={openCreate}
                  />
                }
                renderItem={({ item }) => (
                  <Pressable
                    style={styles.card}
                    onPress={() => {
                      haptics.selection();
                      router.push({
                        pathname: '/(protected)/formation-detail',
                        params: { formationId: item.id, siteId: item.site_id },
                      } as never);
                    }}
                    onLongPress={() => {
                      if (item.status === 'cancelled') return;
                      Alert.alert(
                        t('training.cancelTitle'),
                        t('training.cancelMessage'),
                        [
                          { text: t('common.back'), style: 'cancel' },
                          {
                            text: t('common.cancel'),
                            style: 'destructive',
                            onPress: async () => {
                              await cancelFormation(accountId, item.id);
                              await load();
                            },
                          },
                        ]
                      );
                    }}
                  >
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.cardTitle} numberOfLines={2}>
                        {item.title}
                      </Text>
                      <Text style={styles.meta} numberOfLines={1}>
                        {item.cooperative_name ?? 'Coopérative non indiquée'}
                        {item.title !== item.theme ? ` · ${item.theme}` : ''}
                      </Text>
                      <TrainingStatusChip status={item.status} style={styles.statusChip} />
                    </View>
                    <SemanticIcon name="next" size={18} color={colors.texteSecondaire} />
                  </Pressable>
                )}
              />
            )}
          </>
        )}
      </View>
    </AppScreen>
  );
}

/** One rate: label, count and a bar filled to the percentage. */
function RateBar({ line }: { line: RateLine }) {
  return (
    <View style={styles.rateLine} accessible accessibilityLabel={`${line.label} : ${line.percent} %`}>
      <View style={styles.rateLabelRow}>
        <Text style={styles.rateLabel} numberOfLines={1}>
          {line.label}
        </Text>
        <Text style={styles.rateValue}>
          {line.percent} % · {line.participants}/{line.total}
        </Text>
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${Math.min(100, line.percent)}%` }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  rates: {
    backgroundColor: colors.blanc,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.bordure,
    padding: spacing.m,
    marginBottom: spacing.s,
  },
  rateHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.s },
  rateTitle: {
    ...typography.presets.labelLarge,
    fontFamily: typography.fontFamily.bold,
    color: colors.texte,
  },
  ratePercent: {
    ...typography.presets.titleLarge,
    fontFamily: typography.fontFamily.bold,
    color: colors.vert,
  },
  rateMore: { ...typography.presets.labelSmall, color: colors.vert, marginTop: spacing.xs },
  rateSection: {
    ...typography.presets.labelMedium,
    fontFamily: typography.fontFamily.bold,
    color: colors.texte,
    marginTop: spacing.m,
    marginBottom: spacing.xs,
  },
  rateLine: { marginBottom: spacing.s },
  rateLabelRow: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.s },
  rateLabel: { ...typography.presets.bodySmall, color: colors.texte, flex: 1 },
  rateValue: { ...typography.presets.labelSmall, color: colors.texteSecondaire },
  track: {
    height: 8,
    borderRadius: radius.xs,
    backgroundColor: colors.surface2,
    marginTop: spacing.xxs,
    overflow: 'hidden',
  },
  fill: { height: 8, borderRadius: radius.xs, backgroundColor: colors.vert },
  body: { flex: 1, paddingHorizontal: spacing.m, paddingTop: spacing.s },
  headerBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  note: {
    ...typography.presets.bodySmall,
    color: colors.texteSecondaire,
    marginBottom: spacing.s,
  },
  filters: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.s,
  },
  chip: {
    paddingHorizontal: spacing.s,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
    backgroundColor: colors.surface2,
    minHeight: 44,
    justifyContent: 'center',
  },
  chipOn: { backgroundColor: colors.vertClair },
  chipText: { ...typography.presets.labelSmall, color: colors.texteSecondaire },
  chipTextOn: { color: colors.vert },
  list: { flex: 1 },
  listContent: { paddingBottom: spacing.xxl, flexGrow: 1 },
  createPanel: { flex: 1 },
  createTitle: {
    ...typography.presets.titleMedium,
    color: colors.texte,
    marginBottom: spacing.s,
  },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.bordure,
    borderRadius: radius.m,
    paddingHorizontal: spacing.s,
    backgroundColor: colors.blanc,
    marginBottom: spacing.s,
    color: colors.texte,
    ...typography.presets.bodyMedium,
  },
  label: {
    ...typography.presets.labelLarge,
    marginBottom: spacing.xs,
    color: colors.texte,
  },
  themeWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.s,
  },
  themeChip: {
    paddingHorizontal: spacing.s,
    paddingVertical: spacing.s,
    borderRadius: radius.s,
    borderWidth: 1,
    borderColor: colors.bordure,
    backgroundColor: colors.blanc,
  },
  themeChipOn: {
    borderColor: colors.vert,
    backgroundColor: colors.vertClair,
  },
  themeChipText: {
    ...typography.presets.labelSmall,
    color: colors.texteSecondaire,
  },
  themeChipTextOn: {
    color: colors.vert,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.blanc,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.bordure,
    padding: spacing.m,
    marginBottom: spacing.s,
    gap: spacing.s,
    minHeight: 64,
  },
  statusChip: { marginTop: spacing.xs },
  cardTitle: {
    ...typography.presets.titleMedium,
    color: colors.texte,
  },
  meta: {
    ...typography.presets.bodySmall,
    color: colors.texteSecondaire,
    marginTop: 2,
  },
});
