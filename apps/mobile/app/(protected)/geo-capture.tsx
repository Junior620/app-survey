import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { AppHeader, AppScreen, PrimaryButton, SecondaryButton, SemanticIcon } from '../../src/components/common';
import { ParcelMap } from '../../src/components/mapping/ParcelMap';
import { colors, radius, spacing, typography } from '../../src/theme';
import { promptUnsavedExit, useSmartBack } from '../../src/navigation';
import { haptics } from '../../src/utils/haptics';
import {
  ellipsoidalAreaHa,
  pathLengthM,
  shouldAddVertex,
  type GpsFix,
  type LngLat,
} from '../../src/mapping/geometry';
import { useGpsStream } from '../../src/mapping/useGpsStream';
import { useMappingSettings } from '../../src/mapping/useMappingSettings';
import { formatHa } from '../../src/mapping/labels';
import {
  MIN_GEO_VERTICES,
  buildGeoAnswer,
  decodeGeoAnswer,
  encodeGeoAnswer,
  geoAnswerVertices,
  geoCaptureError,
  isGeoQuestionType,
  type GeoQuestionKind,
  type GeoVertex,
} from '../../src/survey/geoAnswer';
import { useGeoCaptureStore } from '../../src/survey/geoCaptureStore';

const KEEP_AWAKE_TAG = 'geo-question';

const fmtM = (v: number | null | undefined) =>
  v == null ? '—' : `${v.toFixed(v < 10 ? 1 : 0).replace('.', ',')} m`;

const HEADINGS: Record<GeoQuestionKind, string> = {
  geopoint: 'Point GPS',
  geotrace: 'Ligne GPS',
  geoshape: 'Surface GPS',
};

