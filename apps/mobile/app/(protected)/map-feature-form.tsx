import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useCanActOnSite } from '../../src/data/siteAccess';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  AppHeader,
  AppScreen,
  FormTextField,
  IconNote,
  ReadOnlySiteBanner,
  PrimaryButton,
  SecondaryButton,
} from '../../src/components/common';
import { ParcelMap } from '../../src/components/mapping/ParcelMap';
import { colors, radius, spacing, typography } from '../../src/theme';
import { useAuthStore } from '../../src/stores/useAuthStore';
import { useSiteContext } from '../../src/stores/useSiteContext';
import { archiveMapFeature, getMapFeature, saveMapFeature } from '../../src/data';
import { Routes, promptUnsavedExit, useSmartBack } from '../../src/navigation';
import { haptics } from '../../src/utils/haptics';
import {
  INFRASTRUCTURE_TYPES,
  isInfrastructure,
  mapFeatureTypeInfo,
  type MapFeatureGeometry,
  type MapFeatureType,
} from '../../src/mapping/mapFeatures';
import { decodeGeoAnswer, encodeGeoAnswer, type GeoAnswer } from '../../src/survey/geoAnswer';
import { useGeoCaptureStore } from '../../src/survey/geoCaptureStore';
import { formatMeters as fmtM } from '../../src/utils/format';


function toGeoAnswer(g: MapFeatureGeometry, accuracyM: number | null, capturedAt: string | null): string {
  const at = capturedAt ?? new Date().toISOString();
  const answer: GeoAnswer =
    g.type === 'Point'
      ? { type: 'Point', coordinates: g.coordinates, accuracy_m: accuracyM, method: 'gps', captured_at: at }
      : { type: 'LineString', coordinates: g.coordinates, length_m: 0, accuracy_m: accuracyM, method: 'gps', captured_at: at };
  return encodeGeoAnswer(answer);
}

/**
 * An infrastructure of the site (water point, school, health centre, store), as a GPS Waypoints
 * "waypoint". Shared with the agents of the site. The household is taken from the planter page.
 */
