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
} from '../../src/components/common';
import { DemoModeBanner } from '../../src/components/agent';
import { ParcelTracePreview } from '../../src/components/mapping/ParcelTracePreview';
import { ParcelMap } from '../../src/components/mapping/ParcelMap';
import { colors, radius, spacing, typography } from '../../src/theme';
import { useAuthStore } from '../../src/stores/useAuthStore';
import { useDemoModeStore } from '../../src/stores/useDemoModeStore';
import {
  absolutePathFor,
  archiveParcelle,
  canValidateMapping,
  listAttachmentsForEntity,
  createParcelle,
  getLatestGeometry,
  getParcelleById,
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
  const canValidate =
    canValidateMapping(userRole) &&
    mapping?.mappingStatus === 'pending_validation' &&
    geometry?.reviewStatus === 'pending_validation';

  const onArchive = () => {
    if (!params.parcelleId) return;
    Alert.alert('Archiver la parcelle', 'Retirer cette parcelle de la liste active ?', [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Archiver',
        style: 'destructive',
        onPress: async () => {
          try {
            await archiveParcelle(accountId, params.parcelleId!);
            haptics.notificationSuccess();
            leaveClean();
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
        title={isEdit ? 'Modifier la parcelle' : 'Nouvelle parcelle'}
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
            <FormTextField label="Nom" value={name} onChangeText={setName} required />
            <FormTextField
              label="Superficie déclarée (ha)"
              value={superficie}
              onChangeText={setSuperficie}
              keyboardType="decimal-pad"
            />
            <FormTextField
              label="Année de plantation"
              value={annee}
              onChangeText={setAnnee}
              keyboardType="number-pad"
            />
            <PrimaryButton
              title={isEdit ? 'Enregistrer' : 'Créer la parcelle'}
              onPress={onSave}
              loading={saving}
              style={{ marginTop: spacing.m }}
            />
            {isEdit && mapping ? (
              <View style={styles.mappingCard}>
                <Text style={styles.mappingTitle}>Cartographie GPS</Text>
                <StatusChip
                  status={mappingStatusChip(mapping.mappingStatus)}
                  label={mappingStatusLabel(mapping.mappingStatus)}
                  style={{ alignSelf: 'flex-start' }}
                />
                <Text style={styles.hint}>
                  Surface déclarée {formatHa(mapping.superficieDeclareeHa)} · mesurée{' '}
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
                      <Text key={f} style={styles.flag}>
                        {`⚠ ${CAPTURE_FLAG_LABEL[f]}`}
                      </Text>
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
                <SecondaryButton
                  title={geometry ? 'Refaire le relevé GPS' : 'Relever la parcelle (GPS)'}
                  onPress={openCapture}
                />
                {canValidate ? (
                  <PrimaryButton
                    title="Valider la cartographie"
                    onPress={onValidate}
                    loading={validating}
                  />
                ) : null}
              </View>
            ) : null}
            {isEdit ? (
              <View style={styles.archiveBlock}>
                <SecondaryButton title="Archiver la parcelle" onPress={onArchive} />
                <Text style={styles.hint}>Archivage soft — pas de suppression définitive.</Text>
              </View>
            ) : null}
          </>
        )}
      </KeyboardAwareScrollView>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.m, paddingBottom: spacing.xxl },
  archiveBlock: { marginTop: spacing.l, gap: spacing.s },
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
  photos: { gap: spacing.s },
  photo: { width: 96, height: 96, borderRadius: radius.m, backgroundColor: colors.bordure },
  hint: {
    ...typography.presets.labelSmall,
    color: colors.texteSecondaire,
  },
});
