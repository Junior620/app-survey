import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import {
  AppHeader,
  AppScreen,
  PrimaryButton,
  SecondaryButton,
  SemanticIcon,
} from '../../src/components/common';
import { ParcelTracePreview } from '../../src/components/mapping/ParcelTracePreview';
import { colors, radius, spacing, typography } from '../../src/theme';
import { useAuthStore } from '../../src/stores/useAuthStore';
import { getParcelleById, saveParcelCapture, type ParcelleListItem } from '../../src/data';
import { promptUnsavedExit, useSmartBack } from '../../src/navigation';
import { haptics } from '../../src/utils/haptics';
import {
  DEFAULT_VERTEX_SPACING_M,
  EUDR_POLYGON_THRESHOLD_HA,
  MAX_ACCURACY_M,
  MIN_POLYGON_VERTICES,
  POINT_MAX_DURATION_MS,
  POINT_MIN_DURATION_MS,
  averageFixes,
  cleanContour,
  defaultCaptureMode,
  ellipsoidalAreaHa,
  evaluateCapture,
  pathLengthM,
  shouldAddVertex,
  type CaptureDraft,
  type CaptureMode,
  type GpsFix,
  type Vertex,
} from '../../src/mapping/geometry';
import { useGpsStream } from '../../src/mapping/useGpsStream';
import { formatHa } from '../../src/mapping/labels';

type Phase = 'ready' | 'recording' | 'review';

const KEEP_AWAKE_TAG = 'parcel-capture';
const SPACINGS = [3, DEFAULT_VERTEX_SPACING_M, 10];

const fmtM = (v: number | null | undefined) =>
  v == null ? '—' : `${v.toFixed(v < 10 ? 1 : 0).replace('.', ',')} m`;

