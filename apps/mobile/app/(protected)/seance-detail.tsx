import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TextInput,
  Alert,
  ActivityIndicator,
  Pressable,
  Image,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useCanActOnSite } from '../../src/data/siteAccess';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import {
  AppScreen,
  AppHeader,
  EmptyState,
  PrimaryButton,
  KeyboardAwareScrollView,
  SemanticIcon,
  IconNote,
  ReadOnlySiteBanner,
} from '../../src/components/common';
import { DemoModeBanner } from '../../src/components/agent';
import { colors, radius, spacing, typography } from '../../src/theme';
import { useAuthStore } from '../../src/stores/useAuthStore';
import { useDemoModeStore } from '../../src/stores/useDemoModeStore';
import type { AppRole } from '@appsurvey/shared';
import { useTranslation } from 'react-i18next';
import {
  addParticipant,
  closeSeance,
  getSeance,
  listParticipations,
  listPlanteursForSiteNotInSeance,
  removeParticipant,
  updateSeance,
  type SeanceRow,
} from '../../src/data/repositories/formationsRepository';
import {
  absolutePathFor,
  listAttachmentsForEntity,
  saveAttachmentFromUri,
  type AttachmentRow,
} from '../../src/data/repositories/attachmentsRepository';
import { useSmartBack } from '../../src/navigation';
import { haptics } from '../../src/utils/haptics';
import { sortByPlanterName } from '../../src/utils/planterSort';
import { plural } from '../../src/utils/format';

/** Planters drawn at a time in the pointage list, more while scrolling. */
const ROSTER_STEP = 40;

type RosterRow = { planteurId: string; code: string; nom: string; prenoms: string };

/**
 * One planter of the pointage. Drawn again only when its own tick changes, so ticking one
 * planter does not redraw the hundreds of others.
 */
const RosterItem = React.memo(function RosterItem({
  row,
  participationId,
  closed,
  onAdd,
  onRemove,
}: {
  row: RosterRow;
  participationId: string | null;
  closed: boolean;
  onAdd: (planteurId: string) => void;
  onRemove: (planteurId: string, participationId: string) => void;
}) {
  const present = participationId != null;
  return (
    <View style={[styles.rosterRow, present && styles.rosterRowOn]}>
      <Pressable
        style={styles.rosterMain}
        onPress={() => onAdd(row.planteurId)}
        disabled={present || closed}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: present, disabled: closed }}
        accessibilityLabel={`${row.prenoms} ${row.nom}, ${present ? 'présent' : 'pas encore pointé'}`}
      >
        <View style={[styles.tick, present && styles.tickOn]}>
          {present ? <SemanticIcon name="check" size={18} color={colors.blanc} /> : null}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.partName} numberOfLines={2}>
            {row.prenoms} {row.nom}
          </Text>
          <Text style={styles.meta}>
            {row.code}
            {present ? ' · Présent' : ''}
          </Text>
        </View>
      </Pressable>
      {present && !closed ? (
        <Pressable
          onPress={() => onRemove(row.planteurId, participationId)}
          style={styles.undoBtn}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`Annuler la présence de ${row.prenoms} ${row.nom}`}
        >
          <SemanticIcon name="close" size={16} color={colors.texteSecondaire} />
          <Text style={styles.undoText} numberOfLines={1}>
            Annuler
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
});

