import React, { useCallback, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TextInput,
  Alert,
  ActivityIndicator,
  Pressable,
} from 'react-native';
import { accessReasonNow, useAccessChecker, useTrainingAccess } from '../../src/data/siteAccess';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import {
  AppScreen,
  AppHeader,
  EmptyState,
  PrimaryButton,
  SemanticIcon,
  TrainingStatusChip,
  SessionStatusChip,
  ReadOnlySiteBanner,
} from '../../src/components/common';
import { DemoModeBanner } from '../../src/components/agent';
import { colors, radius, spacing, typography } from '../../src/theme';
import { useAuthStore } from '../../src/stores/useAuthStore';
import { useDemoModeStore } from '../../src/stores/useDemoModeStore';
import {
  createSeance,
  getFormation,
  listSeances,
  updateFormation,
  type FormationRow,
  type SeanceRow,
} from '../../src/data/repositories/formationsRepository';
import { useSmartBack } from '../../src/navigation';
import { listSiteCooperatives, type SiteCooperativeListItem } from '../../src/data';
import { useSiteContext } from '../../src/stores/useSiteContext';
import { haptics } from '../../src/utils/haptics';
import { TRAINING_THEMES } from '../../src/training/trainingStats';

export default function FormationDetailScreen() {
  const router = useRouter();
  const { goBack } = useSmartBack();
  const { formationId, siteId, askCoop } = useLocalSearchParams<{
    formationId: string;
    siteId: string;
    /** Opened from the site menu: no cooperative is opened yet, the agent picks one. */
    askCoop?: string;
  }>();
  const { user, profile } = useAuthStore();
  const demoEnabled = useDemoModeStore((s) => s.enabled);
  const accountId = user?.id || profile?.id || 'local-account';

  const [formation, setFormation] = useState<FormationRow | null>(null);
  /** A training of a cooperative: its agents (or the chef of the sector) act; others read. */
  const accessReason = useTrainingAccess(siteId || formation?.site_id, formation?.site_cooperative_id);
  const canAct = accessReason === 'ok';
  const checkAccess = useAccessChecker();
  const [seances, setSeances] = useState<SeanceRow[]>([]);
  const [lieu, setLieu] = useState('');
  /** The session's cooperative, detected from the cooperative opened on the site screen. */
  const currentCooperativeId = useSiteContext((s) => s.currentCooperativeId);
  const [cooperatives, setCooperatives] = useState<SiteCooperativeListItem[]>([]);
  const [seanceCoopId, setSeanceCoopId] = useState<string | null>(null);
  const [choosingCoop, setChoosingCoop] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editTheme, setEditTheme] = useState('');
  const [editFormateur, setEditFormateur] = useState('');
  const [editLieu, setEditLieu] = useState('');
  const [editObjectives, setEditObjectives] = useState('');
  const [loading, setLoading] = useState(true);
  /** True once the screen has been shown: later refreshes keep it on screen. */
  const loadedRef = useRef(false);

  const load = useCallback(async () => {
    if (!formationId) return;
    // Spinner only the first time: after an action the screen stays shown while it refreshes.
    if (!loadedRef.current) setLoading(true);
    try {
      const f = await getFormation(accountId, formationId);
      setFormation(f);
      if (f) {
        setEditTheme(f.theme);
        setEditFormateur(f.formateur || '');
        setEditLieu(f.lieu || '');
        setEditObjectives(f.objectives || '');
      }
      setSeances(await listSeances(accountId, formationId));
      const site = siteId || f?.site_id;
      const coops = site ? await listSiteCooperatives(site).catch(() => []) : [];
      setCooperatives(coops);
      // The training's own cooperative first; else the one opened on the site screen; else the only one.
      // (Among the cooperatives the agent works on.)
      const mine = coops.filter((c) => accessReasonNow({ siteId: site, siteCooperativeId: c.id }) === 'ok');
      const onlyOne = mine.length === 1 ? mine[0].id : null;
      const own = coops.find((c) => c.id === f?.site_cooperative_id)?.id ?? null;
      const detected =
        own ??
        (askCoop === '1' ? onlyOne : mine.find((c) => c.id === currentCooperativeId)?.id ?? onlyOne);
      setSeanceCoopId(detected);
      setChoosingCoop(false);
    } finally {
      loadedRef.current = true;
      setLoading(false);
    }
  }, [accountId, formationId, siteId, currentCooperativeId, askCoop]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const onSaveMeta = async () => {
    if (!formationId) return;
    const theme = editTheme || formation?.theme || TRAINING_THEMES[0];
    try {
      // The theme is the training's title.
      await updateFormation(accountId, formationId, {
        title: theme,
        theme,
        formateur: editFormateur.trim() || null,
        lieu: editLieu.trim() || null,
        objectives: editObjectives.trim() || null,
      });
      haptics.notificationSuccess();
      setEditing(false);
      await load();
    } catch (e: unknown) {
      Alert.alert('Erreur', e instanceof Error ? e.message : 'Échec');
    }
  };

  const coopLabel = (c: SiteCooperativeListItem) => (c.code ? `${c.code} — ${c.name}` : c.name);
  const seanceCoop = cooperatives.find((c) => c.id === seanceCoopId) ?? null;
  /** Cooperatives where the agent may hold a session (the training's own one stays). */
  const coopChoices = cooperatives.filter(
    (c) =>
      c.id === formation?.site_cooperative_id ||
      checkAccess({ siteId: siteId || formation?.site_id, siteCooperativeId: c.id }) === 'ok'
  );
  /** Once a training has its cooperative, it keeps it: every session gathers that cooperative's planters. */
  const coopLocked = Boolean(formation?.site_cooperative_id) && seanceCoop?.id === formation?.site_cooperative_id;

  const onAddSeance = async () => {
    if (!formationId) return;
    if (cooperatives.length > 0 && !seanceCoop) {
      Alert.alert('Coopérative requise', 'Choisissez la coopérative de la formation.');
      return;
    }
    try {
      // The training keeps its cooperative: older trainings get it with their first new session.
      if (formation && seanceCoop && !formation.site_cooperative_id) {
        await updateFormation(accountId, formationId, {
          title: formation.title,
          theme: formation.theme,
          formateur: formation.formateur,
          lieu: formation.lieu,
          objectives: formation.objectives,
          siteCooperativeId: seanceCoop.id,
        });
      }
      const id = await createSeance(accountId, {
        formationId,
        startsAt: new Date().toISOString(),
        lieu: seanceCoop ? coopLabel(seanceCoop) : lieu.trim() || null,
        siteCooperativeId: seanceCoop?.id ?? null,
      });
      haptics.notificationSuccess();
      setLieu('');
      await load();
      router.push({
        pathname: '/(protected)/seance-detail',
        params: { seanceId: id, siteId: siteId || formation?.site_id || '' },
      } as never);
    } catch (e: unknown) {
      Alert.alert('Erreur', e instanceof Error ? e.message : 'Échec');
    }
  };

  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader
        title={formation?.title || 'Formation'}
        subtitle="Programme et séances"
        onBack={goBack}
        rightActions={
          formation && formation.status !== 'cancelled' && canAct ? (
            <Pressable
              onPress={() => {
                haptics.selection();
                setEditing((v) => !v);
              }}
              style={styles.headerBtn}
              accessibilityLabel="Modifier"
            >
              <Text style={styles.headerBtnText}>{editing ? 'Fermer' : 'Modifier'}</Text>
            </Pressable>
          ) : null
        }
      />
      <View style={styles.body}>
        {!canAct ? <ReadOnlySiteBanner reason={accessReason} /> : null}
        {demoEnabled ? <DemoModeBanner /> : null}
        {loading ? (
          <ActivityIndicator color={colors.vert} />
        ) : (
          <>
            {editing ? (
              <View style={styles.card}>
                <Text style={styles.section}>Métadonnées</Text>
                <Text style={styles.meta}>Thème (c’est aussi le titre)</Text>
                <View style={styles.themeWrap}>
                  {TRAINING_THEMES.map((th) => (
                    <Pressable
                      key={th}
                      onPress={() => setEditTheme(th)}
                      style={[styles.themeChip, editTheme === th && styles.themeChipOn]}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: editTheme === th }}
                    >
                      <Text style={[styles.themeChipText, editTheme === th && styles.themeChipTextOn]}>
                        {th}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <TextInput
                  style={styles.input}
                  placeholder="Formateur"
                  value={editFormateur}
                  onChangeText={setEditFormateur}
                  placeholderTextColor={colors.horsLigne}
                />
                <TextInput
                  style={styles.input}
                  placeholder="Lieu"
                  value={editLieu}
                  onChangeText={setEditLieu}
                  placeholderTextColor={colors.horsLigne}
                />
                <TextInput
                  style={[styles.input, { minHeight: 80 }]}
                  placeholder="Objectifs"
                  value={editObjectives}
                  onChangeText={setEditObjectives}
                  multiline
                  placeholderTextColor={colors.horsLigne}
                />
                <PrimaryButton title="Enregistrer" onPress={onSaveMeta} />
              </View>
            ) : (
              <View style={styles.card}>
                <Text style={styles.meta}>{formation?.theme}</Text>
                <TrainingStatusChip status={formation?.status} style={styles.chip} />
                {formation?.formateur ? (
                  <Text style={styles.meta}>Formateur : {formation.formateur}</Text>
                ) : null}
                {formation?.lieu ? <Text style={styles.meta}>Lieu : {formation.lieu}</Text> : null}
                {formation?.objectives ? (
                  <Text style={styles.meta}>{formation.objectives}</Text>
                ) : null}
              </View>
            )}

            <Text style={styles.section}>Nouvelle séance</Text>
            {cooperatives.length === 0 ? (
              <TextInput
                style={styles.input}
                placeholder="Lieu (optionnel)"
                value={lieu}
                onChangeText={setLieu}
                placeholderTextColor={colors.horsLigne}
              />
            ) : seanceCoop && (!choosingCoop || coopLocked) ? (
              <View style={styles.coopCard}>
                <SemanticIcon name="home" size={20} color={colors.vert} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.coopKicker}>Coopérative de la formation</Text>
                  <Text style={styles.coopName}>{coopLabel(seanceCoop)}</Text>
                </View>
                {coopChoices.length > 1 && !coopLocked ? (
                  <Pressable onPress={() => setChoosingCoop(true)} hitSlop={8} accessibilityRole="button">
                    <Text style={styles.coopChange}>Changer</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : (
              <View style={{ marginBottom: spacing.s }}>
                <Text style={styles.coopKicker}>Dans quelle coopérative se tient la formation ?</Text>
                {coopChoices.map((c) => (
                  <Pressable
                    key={c.id}
                    onPress={() => {
                      haptics.selection();
                      setSeanceCoopId(c.id);
                      setChoosingCoop(false);
                    }}
                    style={[styles.coopOption, seanceCoopId === c.id && styles.coopOptionOn]}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: seanceCoopId === c.id }}
                  >
                    <Text style={styles.coopName}>{coopLabel(c)}</Text>
                  </Pressable>
                ))}
              </View>
            )}
            {canAct ? <PrimaryButton title="Créer une séance" onPress={onAddSeance} /> : null}

            <Text style={[styles.section, { marginTop: spacing.l }]}>Séances</Text>
            <FlatList
              data={seances}
              keyExtractor={(i) => i.id}
              ListEmptyComponent={
                <EmptyState
                  semanticIcon="calendar"
                  title="Aucune séance"
                  description="Ajoutez une rencontre pour le pointage."
                />
              }
              renderItem={({ item }) => (
                <Pressable
                  style={styles.seanceCard}
                  onPress={() => {
                    haptics.selection();
                    router.push({
                      pathname: '/(protected)/seance-detail',
                      params: {
                        seanceId: item.id,
                        siteId: siteId || formation?.site_id || '',
                      },
                    } as never);
                  }}
                >
                  <SemanticIcon name="calendar" size={20} color={colors.vert} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.title}>
                      {new Date(item.starts_at).toLocaleString('fr-FR')}
                    </Text>
                    <Text style={styles.meta}>{item.lieu || 'Lieu non renseigné'}</Text>
                    <SessionStatusChip status={item.status} style={styles.chip} />
                  </View>
                  <SemanticIcon name="next" size={18} color={colors.texteSecondaire} />
                </Pressable>
              )}
            />
          </>
        )}
      </View>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  chip: { marginTop: spacing.xs },
  coopCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.s,
    padding: spacing.sm,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.vert,
    backgroundColor: colors.vertClair,
    marginBottom: spacing.s,
  },
  coopKicker: { ...typography.presets.labelSmall, color: colors.texteSecondaire, marginBottom: 2 },
  coopName: { ...typography.presets.labelMedium, fontFamily: typography.fontFamily.bold, color: colors.texte },
  coopChange: { ...typography.presets.labelMedium, color: colors.vert, fontFamily: typography.fontFamily.bold },
  coopOption: {
    minHeight: 48,
    justifyContent: 'center',
    padding: spacing.s,
    borderRadius: radius.s,
    borderWidth: 1,
    borderColor: colors.bordure,
    backgroundColor: colors.blanc,
    marginTop: spacing.xs,
  },
  coopOptionOn: { borderColor: colors.vert, backgroundColor: colors.vertClair },
  themeWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginBottom: spacing.s },
  themeChip: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing.s,
    borderRadius: radius.s,
    borderWidth: 1,
    borderColor: colors.bordure,
    backgroundColor: colors.blanc,
  },
  themeChipOn: { borderColor: colors.vert, backgroundColor: colors.vertClair },
  themeChipText: { ...typography.presets.labelSmall, color: colors.texteSecondaire },
  themeChipTextOn: { color: colors.vert, fontFamily: typography.fontFamily.bold },
  body: { flex: 1, padding: spacing.m },
  headerBtn: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing.s,
  },
  headerBtnText: {
    ...typography.presets.labelLarge,
    color: colors.vert,
    fontFamily: typography.fontFamily.bold,
  },
  card: {
    backgroundColor: colors.blanc,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.bordure,
    padding: spacing.m,
    marginBottom: spacing.m,
  },
  section: {
    ...typography.presets.titleSmall,
    fontFamily: typography.fontFamily.bold,
    marginBottom: spacing.s,
    color: colors.texte,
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
  },
  seanceCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.s,
    backgroundColor: colors.blanc,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.bordure,
    padding: spacing.m,
    marginBottom: spacing.s,
    minHeight: 64,
  },
  title: {
    ...typography.presets.labelLarge,
    fontFamily: typography.fontFamily.bold,
    color: colors.texte,
  },
  meta: {
    ...typography.presets.bodySmall,
    color: colors.texteSecondaire,
  },
  status: {
    ...typography.presets.labelMedium,
    color: colors.vert,
    fontFamily: typography.fontFamily.semibold,
    marginTop: spacing.xs,
  },
});
