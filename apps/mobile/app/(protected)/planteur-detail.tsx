import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Alert,
  ActivityIndicator,
  Pressable,
  Image,
  Modal,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useCanActOnSite } from '../../src/data/siteAccess';
import { useLocalSearchParams, useFocusEffect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import {
  AppScreen,
  AppHeader,
  EmptyState,
  FormTextField,
  PrimaryButton,
  SecondaryButton,
  SemanticIcon,
  SessionStatusChip,
  TertiaryButton,
  ReadOnlySiteBanner,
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
  listSiteMapPlots,
  listParcellesForPlanteur,
  saveMapFeature,
  type ParcelleListItem,
  type PlanteurDetail,
  planterSexLabel,
} from '../../src/data';
import { Routes, useSmartBack, useSmartNavigation } from '../../src/navigation';
import { consentResumeStep } from '../../src/data/repositories/surveyConsentsRepository';
import type { ConsentStep } from '../../src/survey/consentPolicy';
import { haptics } from '../../src/utils/haptics';
import { planterDisplayName } from '../../src/utils/planterSort';
import { mappingStatusLabel } from '../../src/mapping/labels';
import { mapFeatureTypeInfo, type MapFeature } from '../../src/mapping/mapFeatures';
import { ParcelMap, type MapPlot } from '../../src/components/mapping/ParcelMap';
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
import { getPlanterPhotoUri, savePlanterPhoto } from '../../src/data/repositories/planterSignatureRepository';
import { cleanIdNumber, cleanPhoneNumber, parseBirthYear } from '../../src/data/planteurCode';
import { completePlanteur } from '../../src/data/repositories/planteursRepository';
import { decimalFr, formatHectares, plural, statusLabel } from '../../src/utils/format';

const HUB_ORDER: string[] = SURVEY_HUBS.map((h) => h.id);

/** What the agent can add on an imported planter, one window for the three. */
type MissingInfo = 'phone' | 'birthYear' | 'cni';
const MISSING_INFO: Record<
  MissingInfo,
  {
    add: string;
    title: string;
    label: string;
    placeholder: string;
    save: string;
    error: string;
    icon: 'phone' | 'calendar' | 'document';
    keyboard: 'phone-pad' | 'number-pad' | 'default';
    maxLength?: number;
    read: (typed: string) => Parameters<typeof completePlanteur>[2] | null;
  }
> = {
  phone: {
    add: 'Ajouter un numéro de téléphone',
    title: 'Numéro de téléphone',
    label: 'Téléphone',
    placeholder: '6 77 12 34 56',
    save: 'Enregistrer le numéro',
    error: 'Numéro incomplet : tapez 8 à 15 chiffres, par exemple 6 77 12 34 56.',
    icon: 'phone',
    keyboard: 'phone-pad',
    read: (typed) => {
      const telephone = cleanPhoneNumber(typed);
      return telephone ? { telephone } : null;
    },
  },
  birthYear: {
    add: 'Ajouter son année de naissance',
    title: 'Année de naissance',
    label: 'Année de naissance',
    placeholder: 'ex. 1978',
    save: 'Enregistrer l’année',
    error: 'Tapez l’année sur 4 chiffres, par exemple 1978.',
    icon: 'calendar',
    keyboard: 'number-pad',
    maxLength: 4,
    read: (typed) => {
      const anneeNaissance = parseBirthYear(typed);
      return anneeNaissance ? { anneeNaissance } : null;
    },
  },
  cni: {
    add: 'Ajouter le numéro de CNI',
    title: 'Numéro de CNI',
    label: 'Numéro de CNI',
    placeholder: 'Numéro écrit sur la carte',
    save: 'Enregistrer la CNI',
    error: 'Numéro incomplet : tapez au moins 6 lettres et chiffres, comme sur la carte.',
    icon: 'document',
    keyboard: 'default',
    maxLength: 40,
    read: (typed) => {
      const idDocumentNumber = cleanIdNumber(typed);
      return idDocumentNumber ? { idDocumentNumber } : null;
    },
  },
};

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
  /**
   * Agents read every planter but act only on those of their site (the ADG: of every site):
   * elsewhere the page is read-only (same rule as the server, migration 033).
   */
  const canAct = useCanActOnSite(planteur?.siteId);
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

  /** Photo taken when the planter was registered, or later from this page. */
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [savingPhoto, setSavingPhoto] = useState(false);
  /** « Ajouter… » window: which information and what is being typed, null when closed. */
  const [draft, setDraft] = useState<{ info: MissingInfo; text: string } | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);
  /** The planter's mapped plots, shown together on one map. */
  const [mapPlots, setMapPlots] = useState<MapPlot[]>([]);
  const [touchingMap, setTouchingMap] = useState(false);
  const load = useCallback(async () => {
    if (!planteurId) return;
    setLoading(true);
    try {
      const p = await getPlanteurById(accountId, planteurId);
      setPlanteur(p);
      setParcelles(await listParcellesForPlanteur(accountId, planteurId));
      setTrainings(await listTrainingsForPlanteur(planteurId).catch(() => []));
      setPhotoUri(await getPlanterPhotoUri(planteurId).catch(() => null));
      setFeatures(await listMapFeatures({ planteurId }).catch(() => []));
      setConsentStep((await consentResumeStep(accountId, planteurId)).step);
      if (p) {
        const sitePlots = await listSiteMapPlots(p.siteId).catch(() => []);
        setMapPlots(
          sitePlots
            .filter((x) => x.planteurId === planteurId && x.feature)
            .map((x) => ({ id: x.id, label: x.name || x.code, mappingStatus: x.mappingStatus, feature: x.feature! }))
        );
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
    if (!isAdmin) {
      // A saved GPS point is final for the agent; only the administrator can record it again.
      Alert.alert(
        'Emplacement du ménage',
        'Position déjà enregistrée. Elle ne peut plus être reprise : seul l’administrateur peut la modifier.'
      );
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
        ? `\n\n${plural(deps.parcelles, 'parcelle liée conservée', 'parcelles liées conservées')}. Aucune suppression définitive.`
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


  /** Planters imported without a photo: the agent touches the empty photo and photographs them. */
  const takeProfilePhoto = async () => {
    if (!planteur || !canAct || savingPhoto) return;
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission refusée', 'Autorisez la caméra pour photographier le planteur.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({ quality: 0.5 });
    if (result.canceled || !result.assets?.[0]) return;
    setSavingPhoto(true);
    try {
      await savePlanterPhoto(accountId, planteur.id, result.assets[0].uri);
      setPhotoUri(await getPlanterPhotoUri(planteur.id).catch(() => null));
      haptics.notificationSuccess();
    } catch (e) {
      Alert.alert('Photo non enregistrée', e instanceof Error ? e.message : 'Réessayez.');
    } finally {
      setSavingPhoto(false);
    }
  };

  const askProfilePhoto = () =>
    Alert.alert('Photo du planteur', `Prendre une photo de ${planteur ? planterDisplayName(planteur) : 'ce planteur'} ?`, [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Prendre une photo', onPress: () => void takeProfilePhoto() },
    ]);

  const saveDraft = async () => {
    if (!planteur || !draft || savingDraft) return;
    const added = MISSING_INFO[draft.info].read(draft.text);
    if (!added) {
      setDraftError(MISSING_INFO[draft.info].error);
      return;
    }
    setSavingDraft(true);
    try {
      setPlanteur(await completePlanteur(accountId, planteur.id, added));
      setDraft(null);
      setDraftError(null);
      haptics.notificationSuccess();
    } catch (e) {
      setDraftError(e instanceof Error ? e.message : 'Information non enregistrée, réessayez.');
    } finally {
      setSavingDraft(false);
    }
  };

  /** Shown in place of a missing information, on the agent's own site only. */
  const addButton = (info: MissingInfo) => (
    <Pressable
      onPress={() => {
        setDraftError(null);
        setDraft({ info, text: '' });
      }}
      style={styles.addPhone}
      accessibilityRole="button"
    >
      <SemanticIcon name={MISSING_INFO[info].icon} size={18} color={colors.vert} />
      <Text style={[styles.addLink, styles.addRowLabel]}>{MISSING_INFO[info].add}</Text>
    </Pressable>
  );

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
      <ScrollView contentContainerStyle={styles.body} scrollEnabled={!touchingMap}>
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
            {!canAct ? <ReadOnlySiteBanner /> : null}
            <View style={styles.card}>
              <View style={styles.profileRow}>
                {photoUri ? (
                  <Image
                    source={{ uri: photoUri }}
                    style={styles.profilePhoto}
                    accessibilityLabel={`Photo de ${planteur.prenoms} ${planteur.nom}`}
                  />
                ) : canAct ? (
                  <Pressable
                    onPress={askProfilePhoto}
                    disabled={savingPhoto}
                    style={[styles.profilePhoto, styles.profilePlaceholder, styles.profilePhotoEmpty]}
                    accessibilityRole="button"
                    accessibilityLabel="Prendre la photo du planteur"
                  >
                    {savingPhoto ? (
                      <ActivityIndicator color={colors.vert} />
                    ) : (
                      <>
                        <SemanticIcon name="producer" size={36} color={colors.texteSecondaire} />
                        <View style={styles.cameraBadge}>
                          <SemanticIcon name="camera" size={16} color={colors.blanc} />
                        </View>
                      </>
                    )}
                  </Pressable>
                ) : (
                  <View style={[styles.profilePhoto, styles.profilePlaceholder]}>
                    <SemanticIcon name="producer" size={36} color={colors.texteSecondaire} />
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text style={styles.profileLabel}>Photo de profil</Text>
                  {photoUri ? (
                    <Text style={styles.meta}>Photo du planteur</Text>
                  ) : canAct ? (
                    <Pressable onPress={askProfilePhoto} disabled={savingPhoto} accessibilityRole="button" hitSlop={8}>
                      <Text style={styles.addLink}>Pas encore de photo · Touchez pour la prendre</Text>
                    </Pressable>
                  ) : (
                    <Text style={styles.meta}>Pas de photo sur ce téléphone</Text>
                  )}
                </View>
              </View>
              {planteur.telephone ? (
                <Text style={styles.meta}>
                  {t('producerHub.phone')} : {planteur.telephone}
                </Text>
              ) : canAct ? (
                addButton('phone')
              ) : (
                <Text style={styles.meta}>{t('producerHub.phone')} : —</Text>
              )}
              {planterSexLabel(planteur.sexe) ? <Text style={styles.meta}>Sexe : {planterSexLabel(planteur.sexe)}</Text> : null}
              {planteur.villageNom ? <Text style={styles.meta}>Village : {planteur.villageNom}</Text> : null}
              {planteur.anneeNaissance ? (
                <Text style={styles.meta}>Année de naissance : {planteur.anneeNaissance}</Text>
              ) : canAct ? (
                addButton('birthYear')
              ) : null}
              {planteur.idDocumentNumber ? (
                <Text style={styles.meta}>CNI : {planteur.idDocumentNumber}</Text>
              ) : canAct ? (
                addButton('cni')
              ) : null}
              <Text style={styles.meta}>
                {t('producerHub.status')} : {statusLabel('planteur', planteur.status)}
              </Text>
              <Text style={styles.meta}>
                {parcelles.length === 0
                  ? t('producerHub.parcelsNone')
                  : t('producerHub.parcelsSummary', {
                      count: parcelles.length,
                      ha: decimalFr(
                        parcelles.reduce((sum, p) => sum + (p.superficieDeclareeHa ?? 0), 0),
                        1
                      ),
                    })}
              </Text>
              {parcelles.length === 0 && canAct ? (
                <Pressable
                  onPress={() => {
                    haptics.selection();
                    void nav.openParcelle({ planteurId: planteur.id, siteId: planteur.siteId });
                  }}
                  style={styles.addPhone}
                  accessibilityRole="button"
                >
                  <SemanticIcon name="add" size={18} color={colors.vert} />
                  <Text style={[styles.addLink, styles.addRowLabel]}>Ajouter une parcelle</Text>
                </Pressable>
              ) : null}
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
                if (task.state === 'done' && !isAdmin) return;
                if (!canAct) return;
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
                  const ha = p.superficieDeclareeHa != null ? `${formatHectares(p.superficieDeclareeHa)} · ` : '';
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
                    // A ticked task is finished: the agent can no longer open it (the administrator still can).
                    const disabled =
                      planteur.status !== 'active' ||
                      busy ||
                      (task.kind === 'survey' && task.state === 'declined') ||
                      (task.state === 'done' && !isAdmin) ||
                      !canAct;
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

            {mapPlots.length > 0 ? (
              <View style={styles.card}>
                <Text style={styles.section}>Carte des parcelles</Text>
                <View style={styles.groupMap}>
                  <ParcelMap
                    height={240}
                    plots={mapPlots}
                    pois={features.map((f) => ({
                      id: f.id,
                      label: f.label || mapFeatureTypeInfo(f.featureType).label,
                      color: mapFeatureTypeInfo(f.featureType).color,
                      geometry: f.geometry,
                    }))}
                    onPlotPress={(id) =>
                      void nav.openParcelle({ planteurId: planteur.id, parcelleId: id, siteId: planteur.siteId })
                    }
                    onTouchingChange={setTouchingMap}
                    fitKey={mapPlots.map((m) => m.id).join(',')}
                  />
                  <Text style={styles.meta}>
                    {plural(mapPlots.length, 'parcelle cartographiée', 'parcelles cartographiées')} sur{' '}
                    {plural(parcelles.length, 'parcelle')}. Touchez une parcelle pour l’ouvrir.
                  </Text>
                </View>
              </View>
            ) : null}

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
                      {[tr.theme, tr.startsAt ? new Date(tr.startsAt).toLocaleDateString('fr-FR') : '']
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                    <SessionStatusChip status={tr.seanceStatus} style={styles.chip} />
                  </View>
                  <SemanticIcon name="next" size={18} color={colors.texteSecondaire} />
                </Pressable>
              ))}
            </View>

            {isAdmin && planteur.status === 'active' ? (
              <View style={styles.archiveBlock}>
                <SecondaryButton title="Archiver le planteur" onPress={onArchive} />
                <Text style={styles.hint}>
                  L’archivage retire la fiche de la liste active. Les parcelles ne sont pas
                  effacées.
                </Text>
              </View>
            ) : null}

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
      <Modal visible={draft != null} transparent animationType="fade" onRequestClose={() => setDraft(null)}>
        {draft ? (
          <View style={styles.phoneBackdrop}>
            <View style={styles.phoneSheet}>
              <Text style={styles.profileLabel}>{MISSING_INFO[draft.info].title}</Text>
              {planteur ? <Text style={styles.meta}>{planterDisplayName(planteur)}</Text> : null}
              <FormTextField
                label={MISSING_INFO[draft.info].label}
                value={draft.text}
                onChangeText={(text) => {
                  setDraft({ info: draft.info, text });
                  setDraftError(null);
                }}
                keyboardType={MISSING_INFO[draft.info].keyboard}
                autoCapitalize={draft.info === 'cni' ? 'characters' : 'none'}
                autoCorrect={false}
                maxLength={MISSING_INFO[draft.info].maxLength}
                autoFocus
                placeholder={MISSING_INFO[draft.info].placeholder}
                error={draftError ?? undefined}
                returnKeyType="done"
                onSubmitEditing={() => void saveDraft()}
              />
              {isAdmin ? null : (
                <Text style={styles.hint}>Vérifiez avant d’enregistrer : ensuite, seul l’administrateur peut corriger.</Text>
              )}
              <PrimaryButton title={MISSING_INFO[draft.info].save} onPress={() => void saveDraft()} loading={savingDraft} />
              <TertiaryButton title="Annuler" onPress={() => setDraft(null)} />
            </View>
          </View>
        ) : null}
      </Modal>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  profileRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.m, marginBottom: spacing.s },
  profilePhoto: { width: 96, height: 96, borderRadius: radius.full, backgroundColor: colors.surface2 },
  profilePlaceholder: { alignItems: 'center', justifyContent: 'center' },
  profilePhotoEmpty: { borderWidth: 2, borderStyle: 'dashed', borderColor: colors.vert },
  cameraBadge: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    backgroundColor: colors.vert,
    borderRadius: radius.full,
    padding: spacing.xxs + 2,
  },
  addLink: { ...typography.presets.bodyMedium, fontFamily: typography.fontFamily.bold, color: colors.vert },
  addPhone: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: 44 },
  // Takes the rest of the row: Android measured the label too narrow and hid its last word.
  addRowLabel: { flex: 1 },
  phoneBackdrop: { flex: 1, backgroundColor: colors.scrim, justifyContent: 'center', padding: spacing.l },
  phoneSheet: { backgroundColor: colors.blanc, borderRadius: radius.l, padding: spacing.l, gap: spacing.s },
  profileLabel: { ...typography.presets.titleSmall, fontFamily: typography.fontFamily.bold, color: colors.texte },
  groupMap: { gap: spacing.xs, marginBottom: spacing.s },
  chip: { marginTop: spacing.xs },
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
  progressTrack: { height: 8, borderRadius: radius.xs, backgroundColor: colors.bordure, overflow: 'hidden' },
  progressFill: { height: 8, borderRadius: radius.xs, backgroundColor: colors.succes },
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