/** Full-screen capture for a GPS question, like the KoboCollect geopoint / geotrace / geoshape widgets. */
export default function GeoCaptureScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ requestId: string; kind: string; title?: string }>();
  const kind: GeoQuestionKind = isGeoQuestionType(params.kind ?? '') ? (params.kind as GeoQuestionKind) : 'geopoint';
  const requestId = params.requestId ?? '';
  const initial = useGeoCaptureStore((s) => s.initial[requestId] ?? null);
  const finish = useGeoCaptureStore((s) => s.finish);
  const settings = useMappingSettings();
  const MAX_ACCURACY_M = settings.accuracyAcceptableM;
  const spacingRef = useRef(settings.autoDistanceM);
  spacingRef.current = settings.autoDistanceM;

  const [vertices, setVertices] = useState<GeoVertex[]>(() => geoAnswerVertices(decodeGeoAnswer(initial)));
  const [selected, setSelected] = useState<number | null>(null);
  const [center, setCenter] = useState<LngLat | null>(null);
  const [auto, setAuto] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [touchingMap, setTouchingMap] = useState(false);
  const leavingRef = useRef(false);
  const autoRef = useRef(auto);
  autoRef.current = auto;

  const onFix = useCallback(
    (fix: GpsFix) => {
      if (!autoRef.current || kind === 'geopoint') return;
      setVertices((prev) => {
        const last = prev[prev.length - 1]?.position ?? null;
        if (!shouldAddVertex(last, fix, spacingRef.current)) return prev;
        setDirty(true);
        return [...prev, { position: [fix.longitude, fix.latitude], accuracy: fix.accuracy, fromGps: !fix.mocked }];
      });
    },
    [kind]
  );
  const gps = useGpsStream(onFix);

  useFocusEffect(
    useCallback(() => {
      void gps.start();
      return () => gps.stop();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
  );

  useEffect(() => {
    if (!auto) return;
    void activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => undefined);
    return () => {
      void deactivateKeepAwake(KEEP_AWAKE_TAG);
    };
  }, [auto]);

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

  const fix = gps.lastFix;
  const accuracy = fix?.accuracy ?? null;
  const accuracyOk = accuracy != null && accuracy <= MAX_ACCURACY_M;
  const positions = useMemo(() => vertices.map((v) => v.position), [vertices]);
  const lengthM = positions.length >= 2 ? pathLengthM(positions, kind === 'geoshape') : null;
  const areaHa = kind === 'geoshape' && positions.length >= 3 ? ellipsoidalAreaHa(positions) : null;
  const error = geoCaptureError(kind, vertices);

  const change = (next: GeoVertex[]) => {
    setVertices(next);
    setDirty(true);
  };

  const addVertex = (v: GeoVertex) => {
    haptics.selection();
    change(kind === 'geopoint' ? [v] : [...vertices, v]);
  };

  const addGpsVertex = () => {
    if (!fix) {
      Alert.alert('Pas de position', 'Attendez la première position GPS.');
      return;
    }
    if (fix.mocked && !settings.allowExternalGnss) {
      Alert.alert('Position simulée', 'Désactivez l’application de fausse localisation.');
      return;
    }
    const v: GeoVertex = { position: [fix.longitude, fix.latitude], accuracy: fix.accuracy, fromGps: true };
    if (accuracy == null || accuracy > settings.accuracyWeakM) {
      Alert.alert(
        'Précision trop faible',
        `Précision actuelle ${fmtM(accuracy)} : il faut ${settings.accuracyWeakM} m ou mieux. Attendez quelques secondes, ou placez le point sur la carte.`
      );
      return;
    }
    if (!accuracyOk) {
      Alert.alert(
        'Précision faible',
        `Précision actuelle ${fmtM(accuracy)} (recommandé : ${MAX_ACCURACY_M} m ou mieux). Enregistrer quand même ?`,
        [
          { text: 'Attendre', style: 'cancel' },
          { text: 'Enregistrer', onPress: () => addVertex(v) },
        ]
      );
      return;
    }
    addVertex(v);
  };

  const addAt = (position: LngLat | null) => {
    if (!position) return;
    addVertex({ position, accuracy: null, fromGps: false });
  };

  const onMapPress = (position: LngLat) => {
    if (selected != null) {
      setSelected(null);
      return;
    }
    addAt(position);
  };

  const moveSelected = () => {
    if (selected == null || !center) return;
    haptics.selection();
    change(vertices.map((v, i) => (i === selected ? { position: center, accuracy: null, fromGps: false } : v)));
  };

  const deleteSelected = () => {
    if (selected == null) return;
    haptics.selection();
    change(vertices.filter((_, i) => i !== selected));
    setSelected(null);
  };

  const onSave = () => {
    try {
      const answer = buildGeoAnswer(kind, vertices, new Date().toISOString());
      finish(requestId, encodeGeoAnswer(answer));
      haptics.notificationSuccess();
      leavingRef.current = true;
      setAuto(false);
      router.back();
    } catch (e) {
      Alert.alert('Relevé incomplet', e instanceof Error ? e.message : 'Relevé impossible.');
    }
  };

  const gpsText =
    gps.state === 'denied'
      ? 'Accès à la position refusé : autorisez la localisation dans les réglages.'
      : gps.state === 'services_off'
        ? 'La localisation du téléphone est désactivée.'
        : accuracy == null
          ? 'Recherche du signal GPS…'
          : `Précision actuelle : ${fmtM(accuracy)}${accuracyOk ? '' : ` (recommandé : ${MAX_ACCURACY_M} m ou mieux)`}`;

  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader title={HEADINGS[kind]} subtitle={params.title || undefined} onBack={goBack} />
      <ScrollView contentContainerStyle={styles.container} scrollEnabled={!touchingMap}>
        <View style={styles.status}>
          <SemanticIcon
            name={accuracyOk ? 'success' : 'warning'}
            size={18}
            color={accuracyOk ? colors.succes : colors.attention}
          />
          <Text style={styles.body}>{gpsText}</Text>
        </View>

        <ParcelMap
          height={400}
          trace={{
            positions,
            kind: kind === 'geopoint' ? 'point' : kind === 'geotrace' ? 'line' : 'contour',
            closed: kind === 'geoshape',
            pointAccuracyM: kind === 'geopoint' ? vertices[0]?.accuracy ?? null : null,
          }}
          current={fix ? { position: [fix.longitude, fix.latitude], accuracy } : null}
          crosshair
          onCenterChange={setCenter}
          onMapPress={onMapPress}
          selectedVertex={selected}
          onVertexPress={kind === 'geopoint' ? undefined : setSelected}
          onTouchingChange={setTouchingMap}
        />

        {selected != null && vertices[selected] ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Point {selected + 1}</Text>
            <Text style={styles.hint}>Déplacez la carte pour mettre la croix au bon endroit.</Text>
            <View style={styles.row}>
              <SecondaryButton title="Déplacer ici" onPress={moveSelected} disabled={!center} style={styles.flex} />
              <SecondaryButton title="Supprimer" onPress={deleteSelected} style={styles.flex} />
            </View>
          </View>
        ) : null}

        <View style={styles.card}>
          {kind === 'geopoint' ? (
            <>
              <Text style={styles.hint}>
                Restez immobile, à découvert si possible, puis enregistrez votre position. Vous pouvez aussi
                placer le point à la croix ou en touchant la carte.
              </Text>
              <PrimaryButton title="Prendre ma position" onPress={addGpsVertex} disabled={!fix} />
              <SecondaryButton title="Placer à la croix" onPress={() => addAt(center)} disabled={!center} />
            </>
          ) : (
            <>
              <Fact label="Points" value={`${vertices.length} (minimum ${MIN_GEO_VERTICES[kind]})`} />
              <Fact label={kind === 'geoshape' ? 'Périmètre' : 'Longueur'} value={fmtM(lengthM)} />
              {kind === 'geoshape' ? <Fact label="Surface" value={formatHa(areaHa)} /> : null}
              <Pressable
                onPress={() => {
                  haptics.selection();
                  setAuto((a) => !a);
                }}
                style={[styles.toggle, auto && styles.toggleOn]}
                accessibilityRole="switch"
                accessibilityState={{ checked: auto }}
              >
                <Text style={[styles.toggleText, auto && styles.toggleTextOn]}>
                  {auto
                    ? `Enregistrement automatique en cours (tous les ${settings.autoDistanceM} m)`
                    : 'Enregistrer automatiquement en marchant'}
                </Text>
              </Pressable>
              <View style={styles.row}>
                <SecondaryButton title="Ajouter ma position" onPress={addGpsVertex} disabled={!fix} style={styles.flex} />
                <SecondaryButton title="Ajouter à la croix" onPress={() => addAt(center)} disabled={!center} style={styles.flex} />
              </View>
              <SecondaryButton
                title="Retirer le dernier"
                onPress={() => {
                  setSelected(null);
                  change(vertices.slice(0, -1));
                }}
                disabled={vertices.length === 0}
              />
              <Text style={styles.hint}>Touchez la carte pour ajouter un point, ou un point existant pour le corriger.</Text>
            </>
          )}
        </View>

        {error && vertices.length > 0 ? <Text style={styles.error}>{error}</Text> : null}
        <PrimaryButton title="Enregistrer le relevé" onPress={onSave} disabled={error != null} />
      </ScrollView>
    </AppScreen>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.fact}>
      <Text style={styles.factLabel}>{label}</Text>
      <Text style={styles.factValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.m, paddingBottom: spacing.xxl, gap: spacing.m },
  status: { flexDirection: 'row', gap: spacing.s, alignItems: 'flex-start' },
  card: {
    backgroundColor: colors.blanc,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.bordure,
    padding: spacing.m,
    gap: spacing.s,
  },
  cardTitle: { ...typography.presets.titleSmall, fontFamily: typography.fontFamily.bold, color: colors.texte },
  body: { ...typography.presets.bodySmall, color: colors.texte, lineHeight: 20, flex: 1 },
  hint: { ...typography.presets.labelSmall, color: colors.texteSecondaire, lineHeight: 18 },
  error: { ...typography.presets.bodySmall, color: colors.erreur },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.s },
  flex: { flex: 1, minWidth: 140 },
  fact: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.s },
  factLabel: { ...typography.presets.bodySmall, color: colors.texteSecondaire },
  factValue: { ...typography.presets.bodySmall, color: colors.texte, fontFamily: typography.fontFamily.bold },
  toggle: {
    minHeight: 44,
    paddingHorizontal: spacing.m,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.bordure,
    justifyContent: 'center',
  },
  toggleOn: { backgroundColor: colors.vertClair, borderColor: colors.vert },
  toggleText: { ...typography.presets.labelMedium, color: colors.texte },
  toggleTextOn: { color: colors.vertFonce, fontFamily: typography.fontFamily.bold },
});
