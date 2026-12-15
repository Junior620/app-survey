import React, { useCallback, useRef, useState } from 'react';
import { View, Text, StyleSheet, Alert, ActivityIndicator, Image, ScrollView } from 'react-native';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import {
  AppScreen,
  AppHeader,
  FormTextField,
  PrimaryButton,
  SecondaryButton,
  KeyboardAwareScrollView,
  StatusChip,
  IconNote,
} from '../../src/components/common';
import { DemoModeBanner } from '../../src/components/agent';
import { ParcelTracePreview } from '../../src/components/mapping/ParcelTracePreview';
import { ParcelMap } from '../../src/components/mapping/ParcelMap';
import { colors, radius, spacing, typography } from '../../src/theme';
import { useAuthStore } from '../../src/stores/useAuthStore';
import { useDemoModeStore } from '../../src/stores/useDemoModeStore';
import {
  absolutePathFor,
  canValidateMapping,
  listAttachmentsForEntity,
  createParcelle,
  getLatestGeometry,
  getParcelleById,
  setParcellePosition,
  suggestParcelle,
  updateParcelle,
  validateParcelMapping,
  type AttachmentRow,
  type GeometryVersion,
  type ParcelleListItem,
} from '../../src/data';
import { haptics } from '../../src/utils/haptics';
import { Routes, promptUnsavedExit, useSmartBack } from '../../src/navigation';
import {
  CAPTURE_FLAG_LABEL,
  MEASUREMENT_METHOD_LABEL,
  formatHa,
  mappingStatusChip,
  mappingStatusLabel,
} from '../../src/mapping/labels';
import { openRing, type LngLat } from '../../src/mapping/geometry';
import { takeCurrentPosition } from '../../src/mapping/takeCurrentPosition';
import { WeakPositionSheet } from '../../src/components/mapping/WeakPositionSheet';
import { useMappingSettings } from '../../src/mapping/useMappingSettings';
import { formatPlantationPosition, type PlantationPosition } from '../../src/mapping/plantationPosition';