export default function SeanceDetailScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { goBack } = useSmartBack();
  const { seanceId, siteId } = useLocalSearchParams<{ seanceId: string; siteId: string }>();
  const { user, profile, userRole } = useAuthStore();
  const demoEnabled = useDemoModeStore((s) => s.enabled);
  const accountId = user?.id || profile?.id || 'local-account';
  const agentId = accountId;
  const role = (userRole || profile?.role || 'AGENT_TERRAIN') as AppRole;
  /** Field agents must capture live photos; gallery import is admin-only. */
  const canImportFromGallery = role === 'ADMIN';

  const [seance, setSeance] = useState<SeanceRow | null>(null);
  /** Every planter of the pointage, sorted once per load (not on each tick). */
  const [roster, setRoster] = useState<RosterRow[]>([]);
  /** Planter → their participation id when present ('pending' while it is being saved). */
  const [presence, setPresence] = useState<Record<string, string>>({});
  const [photos, setPhotos] = useState<AttachmentRow[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  /** True once the screen has been shown: later refreshes keep it on screen. */
  const loadedRef = useRef(false);
  const [editingMeta, setEditingMeta] = useState(false);
  const [editLieu, setEditLieu] = useState('');
  const [editStartsAt, setEditStartsAt] = useState('');

  const load = useCallback(async () => {
    if (!seanceId || !siteId) return;
    // Spinner only the first time: after an action the screen stays shown while it refreshes.
    if (!loadedRef.current) setLoading(true);
    try {
      // Read together, then shown at once (no half-updated screen).
      const [s, present, notYet, pics] = await Promise.all([
        getSeance(accountId, seanceId),
        listParticipations(accountId, seanceId),
        listPlanteursForSiteNotInSeance(accountId, siteId, seanceId),
        listAttachmentsForEntity(accountId, 'seance', seanceId, role),
      ]);
      setSeance(s);
      setEditLieu(s?.lieu || '');
      setEditStartsAt(s?.starts_at || '');
      setRoster(
        sortByPlanterName([
          ...present.map((p) => ({ planteurId: p.planteur_id, code: p.code, nom: p.nom, prenoms: p.prenoms })),
          ...notYet.map((c) => ({ planteurId: c.id, code: c.code, nom: c.nom, prenoms: c.prenoms })),
        ])
      );
      setPresence(Object.fromEntries(present.map((p) => [p.planteur_id, p.id])));
      setPhotos(pics);
    } finally {
      loadedRef.current = true;
      setLoading(false);
    }
  }, [accountId, role, seanceId, siteId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const canAct = useCanActOnSite(siteId);
  /** Closed, or on a site the agent is not assigned to: attendance and photos are read-only. */
  const closed = seance?.status === 'closed' || !canAct;

  /**
   * One list for the pointage: every planter of the cooperative, in name order, no pages:
   * rows are added 40 at a time while the agent scrolls down, so 900 planters stay fast.
   * Touching a planter ticks them present on the spot (the row does not move); the small
   * « Annuler » next to the tick takes it back after a wrong touch.
   */
  const [visibleCount, setVisibleCount] = useState(ROSTER_STEP);
  const [rosterFilter, setRosterFilter] = useState<'all' | 'present' | 'absent'>('all');
  /** Planters whose tick is being saved: a second touch waits. */
  const busyRef = useRef<Set<string>>(new Set());
  const q = query.trim().toLowerCase();
  const filteredRoster = useMemo(
    () =>
      roster.filter((row) => {
        const present = presence[row.planteurId] != null;
        if (rosterFilter === 'present' && !present) return false;
        if (rosterFilter === 'absent' && present) return false;
        if (!q) return true;
        return row.code.toLowerCase().includes(q) || row.nom.toLowerCase().includes(q) || row.prenoms.toLowerCase().includes(q);
      }),
    [roster, presence, rosterFilter, q]
  );
  const listed = closed ? filteredRoster.filter((row) => presence[row.planteurId] != null) : filteredRoster;
  const rosterShown = listed.slice(0, visibleCount);
  /** Near the bottom of the screen: draw the next planters. */
  const onScrollRoster = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
    if (layoutMeasurement.height + contentOffset.y >= contentSize.height - 800 && visibleCount < listed.length) {
      setVisibleCount((n) => n + ROSTER_STEP);
    }
  };
  const presentCount = useMemo(() => roster.filter((row) => presence[row.planteurId] != null).length, [roster, presence]);

  const setPresent = (planteurId: string, participationId: string | null) =>
    setPresence((prev) => {
      const next = { ...prev };
      if (participationId) next[planteurId] = participationId;
      else delete next[planteurId];
      return next;
    });

  /**
   * Pointage: the tick shows at once, then is saved. Only this planter changes: no reload
   * of the whole list (that reload and re-sorting 900 names made each tick slow).
   */
  const onAdd = useCallback(
    async (planteurId: string) => {
      if (busyRef.current.has(planteurId) || !seanceId) return;
      busyRef.current.add(planteurId);
      haptics.selection();
      setPresent(planteurId, 'pending');
      try {
        const res = await addParticipant(accountId, seanceId, planteurId, agentId);
        setPresent(planteurId, res.participationId);
      } catch (e: unknown) {
        setPresent(planteurId, null);
        Alert.alert('Erreur', e instanceof Error ? e.message : 'Présence non enregistrée, réessayez.');
      } finally {
        busyRef.current.delete(planteurId);
      }
    },
    [accountId, agentId, seanceId]
  );

  /** Takes back a tick put by mistake, without a confirmation window. */
  const onRemove = useCallback(
    async (planteurId: string, participationId: string) => {
      if (busyRef.current.has(planteurId) || participationId === 'pending') return;
      busyRef.current.add(planteurId);
      haptics.selection();
      setPresent(planteurId, null);
      try {
        await removeParticipant(accountId, participationId, agentId);
      } catch (e: unknown) {
        setPresent(planteurId, participationId);
        Alert.alert('Erreur', e instanceof Error ? e.message : 'Réessayez.');
      } finally {
        busyRef.current.delete(planteurId);
      }
    },
    [accountId, agentId]
  );

  const takePhoto = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission refusée', 'Autorisez la caméra pour prendre une photo.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      quality: 0.7,
      exif: true,
    });
    if (result.canceled || !result.assets?.[0]) return;
    await savePhoto(result.assets[0].uri);
  };

  const pickFromLibrary = async () => {
    if (!canImportFromGallery) {
      Alert.alert(t('training.gallery'), t('training.galleryAdminOnly'));
      return;
    }
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission refusée', 'Autorisez l’accès aux photos.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      quality: 0.7,
      mediaTypes: ['images'],
    });
    if (result.canceled || !result.assets?.[0]) return;
    await savePhoto(result.assets[0].uri);
  };

  /** The photo is kept as soon as it is taken: no caption to type. */
  const savePhoto = async (uri: string) => {
    if (!seanceId) return;
    try {
      await saveAttachmentFromUri({
        accountId,
        authorId: agentId,
        entityType: 'seance',
        entityId: seanceId,
        sourceUri: uri,
        mimeType: 'image/jpeg',
        caption: null,
        accessLevel: 'standard',
        capturedAt: new Date().toISOString(),
      });
      haptics.notificationSuccess();
      await load();
    } catch (e: unknown) {
      Alert.alert('Erreur', e instanceof Error ? e.message : 'Échec enregistrement');
    }
  };

  const onClose = async () => {
    if (photos.length === 0) {
      Alert.alert('Photo obligatoire', 'Prenez au moins une photo de la séance avant d’enregistrer la formation.', [
        { text: 'Annuler', style: 'cancel' },
        { text: t('training.takePhoto'), onPress: () => void takePhoto() },
      ]);
      return;
    }
    Alert.alert(
      'Enregistrer la formation',
      'Enregistrer la formation ? Ensuite, on ne pourra plus ajouter de présents ni de photos.',
      [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Enregistrer',
        onPress: async () => {
          try {
            await closeSeance(accountId, seanceId!, null);
            haptics.notificationSuccess();
          } catch (e: unknown) {
            Alert.alert('Formation non enregistrée', e instanceof Error ? e.message : 'Réessayez.');
          }
          await load();
        },
      },
      ]
    );
  };

  const onSaveMeta = async () => {
    if (!seanceId || !editStartsAt.trim()) {
      Alert.alert('Date requise', 'Indiquez une date de début (ISO).');
      return;
    }
    try {
      await updateSeance(accountId, seanceId, {
        startsAt: editStartsAt.trim(),
        lieu: editLieu.trim() || null,
      });
      haptics.notificationSuccess();
      setEditingMeta(false);
      await load();
    } catch (e: unknown) {
      Alert.alert('Erreur', e instanceof Error ? e.message : 'Échec');
    }
  };

  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader
        title="Séance"
        subtitle="Présences et photos"
        onBack={goBack}
        rightActions={
          seance && seance.status !== 'closed' && canAct ? (
            <Pressable
              onPress={() => {
                haptics.selection();
                setEditingMeta((v) => !v);
              }}
              style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.s }}
              accessibilityLabel="Modifier"
            >
              <Text style={{ color: colors.vert, fontFamily: typography.fontFamily.bold }}>
                {editingMeta ? 'Fermer' : 'Modifier'}
              </Text>
            </Pressable>
          ) : null
        }
      />
      <KeyboardAwareScrollView
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        onScroll={onScrollRoster}
        scrollEventThrottle={200}
      >
        {demoEnabled ? <DemoModeBanner /> : null}
        {loading ? (
          <ActivityIndicator color={colors.vert} />
        ) : (
          <>
            {editingMeta ? (
              <View style={styles.summary}>
                <Text style={styles.summaryTitle}>Modifier la séance</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Début (ISO)"
                  value={editStartsAt}
                  onChangeText={setEditStartsAt}
                  placeholderTextColor={colors.horsLigne}
                />
                <TextInput
                  style={styles.input}
                  placeholder="Lieu"
                  value={editLieu}
                  onChangeText={setEditLieu}
                  placeholderTextColor={colors.horsLigne}
                />
                <PrimaryButton title="Enregistrer" onPress={onSaveMeta} />
              </View>
            ) : null}
            <View style={styles.summary}>
              <Text style={styles.summaryTitle}>Bilan</Text>
              <Text style={styles.summaryLine}>
                {plural(presentCount, 'planteur présent', 'planteurs présents')} sur {roster.length}
              </Text>
              <Text style={styles.hint}>
                {seance?.status === 'closed'
                  ? 'Séance clôturée.'
                  : canAct
                    ? 'Touchez un planteur pour le cocher présent. « Annuler » enlève une coche mise par erreur.'
                    : 'Consultation seule.'}
              </Text>
              {seance?.lieu ? <Text style={styles.hint}>Lieu : {seance.lieu}</Text> : null}
              {seance?.starts_at ? (
                <Text style={styles.hint}>
                  Début : {new Date(seance.starts_at).toLocaleString('fr-FR')}
                </Text>
              ) : null}
            </View>

            {!closed || photos.length > 0 ? (
              <Text style={styles.section}>{closed ? 'Photos' : 'Photo de la séance (obligatoire)'}</Text>
            ) : null}
            {closed ? null : (
              <Text style={styles.hint}>
                {photos.length === 0 ? 'Au moins une photo est demandée pour enregistrer la formation. ' : ''}
                Une photographie de groupe ne constitue pas une preuve individuelle de présence.
              </Text>
            )}
            {closed ? null : (
            <View style={styles.photoActions}>
              <PrimaryButton
                title={t('training.takePhoto')}
                onPress={takePhoto}
                style={canImportFromGallery ? styles.half : styles.full}
              />
              {canImportFromGallery ? (
                <PrimaryButton
                  title={t('training.gallery')}
                  onPress={pickFromLibrary}
                  style={styles.half}
                />
              ) : null}
            </View>
            )}

            {photos.map((ph) => (
              <View key={ph.id} style={styles.photoRow}>
                <Image
                  source={{ uri: absolutePathFor(ph.relative_path) }}
                  style={styles.thumb}
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.meta}>
                    {ph.transfer_status === 'acked' ? 'Envoyée' : 'Sur le téléphone, envoi automatique'}
                  </Text>
                </View>
              </View>
            ))}

            {!canAct ? (
              <ReadOnlySiteBanner />
            ) : seance?.status !== 'closed' ? (
              <PrimaryButton title="Enregistrer la formation" onPress={onClose} />
            ) : (
              <IconNote icon="check" tone="success" text="Formation enregistrée." />
            )}

            <Text style={styles.section}>{closed ? `Présents (${presentCount})` : 'Pointage'}</Text>
            {!closed ? (
              <View style={styles.filterRow}>
                {(
                  [
                    ['all', `Tous (${roster.length})`],
                    ['present', `Présents (${presentCount})`],
                    ['absent', `Pas encore (${roster.length - presentCount})`],
                  ] as const
                ).map(([key, label]) => (
                  <Pressable
                    key={key}
                    onPress={() => {
                      setRosterFilter(key);
                      setVisibleCount(ROSTER_STEP);
                    }}
                    style={[styles.filterChip, rosterFilter === key && styles.filterChipOn]}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: rosterFilter === key }}
                  >
                    <Text style={[styles.filterText, rosterFilter === key && styles.filterTextOn]}>{label}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
            <TextInput
              style={styles.input}
              placeholder="Rechercher un planteur (nom, code)"
              value={query}
              onChangeText={(text) => {
                setQuery(text);
                setVisibleCount(ROSTER_STEP);
              }}
              placeholderTextColor={colors.horsLigne}
            />
            {q ? <Text style={styles.hint}>{plural(filteredRoster.length, 'résultat')}</Text> : null}
            {rosterShown.length === 0 ? (
              <EmptyState
                semanticIcon="producer"
                title={closed || rosterFilter === 'present' ? 'Aucun présent' : 'Aucun planteur'}
                description={q ? `Aucun nom ni code ne contient « ${query.trim()} ».` : 'Touchez un planteur pour le cocher présent.'}
              />
            ) : (
              rosterShown.map((row) => (
                <RosterItem
                  key={row.planteurId}
                  row={row}
                  participationId={presence[row.planteurId] ?? null}
                  closed={closed}
                  onAdd={onAdd}
                  onRemove={onRemove}
                />
              ))
            )}
            {listed.length > rosterShown.length ? (
              <Text style={styles.hint}>
                Faites défiler pour voir la suite ({plural(listed.length - rosterShown.length, 'autre planteur', 'autres planteurs')}).
              </Text>
            ) : null}

            {/* Same action as above the list, so that nobody scrolls back up after the last name. */}
            {canAct && !closed && roster.length > 0 ? (
              <View style={styles.bottomSave}>
                <Text style={styles.hint}>{plural(presentCount, 'présent')} sur {roster.length}.</Text>
                <PrimaryButton title="Enregistrer la formation" onPress={onClose} />
              </View>
            ) : null}

          </>
        )}
      </KeyboardAwareScrollView>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  body: { padding: spacing.m, paddingBottom: spacing.xxl },
  bottomSave: { marginTop: spacing.l, gap: spacing.xs },
  summary: {
    backgroundColor: colors.vertClair,
    borderRadius: radius.m,
    padding: spacing.m,
    marginBottom: spacing.m,
  },
  summaryTitle: {
    ...typography.presets.labelLarge,
    fontFamily: typography.fontFamily.bold,
    color: colors.vert,
  },
  summaryLine: {
    ...typography.presets.bodySmall,
    color: colors.texte,
    marginTop: spacing.xs,
  },
  hint: {
    ...typography.presets.labelSmall,
    color: colors.texteSecondaire,
    marginTop: spacing.xs,
    marginBottom: spacing.s,
  },
  section: {
    ...typography.presets.titleSmall,
    fontFamily: typography.fontFamily.bold,
    marginTop: spacing.m,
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
  partName: {
    ...typography.presets.labelLarge,
    fontFamily: typography.fontFamily.bold,
    color: colors.texte,
  },
  meta: {
    ...typography.presets.bodySmall,
    color: colors.texteSecondaire,
  },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginBottom: spacing.s },
  filterChip: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: spacing.m,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.bordure,
    backgroundColor: colors.blanc,
  },
  filterChipOn: { backgroundColor: colors.vert, borderColor: colors.vert },
  filterText: { ...typography.presets.labelLarge, color: colors.texte },
  filterTextOn: { color: colors.blanc, fontFamily: typography.fontFamily.bold },
  rosterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.blanc,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.bordure,
    marginBottom: spacing.xs,
    minHeight: 60,
  },
  rosterRowOn: { borderColor: colors.vert, backgroundColor: colors.vertClair },
  rosterMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.s, padding: spacing.s },
  tick: {
    width: 28,
    height: 28,
    borderRadius: radius.full,
    borderWidth: 2,
    borderColor: colors.bordure,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.blanc,
  },
  tickOn: { backgroundColor: colors.vert, borderColor: colors.vert },
  undoBtn: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
    minHeight: 44,
    paddingHorizontal: spacing.s,
    marginRight: spacing.xs,
  },
  undoText: { ...typography.presets.labelMedium, color: colors.texteSecondaire },
  photoActions: { flexDirection: 'row', gap: spacing.s, marginBottom: spacing.s },
  half: { flex: 1 },
  full: { flex: 1, alignSelf: 'stretch' },
  previewBox: { marginBottom: spacing.m },
  preview: {
    width: '100%',
    height: 200,
    borderRadius: radius.m,
    marginBottom: spacing.s,
    backgroundColor: colors.surface2,
  },
  retake: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  retakeText: {
    ...typography.presets.labelLarge,
    color: colors.vert,
    fontFamily: typography.fontFamily.semibold,
  },
  photoRow: {
    flexDirection: 'row',
    gap: spacing.s,
    marginBottom: spacing.s,
    alignItems: 'center',
  },
  thumb: {
    width: 56,
    height: 56,
    borderRadius: radius.s,
    backgroundColor: colors.surface2,
  },
});