export default function MapFeatureFormScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    featureId?: string;
    siteId?: string;
    planteurId?: string;
    parcelleId?: string;
    planteurName?: string;
  }>();
  const { user, profile, userRole } = useAuthStore();
  const accountId = user?.id || profile?.id || 'local-account';
  const currentSiteId = useSiteContext((s) => s.currentSiteId);
  const isEdit = Boolean(params.featureId);
  /** Once saved, an infrastructure is locked for agents; only the administrator can change or delete it. */
  const isAdmin = (userRole || profile?.role) === 'ADMIN';
  const siteIdForAccess = params.siteId || currentSiteId || null;
  const offSite = !useCanActOnSite(siteIdForAccess);
  const locked = (isEdit && !isAdmin) || offSite;

  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);
  const [featureType, setFeatureType] = useState<MapFeatureType>('point_eau');
  const [label, setLabel] = useState('');
  const [geometry, setGeometry] = useState<MapFeatureGeometry | null>(null);
  const [accuracyM, setAccuracyM] = useState<number | null>(null);
  const [capturedAt, setCapturedAt] = useState<string | null>(null);
  const [siteId, setSiteId] = useState<string | null>(params.siteId || currentSiteId || null);
  const [dirty, setDirty] = useState(false);
  const leavingRef = useRef(false);

  const requestId = useRef(`poi-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`).current;
  const result = useGeoCaptureStore((s) => s.results[requestId]);
  const openCapture = useGeoCaptureStore((s) => s.open);
  const consume = useGeoCaptureStore((s) => s.consume);

  const info = mapFeatureTypeInfo(featureType);

  useFocusEffect(
    useCallback(() => {
      if (!isEdit || !params.featureId) return;
      let alive = true;
      (async () => {
        try {
          const f = await getMapFeature(params.featureId!);
          if (!alive || !f) return;
          setFeatureType(f.featureType);
          setLabel(f.label);
          setGeometry(f.geometry);
          setAccuracyM(f.accuracyM);
          setCapturedAt(f.capturedAt);
          setSiteId(f.siteId);
        } finally {
          if (alive) setLoading(false);
        }
      })();
      return () => {
        alive = false;
      };
      // Only on first focus: coming back from the capture must not reload the stored value.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
  );

  // Result of the full-screen capture.
  useEffect(() => {
    if (result === undefined) return;
    const answer = decodeGeoAnswer(result);
    consume(requestId);
    if (!answer) return;
    if (answer.type === 'Point') setGeometry({ type: 'Point', coordinates: answer.coordinates });
    else if (answer.type === 'LineString') setGeometry({ type: 'LineString', coordinates: answer.coordinates });
    else return;
    setAccuracyM(answer.accuracy_m);
    setCapturedAt(answer.captured_at);
    setDirty(true);
  }, [result, consume, requestId]);

  useEffect(() => () => consume(requestId), [consume, requestId]);

  const { goBack } = useSmartBack({
    onDirtyExit: () =>
      promptUnsavedExit({
        isDirty: dirty && !leavingRef.current,
        onDiscard: () => {
          leavingRef.current = true;
          router.back();
        },
      }),
  });

  const chooseType = (t: MapFeatureType) => {
    if (locked) return;
    haptics.selection();
    if (mapFeatureTypeInfo(t).kind !== info.kind) {
      // A point cannot become a line: the capture must be redone.
      setGeometry(null);
      setAccuracyM(null);
    }
    setFeatureType(t);
    setDirty(true);
  };

  const startCapture = () => {
    if (locked) return;
    const sameKind = geometry && (geometry.type === 'Point') === (info.kind === 'point');
    openCapture(requestId, sameKind && geometry ? toGeoAnswer(geometry, accuracyM, capturedAt) : null);
    router.push({
      pathname: Routes.geoCapture,
      params: { requestId, kind: info.kind === 'point' ? 'geopoint' : 'geotrace', title: info.label },
    } as never);
  };

  const onSave = async () => {
    if (locked) return;
    setSaving(true);
    try {
      await saveMapFeature(
        accountId,
        {
          siteId,
          planteurId: params.planteurId || null,
          parcelleId: params.parcelleId || null,
          featureType,
          label,
          geometry,
          accuracyM,
          capturedAt,
        },
        params.featureId || undefined
      );
      haptics.notificationSuccess();
      leavingRef.current = true;
      router.back();
    } catch (e) {
      Alert.alert('Enregistrement impossible', e instanceof Error ? e.message : 'Erreur inconnue.');
    } finally {
      setSaving(false);
    }
  };

  const onArchive = () => {
    if (!isAdmin) return;
    Alert.alert('Supprimer cette infrastructure', 'Elle ne sera plus affichée sur la carte des agents du site.', [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Supprimer',
        style: 'destructive',
        onPress: async () => {
          await archiveMapFeature(accountId, params.featureId!);
          haptics.notificationSuccess();
          leavingRef.current = true;
          router.back();
        },
      },
    ]);
  };

  const trace = useMemo(() => {
    if (!geometry) return null;
    return geometry.type === 'Point'
      ? { positions: [geometry.coordinates], kind: 'point' as const, pointAccuracyM: accuracyM }
      : { positions: geometry.coordinates, kind: 'line' as const };
  }, [geometry, accuracyM]);

  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader
        title={isEdit ? info.label : 'Nouvelle infrastructure'}
        subtitle={params.planteurName || undefined}
        onBack={goBack}
      />
      {loading ? (
        <ActivityIndicator color={colors.vert} style={{ marginTop: spacing.l }} />
      ) : (
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Type d’infrastructure</Text>
            <View style={styles.chips}>
              {(isInfrastructure(featureType) ? INFRASTRUCTURE_TYPES : [info, ...INFRASTRUCTURE_TYPES]).map((t) => (
                <Pressable
                  key={t.id}
                  disabled={locked}
                  onPress={() => chooseType(t.id)}
                  style={[styles.chip, featureType === t.id && { borderColor: t.color, backgroundColor: `${t.color}22` }]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: featureType === t.id, disabled: locked }}
                >
                  <View style={[styles.dot, { backgroundColor: t.color }]} />
                  <Text style={[styles.chipText, featureType === t.id && styles.chipTextOn]}>{t.label}</Text>
                </Pressable>
              ))}
            </View>
            <FormTextField
              label="Nom ou description (facultatif)"
              value={label}
              onChangeText={(v) => {
                setLabel(v);
                setDirty(true);
              }}
              placeholder={info.kind === 'line' ? 'Ex. piste vers le village' : 'Ex. puits du quartier, EPP Kouassikro'}
              maxLength={120}
              editable={!locked}
            />
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>{info.kind === 'line' ? 'Tracé' : 'Position'}</Text>
            {trace ? (
              <>
                <ParcelMap height={220} trace={trace} fitKey={JSON.stringify(geometry).length} />
                <Text style={styles.hint}>
                  {geometry?.type === 'Point'
                    ? `${geometry.coordinates[1].toFixed(6)}, ${geometry.coordinates[0].toFixed(6)} · précision ${fmtM(accuracyM)}`
                    : `${geometry?.coordinates.length ?? 0} points`}
                </Text>
              </>
            ) : (
              <Text style={styles.hint}>
                {info.kind === 'line'
                  ? 'Marchez le long de la piste en ajoutant des points, ou dessinez-la sur la carte.'
                  : 'Placez-vous à l’infrastructure et prenez votre position, ou placez-la sur la carte.'}
              </Text>
            )}
            {locked ? null : (
              <SecondaryButton
                title={
                  geometry ? 'Refaire le relevé' : info.kind === 'line' ? 'Tracer la piste' : 'Relever la position'
                }
                onPress={startCapture}
              />
            )}
          </View>

          {offSite ? (
            <ReadOnlySiteBanner />
          ) : locked ? (
            <IconNote
              icon="check"
              tone="success"
              text="Infrastructure enregistrée. Seul l’administrateur peut la modifier ou la supprimer."
            />
          ) : (
            <>
              <PrimaryButton title="Enregistrer" onPress={() => void onSave()} loading={saving} disabled={!geometry} />
              {isEdit && isAdmin ? (
                <SecondaryButton title="Supprimer cette infrastructure" onPress={onArchive} />
              ) : null}
            </>
          )}
        </ScrollView>
      )}
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.m, paddingBottom: spacing.xxl, gap: spacing.m },
  card: {
    backgroundColor: colors.blanc,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.bordure,
    padding: spacing.m,
    gap: spacing.s,
  },
  cardTitle: { ...typography.presets.titleSmall, fontFamily: typography.fontFamily.bold, color: colors.texte },
  hint: { ...typography.presets.labelSmall, color: colors.texteSecondaire, lineHeight: 18 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.s },
  chip: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.s,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.bordure,
  },
  dot: { width: 12, height: 12, borderRadius: 6 },
  chipText: { ...typography.presets.labelMedium, color: colors.texte },
  chipTextOn: { fontFamily: typography.fontFamily.bold },
});
