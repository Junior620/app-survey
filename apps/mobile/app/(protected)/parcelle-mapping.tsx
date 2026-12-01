import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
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
import { ParcelMap, type MapPlot } from '../../src/components/mapping/ParcelMap';
import { AccuracyGauge } from '../../src/components/mapping/AccuracyGauge';
import { WeakAccuracyPrompt } from '../../src/components/mapping/WeakAccuracyPrompt';
import { colors, radius, spacing, typography } from '../../src/theme';
import { useAuthStore } from '../../src/stores/useAuthStore';
import {
  deleteMappingDraft,
  getMappingDraft,
  getParcelleById,
  listAttachmentsForEntity,
  listSiteMapPlots,
  saveAttachmentFromUri,
  saveMappingDraft,
  saveParcelCapture,
  type ParcelleListItem,
} from '../../src/data';
import { formatClock, formatDuration, type StoredCaptureDraft } from '../../src/mapping/captureDraft';
import { accuracyLevel } from '../../src/mapping/mappingSettings';
import { useMappingSettings } from '../../src/mapping/useMappingSettings';
import {
  backgroundWalkAvailable,
  startBackgroundWalk,
  stopBackgroundWalk,
  subscribeBackgroundWalk,
} from '../../src/mapping/backgroundWalk';
import { promptUnsavedExit, useSmartBack } from '../../src/navigation';
import { haptics } from '../../src/utils/haptics';
import {
  DEFAULT_VERTEX_SPACING_M,
  EUDR_POLYGON_THRESHOLD_HA,
  MIN_POLYGON_VERTICES,
  averageFixes,
  cleanContour,
  defaultCaptureMode,
  ellipsoidalAreaHa,
  evaluateCapture,
  isContourMode,
  isBackAtStart,
  pathLengthM,
  shouldAutoAddVertex,
  type AutoVertexRule,
  type CaptureDraft,
  type CaptureMode,
  type GpsFix,
  type LngLat,
  type NeighbourPlot,
  type Vertex,
} from '../../src/mapping/geometry';
import { useGpsStream } from '../../src/mapping/useGpsStream';
import { formatHa } from '../../src/mapping/labels';

type Phase = 'ready' | 'recording' | 'review';

const KEEP_AWAKE_TAG = 'parcel-capture';
/** Automatic points while walking, as in KoboCollect: every N metres or every N seconds. */
const SPACINGS = [3, DEFAULT_VERTEX_SPACING_M, 10, 20];
const INTERVALS_S = [5, 10, 20, 30];
const DEFAULT_INTERVAL_S = 10;
type AutoKind = AutoVertexRule['kind'];
const MODES: Array<{ id: CaptureMode; label: string }> = [
  { id: 'point', label: 'Point moyenné' },
  { id: 'walked_contour', label: 'Contour marché' },
  { id: 'drawn_contour', label: 'Dessin sur carte' },
];

const fmtM = (v: number | null | undefined) =>
  v == null ? '—' : `${v.toFixed(v < 10 ? 1 : 0).replace('.', ',')} m`;