export default function ParcelleMappingScreen() {
  const router = useRouter();
  const { parcelleId } = useLocalSearchParams<{ parcelleId: string }>();
  const { user, profile } = useAuthStore();
  const accountId = user?.id || profile?.id || 'local-account';

  const [parcelle, setParcelle] = useState<ParcelleListItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<CaptureMode>('point');
  const [phase, setPhase] = useState<Phase>('ready');
  const [saving, setSaving] = useState(false);

  // Point mode
  const [fixes, setFixes] = useState<GpsFix[]>([]);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());

  // Contour mode
  const [vertices, setVertices] = useState<Vertex[]>([]);
  const [autoVertices, setAutoVertices] = useState(true);
  const [spacingM, setSpacingM] = useState(DEFAULT_VERTEX_SPACING_M);

  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const autoRef = useRef({ autoVertices, spacingM });
  autoRef.current = { autoVertices, spacingM };
  const leavingRef = useRef(false);

  const onFix = useCallback((fix: GpsFix) => {
    if (phaseRef.current !== 'recording') return;
    if (modeRef.current === 'point') {
      setFixes((prev) => [...prev, fix]);
      return;
    }
    if (!autoRef.current.autoVertices) return;
    setVertices((prev) => {
      const last = prev[prev.length - 1]?.position ?? null;
      if (!shouldAddVertex(last, fix, autoRef.current.spacingM)) return prev;
      return [...prev, { position: [fix.longitude, fix.latitude], accuracy: fix.accuracy, mocked: fix.mocked }];
    });
  }, []);

  const gps = useGpsStream(onFix);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        if (!parcelleId) return;
        setLoading(true);
        try {
          const p = await getParcelleById(accountId, parcelleId);
          if (!alive) return;
          setParcelle(p);
          if (p && phaseRef.current === 'ready') setMode(defaultCaptureMode(p.superficieDeclareeHa));
        } finally {
          if (alive) setLoading(false);
        }
      })();
      void gps.start();
      return () => {
        alive = false;
        gps.stop();
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [accountId, parcelleId])
  );

  // Keep the screen on while recording: a locked screen stops the foreground GPS.
  useEffect(() => {
    if (phase !== 'recording') return;
    void activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => undefined);
    return () => {
      void deactivateKeepAwake(KEEP_AWAKE_TAG);
    };
  }, [phase]);

  // Point timer: auto-finish at 30 s.
  useEffect(() => {
    if (phase !== 'recording' || mode !== 'point' || startedAt == null) return;
    const t = setInterval(() => {
      const n = Date.now();
      setNow(n);
      if (n - startedAt >= POINT_MAX_DURATION_MS) {
        haptics.notificationSuccess();
        setPhase('review');
      }
    }, 250);
    return () => clearInterval(t);
  }, [phase, mode, startedAt]);

  // Leaving the app interrupts the GPS: a point restarts, a contour keeps its vertices.
  useEffect(() => {
    if (!gps.interrupted || phase !== 'recording') return;
    if (mode === 'point') {
      setFixes([]);
      setStartedAt(null);
      setPhase('ready');
    }
  }, [gps.interrupted, phase, mode]);

  const declared = parcelle?.superficieDeclareeHa ?? null;
  const averaged = useMemo(() => averageFixes(fixes), [fixes]);
  const draft: CaptureDraft = useMemo(
    () => (mode === 'point' ? { mode, point: averaged } : { mode, vertices }),
    [mode, averaged, vertices]
  );
  const evaluation = useMemo(() => evaluateCapture(draft, declared), [draft, declared]);
  const elapsed = startedAt == null ? 0 : Math.min(now - startedAt, POINT_MAX_DURATION_MS);
  // The 10 s rule is checked on the span between the first and last fix, not the wall clock.
  const sampledMs = averaged?.durationMs ?? 0;
  const ring = useMemo(() => vertices.map((v) => v.position), [vertices]);
  const liveArea = ring.length >= 3 ? ellipsoidalAreaHa(ring) : null;

  const dirty = phase !== 'ready' || vertices.length > 0;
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

  const reset = () => {
    setFixes([]);
    setStartedAt(null);
    setVertices([]);
    setPhase('ready');
  };

  const startRecording = async () => {
    if (gps.state !== 'watching' && !(await gps.start())) return;
    haptics.selection();
    if (mode === 'point') {
      setFixes([]);
      const t = Date.now();
      setStartedAt(t);
      setNow(t);
    }
    setPhase('recording');
  };

  const addVertexHere = () => {
    const fix = gps.lastFix;
    if (!fix) {
      Alert.alert('Pas de position', 'Attendez la première position GPS.');
      return;
    }
    haptics.selection();
    setVertices((prev) => [
      ...prev,
      { position: [fix.longitude, fix.latitude], accuracy: fix.accuracy, mocked: fix.mocked },
    ]);
  };

  const closeContour = () => {
    const cleaned = cleanContour(vertices, spacingM);
    if (cleaned.length < MIN_POLYGON_VERTICES) {
      Alert.alert('Contour incomplet', `Il faut au moins ${MIN_POLYGON_VERTICES} sommets distincts.`);
      return;
    }
    haptics.notificationSuccess();
    setVertices(cleaned);
    setPhase('review');
  };

  const onSave = async () => {
    if (!parcelleId) return;
    setSaving(true);
    try {
      const res = await saveParcelCapture(accountId, parcelleId, draft);
      haptics.notificationSuccess();
      leavingRef.current = true;
      const submitted = res.mappingStatus === 'pending_validation';
      const blocking = res.evaluation.issues.filter((i) => i.severity === 'error');
      Alert.alert(
        submitted ? 'Relevé envoyé en validation' : 'Relevé enregistré, non soumis',
        submitted
          ? 'Enregistré en local. Le responsable de site pourra le valider après synchronisation.'
          : `Enregistré en local mais pas soumis à validation :\n• ${blocking.map((i) => i.message).join('\n• ')}`,
        [{ text: 'OK', onPress: () => router.back() }]
      );
    } catch (e) {
      Alert.alert('Erreur', e instanceof Error ? e.message : 'Échec de l’enregistrement.');
    } finally {
      setSaving(false);
    }
  };

  const accuracy = gps.lastFix?.accuracy ?? null;
  const accuracyOk = accuracy != null && accuracy <= MAX_ACCURACY_M;

  const previewPositions =
    mode === 'point' ? (averaged && phase !== 'ready' ? [averaged.position] : []) : ring;
  const livePosition =
    phase !== 'review' && gps.lastFix
      ? {
          position: [gps.lastFix.longitude, gps.lastFix.latitude] as [number, number],
          accuracy: gps.lastFix.accuracy,
        }
      : null;

  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader
        title="Relevé GPS"
        subtitle={parcelle ? `${parcelle.code} — ${parcelle.name}` : 'Parcelle'}
        onBack={goBack}
      />
      {loading ? (
        <ActivityIndicator color={colors.vert} style={{ marginTop: spacing.l }} />
      ) : !parcelle ? (
        <Text style={[styles.body, { padding: spacing.m }]}>Parcelle introuvable.</Text>
      ) : (
        <ScrollView contentContainerStyle={styles.container}>
          {/* GPS status */}
          <GpsStatusCard
            state={gps.state}
            accuracy={accuracy}
            accuracyOk={accuracyOk}
            mocked={gps.lastFix?.mocked === true}
            interrupted={gps.interrupted}
            error={gps.error}
            onRetry={() => void gps.start()}
          />

          {/* Mode */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Mode de relevé</Text>
            <View style={styles.segment}>
              {(['point', 'walked_contour'] as const).map((m) => (
                <Pressable
                  key={m}
                  disabled={phase !== 'ready'}
                  onPress={() => {
                    haptics.selection();
                    setMode(m);
                  }}
                  style={[styles.segmentItem, mode === m && styles.segmentItemActive]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: mode === m, disabled: phase !== 'ready' }}
                >
                  <Text style={[styles.segmentText, mode === m && styles.segmentTextActive]}>
                    {m === 'point' ? 'Point moyenné' : 'Contour marché'}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.hint}>
              Surface déclarée : {formatHa(declared)}. Règle EUDR : un point suffit sous{' '}
              {EUDR_POLYGON_THRESHOLD_HA} ha, le contour est obligatoire à partir de{' '}
              {EUDR_POLYGON_THRESHOLD_HA} ha.
              {declared == null ? ' Surface inconnue : contour proposé par défaut.' : ''}
            </Text>
          </View>

          <ParcelTracePreview
            positions={previewPositions}
            kind={mode === 'point' ? 'point' : 'contour'}
            closed={phase === 'review'}
            pointAccuracyM={averaged?.accuracyM ?? null}
            current={livePosition}
          />

          {/* Point capture */}
          {mode === 'point' ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Point au centre de la parcelle</Text>
              {phase === 'ready' ? (
                <>
                  <Text style={styles.body}>
                    Placez-vous au centre de la parcelle, à découvert si possible, et restez
                    immobile. La position est moyennée entre {POINT_MIN_DURATION_MS / 1000} et{' '}
                    {POINT_MAX_DURATION_MS / 1000} secondes.
                  </Text>
                  <PrimaryButton title="Démarrer la mesure" onPress={() => void startRecording()} />
                </>
              ) : (
                <>
                  <View style={styles.progressTrack}>
                    <View
                      style={[
                        styles.progressFill,
                        { width: `${(elapsed / POINT_MAX_DURATION_MS) * 100}%` },
                      ]}
                    />
                  </View>
                  <Fact label="Durée" value={`${Math.round(elapsed / 1000)} s / ${POINT_MAX_DURATION_MS / 1000} s`} />
                  <Fact label="Positions retenues" value={`${averaged?.sampleCount ?? 0}${averaged?.rejectedCount ? ` (${averaged.rejectedCount} écartée(s) > ${MAX_ACCURACY_M} m)` : ''}`} />
                  <Fact label="Précision (médiane)" value={fmtM(averaged?.accuracyM)} />
                  <Fact label="Dispersion" value={fmtM(averaged?.spreadM)} />
                  {phase === 'recording' ? (
                    <PrimaryButton
                      title={
                        sampledMs < POINT_MIN_DURATION_MS
                          ? `Mesure… ${Math.max(Math.ceil((POINT_MIN_DURATION_MS - sampledMs) / 1000), 1)} s`
                          : 'Terminer la mesure'
                      }
                      disabled={sampledMs < POINT_MIN_DURATION_MS}
                      onPress={() => setPhase('review')}
                    />
                  ) : null}
                </>
              )}
            </View>
          ) : (
            /* Contour capture */
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Contour en marchant</Text>
              {phase === 'ready' ? (
                <>
                  <Text style={styles.body}>
                    Partez d’un coin de la parcelle et faites-en le tour dans un seul sens. Gardez
                    l’écran allumé et l’application ouverte pendant le parcours.
                  </Text>
                  <View style={styles.rowWrap}>
                    <Toggle
                      label={autoVertices ? 'Sommet automatique' : 'Sommet au toucher'}
                      active={autoVertices}
                      onPress={() => setAutoVertices((v) => !v)}
                    />
                    {autoVertices
                      ? SPACINGS.map((s) => (
                          <Toggle key={s} label={`${s} m`} active={spacingM === s} onPress={() => setSpacingM(s)} />
                        ))
                      : null}
                  </View>
                  <PrimaryButton title="Démarrer le parcours" onPress={() => void startRecording()} />
                </>
              ) : (
                <>
                  <Fact label="Sommets" value={`${vertices.length} (minimum ${MIN_POLYGON_VERTICES})`} />
                  <Fact label="Distance parcourue" value={fmtM(pathLengthM(ring))} />
                  <Fact label="Surface provisoire" value={formatHa(liveArea)} />
                  {phase === 'recording' ? (
                    <>
                      <Text style={styles.hint}>
                        {autoVertices
                          ? `Un sommet est ajouté tous les ${spacingM} m si la précision est de ${MAX_ACCURACY_M} m ou mieux. Touchez « Ajouter un sommet » aux angles.`
                          : 'Touchez « Ajouter un sommet » à chaque angle de la parcelle.'}
                      </Text>
                      <View style={styles.rowWrap}>
                        <SecondaryButton title="Ajouter un sommet" onPress={addVertexHere} style={styles.flex} />
                        <SecondaryButton
                          title="Retirer le dernier"
                          onPress={() => setVertices((v) => v.slice(0, -1))}
                          disabled={vertices.length === 0}
                          style={styles.flex}
                        />
                      </View>
                      {gps.state !== 'watching' ? (
                        <SecondaryButton title="Reprendre le GPS" onPress={() => void gps.start()} />
                      ) : null}
                      <PrimaryButton
                        title="Fermer le contour"
                        onPress={closeContour}
                        disabled={vertices.length < MIN_POLYGON_VERTICES}
                      />
                    </>
                  ) : null}
                </>
              )}
            </View>
          )}

          {/* Review */}
          {phase === 'review' ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Contrôles</Text>
              {mode === 'walked_contour' ? (
                <Fact label="Surface mesurée" value={formatHa(evaluation.areaHa, 3)} />
              ) : null}
              <Fact
                label={mode === 'point' ? 'Précision' : 'Pire précision des sommets'}
                value={fmtM(evaluation.accuracyM)}
              />
              {evaluation.issues.length === 0 ? (
                <Issue tone="ok" text="Tous les contrôles sont respectés." />
              ) : (
                evaluation.issues.map((i) => (
                  <Issue key={i.code} tone={i.severity === 'error' ? 'error' : 'warning'} text={i.message} />
                ))
              )}
              <Text style={styles.hint}>
                {evaluation.ready
                  ? 'Le relevé sera soumis à la validation du responsable de site.'
                  : evaluation.storable
                    ? 'Le relevé peut être enregistré mais ne sera pas soumis à validation.'
                    : 'Ce relevé ne peut pas être enregistré : recommencez.'}
              </Text>
              <PrimaryButton
                title={evaluation.ready ? 'Enregistrer et soumettre' : 'Enregistrer sans soumettre'}
                onPress={() => void onSave()}
                loading={saving}
                disabled={!evaluation.storable}
              />
              {mode === 'walked_contour' ? (
                <SecondaryButton title="Continuer le parcours" onPress={() => setPhase('recording')} />
              ) : null}
              <SecondaryButton
                title="Recommencer"
                onPress={() =>
                  Alert.alert('Recommencer', 'Effacer ce relevé et recommencer ?', [
                    { text: 'Annuler', style: 'cancel' },
                    { text: 'Recommencer', style: 'destructive', onPress: reset },
                  ])
                }
              />
            </View>
          ) : null}
        </ScrollView>
      )}
    </AppScreen>
  );
}

