import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Alert,
  ActivityIndicator,
  Pressable,
} from 'react-native';
import { useLocalSearchParams, useFocusEffect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import {
  AppScreen,
  AppHeader,
  EmptyState,
  PrimaryButton,
  SecondaryButton,
  SemanticIcon,
} from '../../src/components/common';
import { DemoModeBanner } from '../../src/components/agent';
import { colors, radius, spacing, typography } from '../../src/theme';
import { useAuthStore } from '../../src/stores/useAuthStore';
import { useDemoModeStore } from '../../src/stores/useDemoModeStore';
import {
  archivePlanteur,
  getPlanteurById,
  getPlanteurDependencies,
  listMapFeatures,
  listParcellesForPlanteur,
  saveMapFeature,
  type ParcelleListItem,
  type PlanteurDetail,
} from '../../src/data';
import { Routes, useSmartBack, useSmartNavigation } from '../../src/navigation';
import { consentResumeStep } from '../../src/data/repositories/surveyConsentsRepository';
import type { ConsentStep } from '../../src/survey/consentPolicy';
import { haptics } from '../../src/utils/haptics';
import { mappingStatusLabel } from '../../src/mapping/labels';
import type { MapFeature } from '../../src/mapping/mapFeatures';
import { formatPlantationPosition, type PlantationPosition } from '../../src/mapping/plantationPosition';
import { takeCurrentPosition } from '../../src/mapping/takeCurrentPosition';
import { WeakPositionSheet } from '../../src/components/mapping/WeakPositionSheet';
import { useMappingSettings } from '../../src/mapping/useMappingSettings';
import { useLocaleStore } from '../../src/stores/useLocaleStore';
import { consentRowFor, listConsentRows } from '../../src/data/repositories/surveyConsentsRepository';
import { consentListPhase } from '../../src/survey/consentPolicy';
import {
  displayQuestionnaireTitle,
  loadProducerSurveys,
  type ProducerSurveyItem,
} from '../../src/survey/loadProducerSurveys';
import { SURVEY_HUBS } from '../../src/survey/surveyHubCategories';
import { planterTasks, type PlanterTask, type TaskState } from '../../src/survey/planterTasks';
import { listTrainingsForPlanteur, type PlanterTraining } from '../../src/data/repositories/formationsRepository';

const HUB_ORDER: string[] = SURVEY_HUBS.map((h) => h.id);

const STATE_LABEL: Record<TaskState, string> = {
  done: 'Fait',
  in_progress: 'En cours',
  todo: 'À faire',
  declined: 'Refusé',
};

export default function PlanteurDetailScreen() {
  const { t } = useTranslation();
  const nav = useSmartNavigation();
  const router = useRouter();
  const { goBack } = useSmartBack();
  const { planteurId } = useLocalSearchParams<{ planteurId: string }>();
  const { user, profile, userRole } = useAuthStore();
  /** Once saved, only the administrator can still change or archive a planter. */
  const isAdmin = (userRole || profile?.role) === 'ADMIN';
  const demoEnabled = useDemoModeStore((s) => s.enabled);
  const accountId = user?.id || profile?.id || 'local-account';

  const [planteur, setPlanteur] = useState<PlanteurDetail | null>(null);
  const [parcelles, setParcelles] = useState<ParcelleListItem[]>([]);
  const [trainings, setTrainings] = useState<PlanterTraining[]>([]);
  const [features, setFeatures] = useState<MapFeature[]>([]);
  const [loading, setLoading] = useState(true);
  const [consentStep, setConsentStep] = useState<ConsentStep | null>(null);
  const [locatingHome, setLocatingHome] = useState(false);
  const mappingSettings = useMappingSettings();
  const locale = useLocaleStore((s) => s.displayLocale);
  /** Surveys of the planter with their consent-aware phase, in category order. */
  const [surveys, setSurveys] = useState<Array<{ item: ProducerSurveyItem; phase: ReturnType<typeof consentListPhase> }>>(
    []
  );

  const load = useCallback(async () => {
    if (!planteurId) return;
    setLoading(true);
    try {
      const p = await getPlanteurById(accountId, planteurId);
      setPlanteur(p);
      setParcelles(await listParcellesForPlanteur(accountId, planteurId));
      setTrainings(await listTrainingsForPlanteur(planteurId).catch(() => []));
      setFeatures(await listMapFeatures({ planteurId }).catch(() => []));
      setConsentStep((await consentResumeStep(accountId, planteurId)).step);
      if (p) {
        const [items, consents] = await Promise.all([
          loadProducerSurveys(accountId, p.siteId, planteurId).catch(() => [] as ProducerSurveyItem[]),
          listConsentRows(accountId, planteurId).catch(() => []),
        ]);
        const rank = (hub: string) => (HUB_ORDER.includes(hub) ? HUB_ORDER.indexOf(hub) : HUB_ORDER.length);
        setSurveys(
          [...items]
            .sort((a, b) => rank(a.hub) - rank(b.hub))
            .map((item) => ({
              item,
              phase: consentListPhase(consentRowFor(consents, item.questionnaireId)?.snapshot ?? null, item.status),
            }))
        );
      }
    } finally {
      setLoading(false);
    }
  }, [accountId, planteurId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  /** The household is the planter's « maison » landmark: one per planter, kept on the site map. */
  const household = features.find((f) => f.featureType === 'maison') ?? null;
  const householdPoint =
    household?.geometry.type === 'Point'
      ? { lng: household.geometry.coordinates[0], lat: household.geometry.coordinates[1] }
      : null;

  const saveHousehold = async (pos: PlantationPosition) => {
    if (!planteur) return;
    await saveMapFeature(
      accountId,
      {
        siteId: planteur.siteId,
        planteurId: planteur.id,
        featureType: 'maison',
        label: household?.label || 'Ménage',
        geometry: { type: 'Point', coordinates: [pos.lng, pos.lat] },
        accuracyM: pos.accuracyM,
        altitudeM: pos.altitude,
        capturedAt: pos.capturedAt,
      },
      household?.id
    );
    haptics.notificationSuccess();
    setFeatures(await listMapFeatures({ planteurId: planteur.id }).catch(() => []));
  };

  const showHouseholdError = (e: unknown) =>
    Alert.alert('Erreur', e instanceof Error ? e.message : 'Échec de l’enregistrement de la position.');

  /** Medium-accuracy reading waiting for the agent's choice (retry or keep). */
  const [weakHome, setWeakHome] = useState<PlantationPosition | null>(null);
  const [savingWeakHome, setSavingWeakHome] = useState(false);
  const keepWeakHome = async () => {
    if (!weakHome) return;
    setSavingWeakHome(true);
    try {
      await saveHousehold(weakHome);
      setWeakHome(null);
    } catch (e: unknown) {
      showHouseholdError(e);
    } finally {
      setSavingWeakHome(false);
    }
  };

  /** « Emplacement du ménage »: the agent stands at the household, one tap records where it is. */
  const takeHouseholdPosition = async () => {
    if (!planteur || locatingHome) return;
    setLocatingHome(true);
    try {
      const res = await takeCurrentPosition(mappingSettings);
      if (!res.ok) {
        Alert.alert(res.title, res.message);
        return;
      }
      if (res.weak) {
        setWeakHome(res.position);
        return;
      }
      await saveHousehold(res.position);
    } catch (e: unknown) {
      showHouseholdError(e);
    } finally {
      setLocatingHome(false);
    }
  };

  const onHouseholdPress = () => {
    haptics.selection();
    if (!household) {
      void takeHouseholdPosition();
      return;
    }
    Alert.alert('Emplacement du ménage', 'Vous êtes au ménage ? La nouvelle position remplacera l’ancienne.', [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Récupérer point GPS', onPress: () => void takeHouseholdPosition() },
    ]);
  };

  const onArchive = async () => {
    if (!planteurId) return;
    const deps = await getPlanteurDependencies(accountId, planteurId);
    const detail =
      deps.parcelles > 0
        ? `\n\n${deps.parcelles} parcelle(s) liée(s) conservée(s). Aucune suppression définitive.`
        : '\n\nAucune parcelle active. Le planteur sera archivé (pas effacé).';

    Alert.alert('Archiver le planteur', `Confirmer l’archivage ?${detail}`, [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Archiver',
        style: 'destructive',
        onPress: async () => {
          try {
            await archivePlanteur(accountId, planteurId);
            haptics.notificationSuccess();
            nav.returnToList(Routes.agentPlanteurs);
          } catch (e: unknown) {
            Alert.alert('Erreur', e instanceof Error ? e.message : 'Échec');
          }
        },
      },
    ]);
  };

  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader
        title={
          planteur
            ? `${planteur.prenoms} ${planteur.nom}`.trim() || planteur.code
            : 'Planteur'
        }
        subtitle={planteur?.code}
        onBack={goBack}
        rightActions={
          isAdmin && planteur && planteur.status === 'active' ? (
            <Pressable
              onPress={() => {
                haptics.selection();
                void nav.openPlanteurForm({
                  planteurId: planteur.id,
                  siteId: planteur.siteId,
                  mode: 'edit',
                });
              }}
              style={styles.headerBtn}
              accessibilityRole="button"
              accessibilityLabel="Modifier"
            >
              <Text style={styles.headerBtnText}>Modifier</Text>
            </Pressable>
          ) : null
        }
      />
      <ScrollView contentContainerStyle={styles.body}>
        {demoEnabled ? <DemoModeBanner /> : null}
        {loading ? (
          <ActivityIndicator color={colors.vert} />
        ) : !planteur ? (
          <EmptyState
            semanticIcon="producer"
            title="Planteur introuvable"
            description="Fiche absente ou archivée."
          />
        ) : (
          <>
            <View style={styles.card}>
              <Text style={styles.meta}>
                {t('producerHub.phone')} : {planteur.telephone || '—'}
              </Text>
              {planteur.villageNom ? <Text style={styles.meta}>Village : {planteur.villageNom}</Text> : null}
              {planteur.anneeNaissance ? (
                <Text style={styles.meta}>Année de naissance : {planteur.anneeNaissance}</Text>
              ) : null}
              {planteur.idDocumentNumber ? <Text style={styles.meta}>CNI : {planteur.idDocumentNumber}</Text> : null}
              <Text style={styles.meta}>
                {t('producerHub.status')} : {planteur.status}
              </Text>
              <Text style={styles.meta}>
                {parcelles.length === 0
                  ? t('producerHub.parcelsNone')
                  : t('producerHub.parcelsSummary', {
                      count: parcelles.length,
                      ha: parcelles
                        .reduce((sum, p) => sum + (p.superficieDeclareeHa ?? 0), 0)
                        .toFixed(1),
                    })}
              </Text>
            </View>

            {(() => {
              const { tasks, done, total } = planterTasks({
                consentStep,
                hasHouseholdLocation: householdPoint != null,
                surveys: surveys.map((sv) => ({
                  title: displayQuestionnaireTitle(sv.item.title, locale === 'en' ? 'en' : 'fr'),
                  phase: sv.phase,
                })),
                parcels: parcelles.map((p) => ({ id: p.id, label: p.name || p.code, mappingStatus: p.mappingStatus })),
              });
              const openTask = (task: PlanterTask) => {
                if (!planteur) return;
                haptics.selection();
                if (task.kind === 'consent') {
                  router.push({
                    pathname: Routes.surveyConsent,
                    params: { planteurId: planteur.id, siteId: planteur.siteId },
                  } as never);
                } else if (task.kind === 'household') {
                  onHouseholdPress();
                } else if (task.kind === 'survey') {
                  const sv = surveys[task.surveyIndex];
                  if (!sv || task.state === 'declined') return;
                  void nav.startSurvey({
                    questionnaireId: sv.item.questionnaireId,
                    versionNumber: sv.item.versionNumber,
                    siteId: planteur.siteId,
                    planteurId: planteur.id,
                    responseId: sv.item.responseId,
                    origin: 'terrain',
                  });
                } else {
                  void nav.openParcelle({ planteurId: planteur.id, parcelleId: task.parcelId, siteId: planteur.siteId });
                }
              };
              const detail = (task: PlanterTask): string => {
                if (task.kind === 'household') {
                  if (locatingHome) return 'Recherche du GPS…';
                  if (householdPoint) {
                    return `${formatPlantationPosition(householdPoint)}${
                      household?.accuracyM != null ? ` · ${household.accuracyM} m` : ''
                    }`;
                  }
                  return 'Touchez ici une fois au ménage';
                }
                if (task.kind === 'parcel') {
                  const p = parcelles.find((x) => x.id === task.parcelId);
                  if (!p) return STATE_LABEL[task.state];
                  const ha = p.superficieDeclareeHa != null ? `${p.superficieDeclareeHa} ha · ` : '';
                  return `${ha}${mappingStatusLabel(p.mappingStatus)}`;
                }
                if (task.kind === 'survey') {
                  const sv = surveys[task.surveyIndex];
                  if (sv?.phase === 'consent_pending') return 'Consentement à terminer';
                  if (task.state === 'in_progress' && sv?.item.currentStep) return `En cours · étape ${sv.item.currentStep}`;
                }
                return STATE_LABEL[task.state];
              };
              const pct = total > 0 ? Math.round((done / total) * 100) : 0;
              return (
                <>
                  <View style={styles.progressCard}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.section}>Tâches du planteur</Text>
                      <Text style={styles.progressCount}>
                        {done} / {total} faites
                      </Text>
                    </View>
                    <View style={styles.progressTrack}>
                      <View style={[styles.progressFill, { width: `${pct}%` }]} />
                    </View>
                  </View>
                  {tasks.map((task) => {
                    const busy = task.kind === 'household' && locatingHome;
                    const disabled =
                      planteur.status !== 'active' || busy || (task.kind === 'survey' && task.state === 'declined');
                    return (
                      <Pressable
                        key={task.key}
                        style={({ pressed }) => [
                          styles.taskRow,
                          task.state === 'done' && styles.taskRowDone,
                          pressed && { opacity: 0.75 },
                        ]}
                        disabled={disabled}
                        onPress={() => openTask(task)}
                        accessibilityRole="button"
                        accessibilityLabel={`${task.title} : ${STATE_LABEL[task.state]}`}
                      >
                        {busy ? (
                          <ActivityIndicator color={colors.vert} />
                        ) : (
                          <SemanticIcon
                            name={
                              task.state === 'done'
                                ? 'checkboxOn'
                                : task.state === 'declined'
                                  ? 'cancel'
                                  : task.state === 'in_progress'
                                    ? 'pending'
                                    : 'checkboxOff'
                            }
                            size={24}
                            color={
                              task.state === 'done'
                                ? colors.succes
                                : task.state === 'declined'
                                  ? colors.erreur
                                  : task.state === 'in_progress'
                                    ? colors.attentionFonce
                                    : colors.texteSecondaire
                            }
                          />
                        )}
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.taskTitle, task.state === 'done' && styles.taskTitleDone]}>
                            {task.title}
                          </Text>
                          <Text
                            style={[
                              styles.meta,
                              task.state === 'in_progress' && { color: colors.attentionFonce },
                              task.state === 'declined' && { color: colors.erreur },
                            ]}
                          >
                            {detail(task)}
                          </Text>
                        </View>
                        {disabled ? null : <SemanticIcon name="next" size={18} color={colors.texteSecondaire} />}
                      </Pressable>
                    );
                  })}
                </>
              );
            })()}

            <View style={styles.card}>
              <Text style={styles.section}>Parcelles et cartographie</Text>
              {parcelles.length === 0 ? <Text style={styles.meta}>Aucune parcelle enregistrée.</Text> : null}
              {parcelles.map((p) => (
                <Pressable
                  key={p.id}
                  style={styles.listRow}
                  accessibilityRole="button"
                  onPress={() => {
                    haptics.selection();
                    void nav.openParcelle({ planteurId: planteur.id, parcelleId: p.id, siteId: planteur.siteId });
                  }}
                >
                  <SemanticIcon
                    name="parcel"
                    size={20}
                    color={p.mappingStatus === 'not_started' ? colors.texteSecondaire : colors.vert}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.taskTitle}>{p.name || p.code}</Text>
                    <Text style={styles.meta}>
                      {p.superficieDeclareeHa != null ? `${p.superficieDeclareeHa} ha · ` : ''}
                      {mappingStatusLabel(p.mappingStatus)}
                    </Text>
                  </View>
                  <SemanticIcon name="next" size={18} color={colors.texteSecondaire} />
                </Pressable>
              ))}
              {planteur.status === 'active' ? (
                <Pressable
                  style={styles.addParcel}
                  accessibilityRole="button"
                  onPress={() => {
                    haptics.selection();
                    void nav.openParcelle({ planteurId: planteur.id, siteId: planteur.siteId });
                  }}
                >
                  <Text style={styles.link}>+ Ajouter une parcelle</Text>
                </Pressable>
              ) : null}
            </View>

            <View style={styles.card}>
              <Text style={styles.section}>Formations suivies</Text>
              {trainings.length === 0 ? (
                <Text style={styles.meta}>Aucune formation suivie pour le moment.</Text>
              ) : null}
              {trainings.map((tr) => (
                <Pressable
                  key={tr.seanceId}
                  style={styles.listRow}
                  accessibilityRole="button"
                  onPress={() => {
                    haptics.selection();
                    router.push({
                      pathname: Routes.seanceDetail,
                      params: { seanceId: tr.seanceId, siteId: tr.siteId },
                    } as never);
                  }}
                >
                  <SemanticIcon name="school" size={20} color={colors.vert} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.taskTitle}>{tr.formationTitle}</Text>
                    <Text style={styles.meta}>
                      {[
                        tr.theme,
                        tr.startsAt ? new Date(tr.startsAt).toLocaleDateString('fr-FR') : '',
                        tr.seanceStatus === 'closed' ? 'enregistrée' : 'en cours',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </View>
                  <SemanticIcon name="next" size={18} color={colors.texteSecondaire} />
                </Pressable>
              ))}
            </View>

            <Pressable
              style={styles.addParcel}
              accessibilityRole="button"
              accessibilityLabel={t('producerHub.seeSurveys')}
              onPress={() => {
                haptics.selection();
                void nav.openProducerSurveys(planteur.id, planteur.siteId);
              }}
            >
              <Text style={styles.link}>Voir les enquêtes par catégorie</Text>
            </Pressable>

            {isAdmin && planteur.status === 'active' ? (
              <View style={styles.archiveBlock}>
                <SecondaryButton title="Archiver le planteur" onPress={onArchive} />
                <Text style={styles.hint}>
                  L’archivage retire la fiche de la liste active. Les parcelles ne sont pas
                  effacées.
                </Text>
              </View>
            ) : null}

            <PrimaryButton
              title="Retour à la liste"
              onPress={() => void goBack()}
              style={{ marginTop: spacing.m }}
            />
          </>
        )}
      </ScrollView>
      <WeakPositionSheet
        visible={weakHome != null}
        place="Emplacement du ménage"
        accuracyM={weakHome?.accuracyM ?? null}
        settings={mappingSettings}
        saving={savingWeakHome}
        onClose={() => setWeakHome(null)}
        onSave={() => void keepWeakHome()}
        onRetry={() => {
          setWeakHome(null);
          void takeHouseholdPosition();
        }}
      />
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.s,
    paddingVertical: spacing.s,
    borderTopWidth: 1,
    borderTopColor: colors.bordure,
  },
  body: { padding: spacing.m, paddingBottom: spacing.xxl },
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
    gap: spacing.xs,
  },
  hubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.s,
    minHeight: 64,
    backgroundColor: colors.blanc,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.vert,
    paddingHorizontal: spacing.m,
    marginBottom: spacing.m,
  },
  hubTitle: {
    ...typography.presets.titleMedium,
    color: colors.texte,
    flex: 1,
    fontFamily: typography.fontFamily.bold,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.s,
  },
  section: {
    ...typography.presets.titleSmall,
    fontFamily: typography.fontFamily.bold,
    color: colors.texte,
  },
  link: {
    ...typography.presets.labelLarge,
    color: colors.vert,
    fontFamily: typography.fontFamily.bold,
  },
  parcelleCard: {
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
  archiveBlock: { marginTop: spacing.l, gap: spacing.s },
  progressCard: {
    backgroundColor: colors.blanc,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.bordure,
    padding: spacing.m,
    marginBottom: spacing.s,
  },
  progressCount: { ...typography.presets.labelLarge, color: colors.vert, fontFamily: typography.fontFamily.bold },
  progressTrack: { height: 8, borderRadius: 4, backgroundColor: colors.bordure, overflow: 'hidden' },
  progressFill: { height: 8, borderRadius: 4, backgroundColor: colors.succes },
  taskRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.s,
    minHeight: 60,
    backgroundColor: colors.blanc,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.bordure,
    paddingHorizontal: spacing.m,
    paddingVertical: spacing.s,
    marginBottom: spacing.xs,
  },
  taskRowDone: { backgroundColor: colors.vertClair, borderColor: colors.vertClair },
  taskTitle: { ...typography.presets.labelLarge, fontFamily: typography.fontFamily.bold, color: colors.texte },
  taskTitleDone: { color: colors.vert },
  addParcel: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  hint: {
    ...typography.presets.labelSmall,
    color: colors.texteSecondaire,
  },
});