export default function ParcelleMappingScreen() {
  const router = useRouter();
  const { parcelleId } = useLocalSearchParams<{ parcelleId: string }>();
  const { user, profile } = useAuthStore();
  const accountId = user?.id || profile?.id || 'local-account';
  const settings = useMappingSettings();
  const pointMinMs = settings.pointMinS * 1000;
  const pointMaxMs = settings.pointMaxS * 1000;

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
  const [autoKind, setAutoKind] = useState<AutoKind>('distance');
  const [intervalS, setIntervalS] = useState(DEFAULT_INTERVAL_S);
  const [autoPaused, setAutoPaused] = useState(false);
  /** When the walk started (kept across pauses and resumes), for the timer. */
  const [contourStartedAt, setContourStartedAt] = useState<number | null>(null);
  const [pointJustification, setPointJustification] = useState<string | null>(null);
  /** A weak fix waiting for the agent's reason (manual vertex), or the averaged point. */
  const [weakPrompt, setWeakPrompt] = useState<{ fix: GpsFix } | { point: true } | null>(null);
  const [photoCount, setPhotoCount] = useState(0);
  /** GPS kept with the screen locked (foreground service), chosen by the agent. */
  const [lockedGps, setLockedGps] = useState(false);
  const [lockedGpsAvailable, setLockedGpsAvailable] = useState(false);

  // Map
  const [neighbours, setNeighbours] = useState<MapPlot[]>([]);
  const [center, setCenter] = useState<LngLat | null>(null);
  const [selectedVertex, setSelectedVertex] = useState<number | null>(null);
  const [fitKey, setFitKey] = useState(0);
  const [touchingMap, setTouchingMap] = useState(false);

  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const rule: AutoVertexRule =
    autoKind === 'distance' ? { kind: 'distance', spacingM } : { kind: 'time', intervalS };
  const autoRef = useRef({ on: autoVertices && !autoPaused, rule, maxAccuracyM: settings.accuracyAcceptableM });
  autoRef.current = { on: autoVertices && !autoPaused, rule, maxAccuracyM: settings.accuracyAcceptableM };
  const verticesRef = useRef(vertices);
  verticesRef.current = vertices;
  /** When the last vertex was added, for the time-based rule. */
  const lastVertexAtRef = useRef(0);
  const leavingRef = useRef(false);

  const onFix = useCallback((fix: GpsFix) => {
    if (phaseRef.current !== 'recording') return;
    if (modeRef.current === 'point') {
      setFixes((prev) => [...prev, fix]);
      return;
    }
    // Only the walked contour records the GPS; a drawn contour uses the map alone.
    if (modeRef.current !== 'walked_contour' || !autoRef.current.on) return;
    const prev = verticesRef.current;
    const lastPos = prev[prev.length - 1]?.position;
    const last = lastPos ? { position: lastPos, at: lastVertexAtRef.current } : null;
    if (!shouldAutoAddVertex(last, fix, autoRef.current.rule, autoRef.current.maxAccuracyM)) return;
    lastVertexAtRef.current = fix.timestamp;
    const vertex: Vertex = {
      position: [fix.longitude, fix.latitude],
      accuracy: fix.accuracy,
      mocked: fix.mocked,
      altitude: fix.altitude ?? null,
      capturedAt: fix.timestamp,
      source: 'auto',
    };
    verticesRef.current = [...prev, vertex];
    setVertices((v) => [...v, vertex]);
  }, []);

  const gps = useGpsStream(onFix);

  useEffect(() => {
    void backgroundWalkAvailable().then(setLockedGpsAvailable);
  }, []);

  // Locked-screen GPS: runs only while a walked contour is being recorded.
  const lockedGpsRunning = lockedGps && phase === 'recording' && mode === 'walked_contour';
  useEffect(() => {
    if (!lockedGpsRunning) return;
    let cancelled = false;
    const unsubscribe = subscribeBackgroundWalk((fix) => onFix(fix));
    void startBackgroundWalk().then((res) => {
      if (cancelled || res === 'started') return;
      setLockedGps(false);
      Alert.alert(
        'GPS écran verrouillé indisponible',
        res === 'denied'
          ? 'Choisissez « Toujours autoriser » pour la position de SCPB Survey, puis réessayez.'
          : res === 'unavailable'
            ? 'Cette version de l’application ne le permet pas encore : installez la dernière version.'
            : 'Le service GPS n’a pas pu démarrer.'
      );
    });
    // Back in front: the screen's own GPS stream restarts by itself.
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') void gps.start();
    });
    return () => {
      cancelled = true;
      unsubscribe();
      sub.remove();
      void stopBackgroundWalk();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lockedGpsRunning, onFix]);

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
          if (p) {
            // The other mapped plots of the site, to avoid drawing over a neighbour.
            const plots = await listSiteMapPlots(p.siteId).catch(() => []);
            if (!alive) return;
            setNeighbours(
              plots
                .filter((x) => x.id !== p.id && x.feature)
                .map((x) => ({ id: x.id, label: x.code, mappingStatus: x.mappingStatus, feature: x.feature! }))
            );
            const photos = await listAttachmentsForEntity(accountId, 'parcelle', p.id, null).catch(() => []);
            if (alive) setPhotoCount(photos.length);
            // A walk interrupted earlier (app closed, crash, battery): offer to resume it.
            const saved = await getMappingDraft(p.id).catch(() => null);
            if (alive && saved && phaseRef.current === 'ready') offerResume(saved);
          }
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
      if (n - startedAt >= pointMaxMs) {
        haptics.notificationSuccess();
        setPhase('review');
      }
    }, 250);
    return () => clearInterval(t);
  }, [phase, mode, startedAt, pointMaxMs]);

  // Walk timer.
  useEffect(() => {
    if (phase !== 'recording' || mode === 'point') return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [phase, mode]);

  // Leaving the app interrupts the GPS: a point restarts, a contour keeps its vertices.
  useEffect(() => {
    if (!gps.interrupted || phase !== 'recording') return;
    if (mode === 'point') {
      setFixes([]);
      setStartedAt(null);
      setPhase('ready');
    }
  }, [gps.interrupted, phase, mode]);

  // --- Draft of the walk, saved on the phone so a closed app or a crash loses nothing.
  const storedDraft: StoredCaptureDraft | null = useMemo(() => {
    if (mode === 'point' || phase === 'ready' || vertices.length === 0) return null;
    return {
      v: 1,
      mode,
      vertices,
      autoVertices,
      autoKind,
      spacingM,
      intervalS,
      startedAt: contourStartedAt ?? Date.now(),
      lastVertexAt: lastVertexAtRef.current,
    };
  }, [mode, phase, vertices, autoVertices, autoKind, spacingM, intervalS, contourStartedAt]);
  const storedDraftRef = useRef(storedDraft);
  storedDraftRef.current = storedDraft;

  useEffect(() => {
    if (!storedDraft || !parcelleId || leavingRef.current) return;
    const t = setTimeout(() => void saveMappingDraft(accountId, parcelleId, storedDraft).catch(() => undefined), 1500);
    return () => clearTimeout(t);
  }, [storedDraft, accountId, parcelleId]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      const d = storedDraftRef.current;
      if (next !== 'active' && d && parcelleId && !leavingRef.current) {
        void saveMappingDraft(accountId, parcelleId, d).catch(() => undefined);
      }
    });
    return () => sub.remove();
  }, [accountId, parcelleId]);

  function offerResume(saved: StoredCaptureDraft) {
    Alert.alert(
      'Relevé en cours',
      `Un relevé commencé à ${formatClock(saved.startedAt)} n’est pas terminé (${saved.vertices.length} points). Le reprendre ?`,
      [
        {
          text: 'Recommencer',
          style: 'destructive',
          onPress: () => {
            if (parcelleId) void deleteMappingDraft(parcelleId).catch(() => undefined);
          },
        },
        {
          text: 'Reprendre',
          onPress: () => {
            setMode(saved.mode);
            setVertices(saved.vertices);
            setAutoVertices(saved.autoVertices);
            setAutoKind(saved.autoKind);
            setSpacingM(saved.spacingM);
            setIntervalS(saved.intervalS);
            setContourStartedAt(saved.startedAt);
            lastVertexAtRef.current = saved.lastVertexAt;
            backAtStartAskedRef.current = false;
            setAutoPaused(false);
            setFitKey((k) => k + 1);
            setPhase('recording');
          },
        },
      ]
    );
  }

  // Default automatic rule from the cooperative's settings, until the agent changes it.
  const settingsAppliedRef = useRef(false);
  useEffect(() => {
    if (settingsAppliedRef.current || phase !== 'ready' || vertices.length > 0) return;
    setAutoKind(settings.autoKind);
    setSpacingM(settings.autoDistanceM);
    setIntervalS(settings.autoIntervalS);
  }, [settings, phase, vertices.length]);

  const neighbourPlots: NeighbourPlot[] = useMemo(
    () => neighbours.map((n) => ({ id: n.id, label: n.label, geometry: n.feature.geometry })),
    [neighbours]
  );

  const declared = parcelle?.superficieDeclareeHa ?? null;
  const averaged = useMemo(() => averageFixes(fixes, settings.accuracyAcceptableM), [fixes, settings.accuracyAcceptableM]);
  const draft: CaptureDraft = useMemo(
    () =>
      mode === 'point' ? { mode, point: averaged, justification: pointJustification } : { mode, vertices },
    [mode, averaged, vertices, pointJustification]
  );
  const evaluation = useMemo(
    () => evaluateCapture(draft, declared, { settings, neighbours: neighbourPlots }),
    [draft, declared, settings, neighbourPlots]
  );
  const overlapIds = useMemo(() => new Set(evaluation.overlaps.map((o) => o.id)), [evaluation.overlaps]);
  const mapPlots = useMemo(
    () => neighbours.map((n) => (overlapIds.has(n.id) ? { ...n, color: colors.erreur } : n)),
    [neighbours, overlapIds]
  );
  const elapsed = startedAt == null ? 0 : Math.min(now - startedAt, pointMaxMs);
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
    setContourStartedAt(null);
    setPointJustification(null);
    if (parcelleId) void deleteMappingDraft(parcelleId).catch(() => undefined);
    setVertices([]);
    setSelectedVertex(null);
    setPhase('ready');
    setFitKey((k) => k + 1);
  };

  const startRecording = async () => {
    // Drawing on the map needs no GPS; the point and the walked contour do.
    if (mode !== 'drawn_contour' && gps.state !== 'watching' && !(await gps.start())) return;
    haptics.selection();
    if (mode === 'point') {
      setFixes([]);
      const t = Date.now();
      setStartedAt(t);
      setNow(t);
    }
    if (mode !== 'point') {
      setContourStartedAt((t) => t ?? Date.now());
      if (vertices.length === 0) lastVertexAtRef.current = 0;
    }
    setAutoPaused(false);
    backAtStartAskedRef.current = false;
    setPhase('recording');
  };

  const pushManualVertex = (fix: GpsFix, justification: string | null) => {
    haptics.selection();
    lastVertexAtRef.current = fix.timestamp;
    setVertices((prev) => [
      ...prev,
      {
        position: [fix.longitude, fix.latitude],
        accuracy: fix.accuracy,
        mocked: fix.mocked,
        altitude: fix.altitude ?? null,
        capturedAt: fix.timestamp,
        source: 'manual',
        justification,
      },
    ]);
  };

  const addVertexHere = () => {
    const fix = gps.lastFix;
    if (!fix) {
      Alert.alert('Pas de position', 'Attendez la première position GPS.');
      return;
    }
    const level = accuracyLevel(fix.accuracy, settings);
    if (level === 'blocked' || level === 'unknown') {
      haptics.notificationWarning?.();
      Alert.alert(
        'Précision trop faible',
        `${fix.accuracy != null ? `± ${fmtM(fix.accuracy)}` : 'Précision inconnue'} : il faut ${settings.accuracyWeakM} m ou mieux. Attendez quelques secondes, à découvert si possible.`
      );
      return;
    }
    if (level === 'weak') {
      setWeakPrompt({ fix });
      return;
    }
    pushManualVertex(fix, null);
  };

  const finishPoint = () => {
    const level = accuracyLevel(averaged?.accuracyM ?? null, settings);
    if (level === 'weak' && !pointJustification) {
      setWeakPrompt({ point: true });
      return;
    }
    setPhase('review');
  };

  const takePhoto = async () => {
    if (!parcelleId) return;
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission refusée', 'Autorisez la caméra pour prendre une photo.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({ quality: 0.6, exif: true });
    const asset = result.canceled ? null : result.assets?.[0];
    if (!asset) return;
    const fix = gps.lastFix;
    const where = fix
      ? ` · ${fix.latitude.toFixed(6)}, ${fix.longitude.toFixed(6)}${fix.accuracy != null ? ` (± ${fmtM(fix.accuracy)})` : ''}`
      : '';
    try {
      await saveAttachmentFromUri({
        accountId,
        authorId: accountId,
        entityType: 'parcelle',
        entityId: parcelleId,
        sourceUri: asset.uri,
        mimeType: asset.mimeType ?? 'image/jpeg',
        caption: `Photo du relevé GPS${where}`,
        capturedAt: new Date().toISOString(),
      });
      haptics.notificationSuccess();
      setPhotoCount((n) => n + 1);
    } catch (e) {
      Alert.alert('Photo non enregistrée', e instanceof Error ? e.message : 'Erreur inconnue.');
    }
  };

  const closeContour = () => {
    // Trailing points near the start are dropped; with points every N metres, N is the tolerance.
    const closingToleranceM =
      mode === 'drawn_contour'
        ? 0.5
        : autoVertices && autoKind === 'distance'
          ? spacingM
          : DEFAULT_VERTEX_SPACING_M;
    const cleaned = cleanContour(vertices, closingToleranceM);
    if (cleaned.length < MIN_POLYGON_VERTICES) {
      Alert.alert('Contour incomplet', `Il faut au moins ${MIN_POLYGON_VERTICES} sommets distincts.`);
      return;
    }
    haptics.notificationSuccess();
    setVertices(cleaned);
    setSelectedVertex(null);
    setPhase('review');
  };
  const closeContourRef = useRef(closeContour);
  closeContourRef.current = closeContour;

  // Back at the starting corner after going round: offer to join the points into the polygon.
  const backAtStartAskedRef = useRef(false);
  const lastFix = gps.lastFix;
  useEffect(() => {
    if (phase !== 'recording' || mode !== 'walked_contour' || !lastFix || backAtStartAskedRef.current) return;
    if (!isBackAtStart(ring, [lastFix.longitude, lastFix.latitude])) return;
    backAtStartAskedRef.current = true;
    haptics.notificationSuccess();
    Alert.alert(
      'Retour au point de départ',
      `Vous avez fait le tour (${vertices.length} points). Relier les points pour créer le polygone de la parcelle ?`,
      [
        { text: 'Continuer à marcher', style: 'cancel' },
        { text: 'Créer le polygone', onPress: () => closeContourRef.current() },
      ]
    );
  }, [phase, mode, lastFix, ring, vertices.length]);

  // --- Vertices placed or corrected on the map (marked `edited`: no GPS accuracy).
  const addVertexAt = (position: LngLat) => {
    haptics.selection();
    setVertices((prev) => [...prev, { position, accuracy: null, edited: true, source: 'map', capturedAt: Date.now() }]);
  };

  const onMapPress = (position: LngLat) => {
    if (!isContourMode(mode)) return;
    if (mode === 'drawn_contour' && phase === 'recording') {
      addVertexAt(position);
      return;
    }
    setSelectedVertex(null);
  };

  const moveSelectedTo = (position: LngLat | null) => {
    if (selectedVertex == null || !position) return;
    haptics.selection();
    setVertices((prev) =>
      prev.map((v, i) =>
        i === selectedVertex ? { position, accuracy: null, edited: true, source: 'map' as const, capturedAt: Date.now() } : v
      )
    );
  };

  const deleteSelected = () => {
    if (selectedVertex == null) return;
    haptics.selection();
    setVertices((prev) => prev.filter((_, i) => i !== selectedVertex));
    setSelectedVertex(null);
  };

  const onSave = async () => {
    if (!parcelleId) return;
    setSaving(true);
    try {
      const res = await saveParcelCapture(accountId, parcelleId, draft, { settings, neighbours: neighbourPlots });
      haptics.notificationSuccess();
      leavingRef.current = true;
      await deleteMappingDraft(parcelleId).catch(() => undefined);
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
  const accuracyOk = accuracy != null && accuracy <= settings.accuracyAcceptableM;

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
        <ScrollView contentContainerStyle={styles.container} scrollEnabled={!touchingMap}>
          {/* GPS status */}
          <GpsStatusCard
            state={gps.state}
            accuracy={accuracy}
            accuracyOk={accuracyOk}
            limitM={settings.accuracyAcceptableM}
            mocked={gps.lastFix?.mocked === true && !settings.allowExternalGnss}
            interrupted={gps.interrupted}
            error={gps.error}
            onRetry={() => void gps.start()}
          />
          {gps.state === 'watching' ? (
            <View style={styles.card}>
              <AccuracyGauge accuracyM={accuracy} settings={settings} />
              {gps.lastFix?.mocked && settings.allowExternalGnss ? (
                <Text style={styles.hint}>Position fournie par un récepteur GNSS externe.</Text>
              ) : null}
            </View>
          ) : null}

          {/* Mode */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Mode de relevé</Text>
            <View style={styles.segment}>
              {MODES.map(({ id: m, label }) => (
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
                  <Text style={[styles.segmentText, mode === m && styles.segmentTextActive]}>{label}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.hint}>
              Surface déclarée : {formatHa(declared)}. Règle EUDR : un point suffit sous{' '}
              {EUDR_POLYGON_THRESHOLD_HA} ha, le contour est obligatoire à partir de{' '}
              {EUDR_POLYGON_THRESHOLD_HA} ha.
              {declared == null ? ' Surface inconnue : contour proposé par défaut.' : ''}
              {mode === 'drawn_contour'
                ? ' Le dessin sur carte sert quand on ne peut pas faire le tour à pied ; il doit être vérifié.'
                : ''}
            </Text>
          </View>

          <ParcelMap
            height={380}
            plots={neighbours}
            fitToPlots={false}
            trace={{
              positions: previewPositions,
              kind: mode === 'point' ? 'point' : 'contour',
              closed: phase === 'review',
              pointAccuracyM: averaged?.accuracyM ?? null,
            }}
            current={livePosition}
            crosshair={isContourMode(mode) && phase !== 'ready'}
            onCenterChange={setCenter}
            onMapPress={onMapPress}
            selectedVertex={selectedVertex}
            onVertexPress={isContourMode(mode) && phase !== 'ready' ? setSelectedVertex : undefined}
            fitKey={`${fitKey}-${phase === 'review' ? 'r' : 'c'}`}
            onTouchingChange={setTouchingMap}
            fallback={
              <ParcelTracePreview
                positions={previewPositions}
                kind={mode === 'point' ? 'point' : 'contour'}
                closed={phase === 'review'}
                pointAccuracyM={averaged?.accuracyM ?? null}
                current={livePosition}
              />
            }
          />

          {/* Selected vertex: move it under the cross, or remove it */}
          {selectedVertex != null && isContourMode(mode) && phase !== 'ready' && vertices[selectedVertex] ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Sommet {selectedVertex + 1}</Text>
              <Text style={styles.hint}>
                Déplacez la carte pour mettre la croix à l’endroit exact, puis touchez « Déplacer ici ».
                Un sommet corrigé à la main est signalé au responsable de site.
              </Text>
              <View style={styles.rowWrap}>
                <SecondaryButton
                  title="Déplacer ici"
                  onPress={() => moveSelectedTo(center)}
                  disabled={!center}
                  style={styles.flex}
                />
                <SecondaryButton title="Supprimer" onPress={deleteSelected} style={styles.flex} />
              </View>
              <SecondaryButton title="Terminer la correction" onPress={() => setSelectedVertex(null)} />
            </View>
          ) : null}

          {/* Point capture */}
          {mode === 'point' ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Point au centre de la parcelle</Text>
              {phase === 'ready' ? (
                <>
                  <Text style={styles.body}>
                    Placez-vous au centre de la parcelle, à découvert si possible, et restez
                    immobile. La position est moyennée entre {pointMinMs / 1000} et{' '}
                    {pointMaxMs / 1000} secondes.
                  </Text>
                  <PrimaryButton title="Démarrer la mesure" onPress={() => void startRecording()} />
                </>
              ) : (
                <>
                  <View style={styles.progressTrack}>
                    <View
                      style={[
                        styles.progressFill,
                        { width: `${(elapsed / pointMaxMs) * 100}%` },
                      ]}
                    />
                  </View>
                  <Fact label="Durée" value={`${Math.round(elapsed / 1000)} s / ${pointMaxMs / 1000} s`} />
                  <Fact label="Positions retenues" value={`${averaged?.sampleCount ?? 0}${averaged?.rejectedCount ? ` (${averaged.rejectedCount} écartée(s) > ${settings.accuracyAcceptableM} m)` : ''}`} />
                  <Fact label="Précision (médiane)" value={fmtM(averaged?.accuracyM)} />
                  <Fact label="Dispersion" value={fmtM(averaged?.spreadM)} />
                  {phase === 'recording' ? (
                    <PrimaryButton
                      title={
                        sampledMs < pointMinMs
                          ? `Mesure… ${Math.max(Math.ceil((pointMinMs - sampledMs) / 1000), 1)} s`
                          : 'Terminer la mesure'
                      }
                      disabled={sampledMs < pointMinMs}
                      onPress={finishPoint}
                    />
                  ) : null}
                </>
              )}
            </View>
          ) : mode === 'drawn_contour' ? (
            /* Contour drawn over the imagery */
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Contour dessiné sur la carte</Text>
              {phase === 'ready' ? (
                <>
                  <Text style={styles.body}>
                    Sur le fond satellite, touchez chaque angle de la parcelle dans l’ordre, ou placez la croix
                    au centre de la carte et touchez « Ajouter à la croix ». Le responsable de site vérifiera le
                    tracé, qui n’a pas de précision GPS.
                  </Text>
                  <PrimaryButton title="Commencer le dessin" onPress={() => void startRecording()} />
                </>
              ) : (
                <>
                  <Fact label="Sommets" value={`${vertices.length} (minimum ${MIN_POLYGON_VERTICES})`} />
                  <Fact label="Périmètre provisoire" value={fmtM(pathLengthM(ring, vertices.length >= 3))} />
                  <Fact label="Surface provisoire" value={formatHa(liveArea)} />
                  {phase === 'recording' ? (
                    <>
                      <View style={styles.rowWrap}>
                        <SecondaryButton
                          title="Ajouter à la croix"
                          onPress={() => center && addVertexAt(center)}
                          disabled={!center}
                          style={styles.flex}
                        />
                        <SecondaryButton
                          title="Retirer le dernier"
                          onPress={() => {
                            setSelectedVertex(null);
                            setVertices((v) => v.slice(0, -1));
                          }}
                          disabled={vertices.length === 0}
                          style={styles.flex}
                        />
                      </View>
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
          ) : (
            /* Contour capture */
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Contour en marchant</Text>
              {phase === 'ready' ? (
                <>
                  <Text style={styles.body}>
                    Placez-vous à un coin de la parcelle, puis faites-en le tour dans un seul sens. Gardez
                    l’écran allumé et l’application ouverte pendant le parcours.
                  </Text>
                  <Text style={styles.label}>1. Comment créer les points ?</Text>
                  <View style={styles.rowWrap}>
                    <Toggle label="Automatique" active={autoVertices} onPress={() => setAutoVertices(true)} />
                    <Toggle label="Manuel (au toucher)" active={!autoVertices} onPress={() => setAutoVertices(false)} />
                  </View>
                  {autoVertices ? (
                    <>
                      <Text style={styles.label}>2. Un point automatique…</Text>
                      <View style={styles.rowWrap}>
                        <Toggle
                          label="Selon la distance"
                          active={autoKind === 'distance'}
                          onPress={() => setAutoKind('distance')}
                        />
                        <Toggle label="Selon le temps" active={autoKind === 'time'} onPress={() => setAutoKind('time')} />
                      </View>
                      <Text style={styles.label}>
                        {autoKind === 'distance' ? '3. Tous les combien de mètres ?' : '3. Toutes les combien de secondes ?'}
                      </Text>
                      <View style={styles.rowWrap}>
                        {autoKind === 'distance'
                          ? SPACINGS.map((s) => (
                              <Toggle key={s} label={`${s} m`} active={spacingM === s} onPress={() => setSpacingM(s)} />
                            ))
                          : INTERVALS_S.map((s) => (
                              <Toggle key={s} label={`${s} s`} active={intervalS === s} onPress={() => setIntervalS(s)} />
                            ))}
                      </View>
                    </>
                  ) : (
                    <Text style={styles.hint}>
                      Vous touchez « Ajouter un point » à chaque angle de la parcelle.
                    </Text>
                  )}
                  <Text style={styles.hint}>
                    De retour au point de départ, l’application propose de relier les points pour créer le polygone.
                  </Text>
                  {lockedGpsAvailable ? (
                    <>
                      <Text style={styles.label}>Écran verrouillé</Text>
                      <View style={styles.rowWrap}>
                        <Toggle label="GPS seulement écran allumé" active={!lockedGps} onPress={() => setLockedGps(false)} />
                        <Toggle label="Continuer écran verrouillé" active={lockedGps} onPress={() => setLockedGps(true)} />
                      </View>
                      {lockedGps ? (
                        <Text style={styles.hint}>
                          Une notification « Relevé de parcelle en cours » reste affichée. Le téléphone demande
                          d’autoriser la position « tout le temps ».
                        </Text>
                      ) : null}
                    </>
                  ) : null}
                  <PrimaryButton title="Démarrer le parcours" onPress={() => void startRecording()} />
                </>
              ) : (
                <>
                  {contourStartedAt != null ? (
                    <Fact label="Durée" value={formatDuration(Math.max(0, now - contourStartedAt))} />
                  ) : null}
                  <Fact label="Points" value={`${vertices.length} (minimum ${MIN_POLYGON_VERTICES})`} />
                  <Fact label="Distance parcourue" value={fmtM(pathLengthM(ring))} />
                  <Fact label="Surface provisoire" value={formatHa(liveArea)} />
                  {phase === 'recording' ? (
                    <>
                      <Text style={styles.hint}>
                        {!autoVertices
                          ? 'Touchez « Ajouter un point » à chaque angle de la parcelle.'
                          : autoPaused
                            ? 'Points automatiques en pause.'
                            : `Un point est ajouté ${
                                autoKind === 'distance' ? `tous les ${spacingM} m` : `toutes les ${intervalS} s`
                              } si la précision est de ${settings.accuracyAcceptableM} m ou mieux. Vous pouvez aussi ajouter un point aux angles.`}
                      </Text>
                      {autoVertices ? (
                        <SecondaryButton
                          title={autoPaused ? 'Reprendre les points automatiques' : 'Mettre en pause'}
                          onPress={() => {
                            haptics.selection();
                            setAutoPaused((p) => !p);
                          }}
                        />
                      ) : null}
                      <View style={styles.rowWrap}>
                        <SecondaryButton title="Ajouter un point" onPress={addVertexHere} style={styles.flex} />
                        <SecondaryButton
                          title="Retirer le dernier"
                          onPress={() => setVertices((v) => v.slice(0, -1))}
                          disabled={vertices.length === 0}
                          style={styles.flex}
                        />
                      </View>
                      <SecondaryButton title={`Ajouter une photo (${photoCount})`} onPress={() => void takePhoto()} />
                      {gps.state !== 'watching' ? (
                        <SecondaryButton title="Reprendre le GPS" onPress={() => void gps.start()} />
                      ) : null}
                      <PrimaryButton
                        title="Terminer : relier les points (polygone)"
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
              {isContourMode(mode) ? (
                <Fact label="Surface mesurée" value={formatHa(evaluation.areaHa, 3)} />
              ) : null}
              <Fact
                label={mode === 'point' ? 'Précision' : 'Pire précision des sommets GPS'}
                value={mode === 'drawn_contour' ? 'sans GPS' : fmtM(evaluation.accuracyM)}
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
              {mode === 'point' && pointJustification ? (
                <Fact label="Justification" value={pointJustification} />
              ) : null}
              {evaluation.issues.some((i) => i.code === 'weak_accuracy' && i.severity === 'error') && mode === 'point' ? (
                <SecondaryButton title="Justifier la précision faible" onPress={() => setWeakPrompt({ point: true })} />
              ) : null}
              <SecondaryButton title={`Ajouter une photo (${photoCount})`} onPress={() => void takePhoto()} />
              <PrimaryButton
                title={evaluation.ready ? 'Enregistrer et soumettre' : 'Enregistrer sans soumettre'}
                onPress={() => void onSave()}
                loading={saving}
                disabled={!evaluation.storable}
              />
              {isContourMode(mode) ? (
                <SecondaryButton
                  title={mode === 'drawn_contour' ? 'Continuer le dessin' : 'Continuer le parcours'}
                  onPress={() => setPhase('recording')}
                />
              ) : null}
              {isContourMode(mode) ? (
                <Text style={styles.hint}>Touchez un sommet sur la carte pour le déplacer ou le supprimer.</Text>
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
      <WeakAccuracyPrompt
        visible={weakPrompt != null}
        accuracyM={
          weakPrompt && 'fix' in weakPrompt ? weakPrompt.fix.accuracy : (averaged?.accuracyM ?? null)
        }
        acceptableM={settings.accuracyAcceptableM}
        onCancel={() => setWeakPrompt(null)}
        onConfirm={(reason) => {
          const pending = weakPrompt;
          setWeakPrompt(null);
          if (pending && 'fix' in pending) pushManualVertex(pending.fix, reason);
          else {
            setPointJustification(reason);
            setPhase('review');
          }
        }}
      />
    </AppScreen>
  );
}

function GpsStatusCard(props: {
  state: string;
  accuracy: number | null;
  accuracyOk: boolean;
  limitM: number;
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
    text = `Précision actuelle : ${fmtM(props.accuracy)}${props.accuracyOk ? '' : ` (il faut ${props.limitM} m ou mieux)`}`;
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
  label: { ...typography.presets.labelMedium, color: colors.texte, fontFamily: typography.fontFamily.bold },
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