export default function ParcelleFormScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    parcelleId?: string;
    planteurId?: string;
    siteId?: string;
    mode?: string;
  }>();
  const isEdit = params.mode === 'edit' || !!params.parcelleId;

  const { user, profile, userRole } = useAuthStore();
  /** A saved plot's details are locked for agents; only the administrator can still change them. */
  const isAdmin = (userRole || profile?.role) === 'ADMIN';
  const locked = isEdit && !isAdmin;
  const demoEnabled = useDemoModeStore((s) => s.enabled);
  const accountId = user?.id || profile?.id || 'local-account';

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [superficie, setSuperficie] = useState('');
  const [annee, setAnnee] = useState('');
  const [planteurId, setPlanteurId] = useState(params.planteurId || '');
  const [siteId, setSiteId] = useState(params.siteId || '');
  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);
  const [touchingMap, setTouchingMap] = useState(false);
  const [mapping, setMapping] = useState<ParcelleListItem | null>(null);
  const [photos, setPhotos] = useState<AttachmentRow[]>([]);
  const [geometry, setGeometry] = useState<GeometryVersion | null>(null);
  const [validating, setValidating] = useState(false);
  const [locating, setLocating] = useState(false);
  const mappingSettings = useMappingSettings();
  const baselineRef = useRef<string | null>(null);
  const skipDirtyRef = useRef(false);
  const saveAndQuitRef = useRef<(() => Promise<void>) | null>(null);
  const suggestedRef = useRef(false);

  const formSnapshot = () => JSON.stringify({ code, name, superficie, annee });
  const leaveClean = () => {
    skipDirtyRef.current = true;
    router.back();
  };

  const { goBack } = useSmartBack({
    onDirtyExit: () =>
      promptUnsavedExit({
        isDirty:
          !skipDirtyRef.current &&
          baselineRef.current != null &&
          baselineRef.current !== formSnapshot(),
        onDiscard: leaveClean,
        onSaveQuit: () => {
          void saveAndQuitRef.current?.();
        },
      }),
  });

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      if (!isEdit || !params.parcelleId) {
        setLoading(false);
        // New plot: named P2, P3… after the planter's plots, with a code made for it.
        if (params.planteurId && !suggestedRef.current) {
          suggestedRef.current = true;
          void suggestParcelle(params.planteurId)
            .then((next) => {
              if (!alive) return;
              setCode(next.code);
              setName(next.name);
              baselineRef.current = JSON.stringify({ code: next.code, name: next.name, superficie: '', annee: '' });
            })
            .catch(() => undefined);
        }
        return () => {
          alive = false;
        };
      }
      (async () => {
        setLoading(true);
        try {
          const p = await getParcelleById(accountId, params.parcelleId!);
          if (!alive || !p) return;
          setCode(p.code);
          setName(p.name);
          setSuperficie(p.superficieDeclareeHa != null ? String(p.superficieDeclareeHa) : '');
          setAnnee(p.anneePlantation != null ? String(p.anneePlantation) : '');
          setPlanteurId(p.planteurId);
          setSiteId(p.siteId);
          setMapping(p);
          setGeometry(await getLatestGeometry(p.id));
          const ph = await listAttachmentsForEntity(accountId, 'parcelle', p.id, null).catch(() => []);
          if (alive) setPhotos(ph.filter((a) => a.mime_type?.startsWith('image/')));
          baselineRef.current = JSON.stringify({
            code: p.code,
            name: p.name,
            superficie: p.superficieDeclareeHa != null ? String(p.superficieDeclareeHa) : '',
            annee: p.anneePlantation != null ? String(p.anneePlantation) : '',
          });
        } finally {
          if (alive) setLoading(false);
        }
      })();
      return () => {
        alive = false;
      };
    }, [accountId, isEdit, params.parcelleId, params.planteurId])
  );

  // Create mode: baseline once on first paint
  if (!isEdit && baselineRef.current === null) {
    baselineRef.current = JSON.stringify({
      code: '',
      name: '',
      superficie: '',
      annee: '',
    });
  }

  const parseHa = () => {
    const ha = superficie.replace(',', '.').trim();
    if (!ha) return null;
    const n = Number(ha);
    return Number.isFinite(n) ? n : null;
  };

  const parseAnnee = () => {
    const a = annee.trim();
    if (!a) return null;
    const n = Number(a);
    return Number.isFinite(n) ? n : null;
  };

  const onSave = async () => {
    if (!code.trim() || !name.trim()) {
      Alert.alert('Champs requis', 'Le nom de la parcelle est obligatoire.');
      return;
    }
    if (!isEdit && (!planteurId || !siteId)) {
      Alert.alert('Contexte manquant', 'Planteur / site requis.');
      return;
    }
    setSaving(true);
    try {
      if (isEdit && params.parcelleId) {
        await updateParcelle(accountId, params.parcelleId, {
          code,
          name,
          superficieDeclareeHa: parseHa(),
          anneePlantation: parseAnnee(),
        });
        haptics.notificationSuccess();
        skipDirtyRef.current = true;
        Alert.alert(
          'Enregistré',
          'Sauvegardé en local. Envoi automatique dès que le réseau est disponible.',
          [
          { text: 'OK', onPress: leaveClean },
        ]);
      } else {
        await createParcelle(accountId, {
          planteurId,
          siteId,
          code,
          name,
          superficieDeclareeHa: parseHa(),
          anneePlantation: parseAnnee(),
        });
        haptics.notificationSuccess();
        skipDirtyRef.current = true;
        Alert.alert('Parcelle créée', 'Enregistrée localement (pending).', [
          { text: 'OK', onPress: leaveClean },
        ]);
      }
    } catch (e: unknown) {
      Alert.alert('Erreur', e instanceof Error ? e.message : 'Échec');
    } finally {
      setSaving(false);
    }
  };

  saveAndQuitRef.current = onSave;

  const isDirty = () => baselineRef.current != null && baselineRef.current !== formSnapshot();

  const openCapture = () => {
    if (!params.parcelleId) return;
    // A saved survey of the plot is final for the agent.
    if (geometry && !isAdmin) return;
    if (isDirty()) {
      Alert.alert('Modifications non enregistrées', 'Enregistrez la parcelle avant le relevé GPS.');
      return;
    }
    haptics.selection();
    router.push({
      pathname: Routes.parcelleMapping,
      params: { parcelleId: params.parcelleId },
    } as never);
  };

  const onValidate = () => {
    if (!params.parcelleId || !geometry) return;
    const what =
      geometry.mode === 'point'
        ? `Point GPS (précision ${geometry.accuracyM ?? '—'} m)`
        : `Contour de ${formatHa(geometry.areaHa, 3)} (${geometry.pointCount ?? '—'} sommets)`;
    Alert.alert(
      'Valider la cartographie',
      `${what}.\nConfirmez-vous que ce relevé correspond à la parcelle ?`,
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Valider',
          onPress: async () => {
            setValidating(true);
            try {
              await validateParcelMapping(accountId, userRole, params.parcelleId!, geometry.id);
              haptics.notificationSuccess();
              setMapping(await getParcelleById(accountId, params.parcelleId!));
              setGeometry(await getLatestGeometry(params.parcelleId!));
            } catch (e: unknown) {
              Alert.alert('Erreur', e instanceof Error ? e.message : 'Échec');
            } finally {
              setValidating(false);
            }
          },
        },
      ]
    );
  };

  const geometryPositions: LngLat[] = !geometry?.feature
    ? []
    : geometry.feature.geometry.type === 'Point'
      ? [geometry.feature.geometry.coordinates]
      : openRing(geometry.feature.geometry.coordinates[0] ?? []);
  const geometryFlags = (geometry?.flags ?? []).filter((f) => CAPTURE_FLAG_LABEL[f]);
  const savePosition = async (pos: PlantationPosition) => {
    if (!params.parcelleId) return;
    await setParcellePosition(accountId, params.parcelleId, pos);
    haptics.notificationSuccess();
    setMapping(await getParcelleById(accountId, params.parcelleId));
  };

  /** Medium-accuracy reading waiting for the agent's choice (retry or keep). */
  const [weakFix, setWeakFix] = useState<PlantationPosition | null>(null);
  const [savingWeak, setSavingWeak] = useState(false);
  const keepWeakFix = async () => {
    if (!weakFix) return;
    setSavingWeak(true);
    try {
      await savePosition(weakFix);
      setWeakFix(null);
    } catch (e: unknown) {
      showSaveError(e);
    } finally {
      setSavingWeak(false);
    }
  };

  /** « Prendre ma position ici »: the agent stands in the plantation, one tap records where it is. */
  const takePosition = async () => {
    if (mapping?.position && !isAdmin) return;
    if (!params.parcelleId || locating) return;
    setLocating(true);
    try {
      const res = await takeCurrentPosition(mappingSettings);
      if (!res.ok) {
        Alert.alert(res.title, res.message);
        return;
      }
      if (res.weak) {
        setWeakFix(res.position);
        return;
      }
      await savePosition(res.position);
    } catch (e: unknown) {
      showSaveError(e);
    } finally {
      setLocating(false);
    }
  };

  const showSaveError = (e: unknown) =>
    Alert.alert('Erreur', e instanceof Error ? e.message : 'Échec de l’enregistrement de la position.');

  const canValidate =
    canValidateMapping(userRole) &&
    mapping?.mappingStatus === 'pending_validation' &&
    geometry?.reviewStatus === 'pending_validation';


  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader
        title={locked ? 'Parcelle' : isEdit ? 'Modifier la parcelle' : 'Nouvelle parcelle'}
        subtitle={isEdit ? 'Déclaration et cartographie' : 'Déclaration locale'}
        onBack={goBack}
      />
      <KeyboardAwareScrollView
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
        scrollEnabled={!touchingMap}
      >
        {demoEnabled ? <DemoModeBanner /> : null}
        {loading ? (
          <ActivityIndicator color={colors.vert} />
        ) : (
          <>
            <FormTextField label="Nom" value={name} onChangeText={setName} required editable={!locked} />
            <FormTextField
              label="Superficie estimée (ha)"
              value={superficie}
              onChangeText={setSuperficie}
              keyboardType="decimal-pad"
              editable={!locked}
            />
            <FormTextField
              label="Année de plantation"
              value={annee}
              onChangeText={setAnnee}
              keyboardType="number-pad"
              editable={!locked}
            />
            {locked ? (
              <Text style={styles.lockedNote}>
                Informations enregistrées : elles ne peuvent plus être modifiées.
              </Text>
            ) : (
              <PrimaryButton
                title={isEdit ? 'Enregistrer' : 'Créer la parcelle'}
                onPress={onSave}
                loading={saving}
                style={{ marginTop: spacing.m }}
              />
            )}
            {isEdit && mapping ? (
              <View style={styles.mappingCard}>
                <Text style={styles.mappingTitle}>Cartographie GPS</Text>
                <StatusChip
                  status={mappingStatusChip(mapping.mappingStatus)}
                  label={mappingStatusLabel(mapping.mappingStatus)}
                  style={{ alignSelf: 'flex-start' }}
                />
                <Text style={styles.hint}>
                  Surface estimée {formatHa(mapping.superficieDeclareeHa)} · mesurée{' '}
                  {formatHa(mapping.superficieMesureeHa, 3)}
                  {mapping.methodeMesure
                    ? ` · ${MEASUREMENT_METHOD_LABEL[mapping.methodeMesure] ?? mapping.methodeMesure}`
                    : ''}
                </Text>
                {geometry ? (
                  <>
                    <ParcelMap
                      height={240}
                      trace={{
                        positions: geometryPositions,
                        kind: geometry.mode === 'point' ? 'point' : 'contour',
                        closed: true,
                        pointAccuracyM: geometry.mode === 'point' ? geometry.accuracyM : null,
                      }}
                      fitKey={geometry.id}
                      onTouchingChange={setTouchingMap}
                      fallback={
                        <ParcelTracePreview
                          positions={geometryPositions}
                          kind={geometry.mode === 'point' ? 'point' : 'contour'}
                          closed
                          pointAccuracyM={geometry.mode === 'point' ? geometry.accuracyM : null}
                          height={200}
                        />
                      }
                    />
                    <Text style={styles.hint}>
                      Relevé du {new Date(geometry.createdAt).toLocaleString('fr-FR')}
                      {geometry.accuracyM != null ? ` · précision ${geometry.accuracyM} m` : ''}
                      {geometry.validatedAt
                        ? ` · validé le ${new Date(geometry.validatedAt).toLocaleDateString('fr-FR')}`
                        : ''}
                    </Text>
                    {geometryFlags.map((f) => (
                      <IconNote key={f} icon="warning" tone="warning" text={CAPTURE_FLAG_LABEL[f]} />
                    ))}
                  </>
                ) : null}
                {photos.length > 0 ? (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.photos}>
                    {photos.map((ph) => (
                      <Image
                        key={ph.id}
                        source={{ uri: absolutePathFor(ph.relative_path) }}
                        style={styles.photo}
                        accessibilityLabel={ph.caption ?? 'Photo de la parcelle'}
                      />
                    ))}
                  </ScrollView>
                ) : null}
                <View style={styles.positionBlock}>
                  <Text style={styles.positionTitle}>Position de la plantation</Text>
                  {mapping.position ? (
                    <>
                      <Text style={styles.positionValue} selectable>
                        {formatPlantationPosition(mapping.position)}
                      </Text>
                      <Text style={styles.hint}>
                        {mapping.position.accuracyM != null ? `Précision ${mapping.position.accuracyM} m` : 'Précision inconnue'}
                        {mapping.position.capturedAt
                          ? ` · prise le ${new Date(mapping.position.capturedAt).toLocaleString('fr-FR')}`
                          : ''}
                      </Text>
                    </>
                  ) : (
                    <Text style={styles.hint}>
                      Pas encore prise. Placez-vous dans la plantation et touchez le bouton.
                    </Text>
                  )}
                  {mapping.position && !isAdmin ? (
                    <IconNote
                      icon="check"
                      tone="success"
                      text="Point GPS enregistré. Il ne peut plus être repris : seul l’administrateur peut le modifier."
                    />
                  ) : (
                    <PrimaryButton
                      title={
                        locating
                          ? 'Recherche du GPS…'
                          : mapping.position
                            ? 'Récupérer à nouveau le point GPS'
                            : 'Récupérer point GPS'
                      }
                      onPress={() => void takePosition()}
                      loading={locating}
                    />
                  )}
                </View>
                {!geometry ? (
                  <SecondaryButton title="Lancer le Mapping" onPress={openCapture} />
                ) : null}
                {canValidate ? (
                  <PrimaryButton
                    title="Valider la cartographie"
                    onPress={onValidate}
                    loading={validating}
                  />
                ) : null}
              </View>
            ) : null}
          </>
        )}
      </KeyboardAwareScrollView>
      <WeakPositionSheet
        visible={weakFix != null}
        place="Position de la plantation"
        accuracyM={weakFix?.accuracyM ?? null}
        settings={mappingSettings}
        saving={savingWeak}
        onClose={() => setWeakFix(null)}
        onSave={() => void keepWeakFix()}
        onRetry={() => {
          setWeakFix(null);
          void takePosition();
        }}
      />
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  lockedNote: { ...typography.presets.bodySmall, color: colors.texteSecondaire, marginTop: spacing.s },
  container: { padding: spacing.m, paddingBottom: spacing.xxl },
  mappingCard: {
    marginTop: spacing.l,
    gap: spacing.s,
    padding: spacing.m,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.bordure,
    backgroundColor: colors.blanc,
  },
  mappingTitle: {
    ...typography.presets.titleSmall,
    fontFamily: typography.fontFamily.bold,
    color: colors.texte,
  },
  flag: { ...typography.presets.labelSmall, color: colors.attentionFonce },
  positionBlock: {
    gap: spacing.xs,
    padding: spacing.s,
    borderRadius: radius.s,
    backgroundColor: colors.vertClair,
  },
  positionTitle: { ...typography.presets.labelLarge, fontFamily: typography.fontFamily.bold, color: colors.texte },
  positionValue: { ...typography.presets.titleSmall, fontFamily: typography.fontFamily.bold, color: colors.vert },
  photos: { gap: spacing.s },
  photo: { width: 96, height: 96, borderRadius: radius.m, backgroundColor: colors.bordure },
  hint: {
    ...typography.presets.labelSmall,
    color: colors.texteSecondaire,
  },
});