function GpsStatusCard(props: {
  state: string;
  accuracy: number | null;
  accuracyOk: boolean;
  mocked: boolean;
  interrupted: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  let tone: 'ok' | 'warning' | 'error' = 'warning';
  let text = 'Recherche du signal GPS…';
  if (props.state === 'denied') {
    tone = 'error';
    text = 'Accès à la position refusé. Autorisez la localisation pour SCPB Survey dans les réglages.';
  } else if (props.state === 'services_off') {
    tone = 'error';
    text = 'La localisation du téléphone est désactivée.';
  } else if (props.state === 'error') {
    tone = 'error';
    text = `Erreur GPS${props.error ? ` : ${props.error}` : ''}`;
  } else if (props.interrupted && props.state !== 'watching') {
    tone = 'error';
    text = 'GPS interrompu : l’application est passée en arrière-plan.';
  } else if (props.mocked) {
    tone = 'error';
    text = 'Position simulée détectée : désactivez l’application de fausse localisation.';
  } else if (props.accuracy != null) {
    tone = props.accuracyOk ? 'ok' : 'warning';
    text = `Précision actuelle : ${fmtM(props.accuracy)}${props.accuracyOk ? '' : ` (il faut ${MAX_ACCURACY_M} m ou mieux)`}`;
  }
  const showRetry = props.state !== 'watching' && props.state !== 'requesting';
  return (
    <View style={[styles.card, styles.gpsCard]}>
      <Issue tone={tone} text={text} />
      {showRetry ? <SecondaryButton title="Relancer le GPS" onPress={props.onRetry} /> : null}
    </View>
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

function Issue({ tone, text }: { tone: 'ok' | 'warning' | 'error'; text: string }) {
  const color = tone === 'ok' ? colors.succes : tone === 'warning' ? colors.attention : colors.erreur;
  return (
    <View style={styles.issue}>
      <SemanticIcon name={tone === 'ok' ? 'success' : tone === 'warning' ? 'warning' : 'error'} size={18} color={color} />
      <Text style={[styles.body, { flex: 1, color: tone === 'ok' ? colors.texte : color }]}>{text}</Text>
    </View>
  );
}

function Toggle({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={[styles.toggle, active && styles.toggleActive]}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
    >
      <Text style={[styles.toggleText, active && styles.toggleTextActive]}>{label}</Text>
    </Pressable>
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
  gpsCard: { paddingVertical: spacing.s },
  cardTitle: {
    ...typography.presets.titleSmall,
    fontFamily: typography.fontFamily.bold,
    color: colors.texte,
  },
  body: { ...typography.presets.bodySmall, color: colors.texte, lineHeight: 20 },
  hint: { ...typography.presets.labelSmall, color: colors.texteSecondaire, lineHeight: 18 },
  segment: {
    flexDirection: 'row',
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.bordure,
    overflow: 'hidden',
  },
  segmentItem: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', padding: spacing.s },
  segmentItemActive: { backgroundColor: colors.vert },
  segmentText: { ...typography.presets.labelLarge, color: colors.texte },
  segmentTextActive: { color: colors.blanc },
  progressTrack: { height: 8, borderRadius: 4, backgroundColor: colors.vertClair, overflow: 'hidden' },
  progressFill: { height: 8, backgroundColor: colors.vert },
  fact: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.s },
  factLabel: { ...typography.presets.bodySmall, color: colors.texteSecondaire },
  factValue: { ...typography.presets.bodySmall, color: colors.texte, fontFamily: typography.fontFamily.bold, flexShrink: 1, textAlign: 'right' },
  issue: { flexDirection: 'row', gap: spacing.s, alignItems: 'flex-start' },
  rowWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.s },
  flex: { flex: 1, minWidth: 140 },
  toggle: {
    minHeight: 40,
    paddingHorizontal: spacing.m,
    borderRadius: radius.l,
    borderWidth: 1,
    borderColor: colors.bordure,
    justifyContent: 'center',
  },
  toggleActive: { backgroundColor: colors.vertClair, borderColor: colors.vert },
  toggleText: { ...typography.presets.labelMedium, color: colors.texte },
  toggleTextActive: { color: colors.vertFonce, fontFamily: typography.fontFamily.bold },
});
