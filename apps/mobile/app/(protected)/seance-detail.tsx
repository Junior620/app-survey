import React, { useCallback, useState } from 'react';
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
  TertiaryButton,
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
  getAttendanceSummary,
  getSeance,
  listParticipations,
  listPlanteursForSiteNotInSeance,
  removeParticipant,
  updateSeance,
  type ParticipationRow,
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
  const [participants, setParticipants] = useState<ParticipationRow[]>([]);
  const [candidates, setCandidates] = useState<
    { id: string; code: string; nom: string; prenoms: string }[]
  >([]);
  const [photos, setPhotos] = useState<AttachmentRow[]>([]);
  const [summary, setSummary] = useState({
    total: 0,
    present: 0,
    absent: 0,
    excused: 0,
    notMarked: 0,
  });
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [editingMeta, setEditingMeta] = useState(false);
  const [editLieu, setEditLieu] = useState('');
  const [editStartsAt, setEditStartsAt] = useState('');

  const load = useCallback(async () => {
    if (!seanceId || !siteId) return;
    setLoading(true);
    try {
      const s = await getSeance(accountId, seanceId);
      setSeance(s);
      setEditLieu(s?.lieu || '');
      setEditStartsAt(s?.starts_at || '');
      setParticipants(sortByPlanterName(await listParticipations(accountId, seanceId)));
      setCandidates(sortByPlanterName(await listPlanteursForSiteNotInSeance(accountId, siteId, seanceId)));
      setSummary(await getAttendanceSummary(accountId, seanceId));
      setPhotos(await listAttachmentsForEntity(accountId, 'seance', seanceId, role));
    } finally {
      setLoading(false);
    }
  }, [accountId, role, seanceId, siteId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  /** How many planters the pointage shows: 20 at a time, so « Présents » stays close. */
  const [shownCount, setShownCount] = useState(20);
  const filteredCandidates = candidates.filter((c) => {
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return (
      c.code.toLowerCase().includes(q) ||
      c.nom.toLowerCase().includes(q) ||
      c.prenoms.toLowerCase().includes(q)
    );
  });

  /** Pointage: selecting a planter is enough, they are counted present. */
  const onAdd = async (planteurId: string) => {
    const res = await addParticipant(accountId, seanceId!, planteurId, agentId);
    if (!res.ok) {
      Alert.alert('Déjà pointé', 'Ce planteur est déjà marqué présent à cette séance.');
      return;
    }
    haptics.selection();
    await load();
  };

  const onRemove = (p: ParticipationRow) => {
    Alert.alert('Retirer', `Retirer ${p.prenoms} ${p.nom} des présents ?`, [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Retirer',
        style: 'destructive',
        onPress: async () => {
          await removeParticipant(accountId, p.id, agentId);
          haptics.selection();
          await load();
        },
      },
    ]);
  };

  const canAct = useCanActOnSite(siteId);
  /** Closed, or on a site the agent is not assigned to: attendance and photos are read-only. */
  const closed = seance?.status === 'closed' || !canAct;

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
    Alert.alert(
      'Enregistrer la formation',
      'Enregistrer la formation ? Ensuite, on ne pourra plus ajouter de présents ni de photos.',
      [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Enregistrer',
        onPress: async () => {
          await closeSeance(accountId, seanceId!, null);
          haptics.notificationSuccess();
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
      <KeyboardAwareScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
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
                {plural(summary.present, 'planteur présent', 'planteurs présents')} sur {summary.present + candidates.length}
              </Text>
              <Text style={styles.hint}>
                {seance?.status === 'closed'
                  ? 'Séance clôturée.'
                  : canAct
                    ? 'Touchez un planteur pour le marquer présent.'
                    : 'Consultation seule.'}
              </Text>
              {seance?.lieu ? <Text style={styles.hint}>Lieu : {seance.lieu}</Text> : null}
              {seance?.starts_at ? (
                <Text style={styles.hint}>
                  Début : {new Date(seance.starts_at).toLocaleString('fr-FR')}
                </Text>
              ) : null}
            </View>

            {!closed ? (
              <>
                <Text style={styles.section}>Pointage</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Rechercher un planteur du site"
                  value={query}
                  onChangeText={(text) => {
                    setQuery(text);
                    setShownCount(20);
                  }}
                  placeholderTextColor={colors.horsLigne}
                />
                <Text style={styles.hint}>
                  {plural(candidates.length, 'planteur')} de la coopérative pas encore pointé{candidates.length > 1 ? 's' : ''}
                  {query.trim() ? ` · ${plural(filteredCandidates.length, 'résultat')}` : ''}
                </Text>
                {filteredCandidates.slice(0, shownCount).map((c) => (
                  <Pressable
                    key={c.id}
                    style={styles.candidate}
                    onPress={() => onAdd(c.id)}
                    accessibilityRole="button"
                    accessibilityLabel={`Marquer ${c.prenoms} ${c.nom} présent`}
                  >
                    <Text style={styles.candidateText}>
                      {c.prenoms} {c.nom} ({c.code})
                    </Text>
                    <SemanticIcon name="add" size={18} color={colors.vert} />
                  </Pressable>
                ))}
                {filteredCandidates.length > shownCount ? (
                  <TertiaryButton
                    title={`Afficher ${Math.min(20, filteredCandidates.length - shownCount)} de plus (${plural(filteredCandidates.length - shownCount, 'autre', 'autres')})`}
                    icon="expand"
                    onPress={() => setShownCount((n) => n + 20)}
                  />
                ) : null}
              </>
            ) : null}

            <Text style={styles.section}>Présents ({participants.length})</Text>
            {participants.length === 0 ? (
              <EmptyState
                semanticIcon="producer"
                title="Aucun présent"
                description="Touchez les planteurs présents dans la liste ci-dessus."
              />
            ) : (
              participants.map((p) => (
                <View key={p.id} style={[styles.partCard, styles.partRow]}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.partName}>
                      {p.prenoms} {p.nom}
                    </Text>
                    <Text style={styles.meta}>{p.code} · Présent</Text>
                  </View>
                  {!closed ? (
                    <Pressable
                      onPress={() => onRemove(p)}
                      style={styles.removeBtn}
                      accessibilityRole="button"
                      accessibilityLabel={`Retirer ${p.prenoms} ${p.nom}`}
                    >
                      <Text style={styles.removeText}>Retirer</Text>
                    </Pressable>
                  ) : null}
                </View>
              ))
            )}

            {!closed || photos.length > 0 ? (
              <Text style={styles.section}>{closed ? 'Photos' : 'Photos (facultatif)'}</Text>
            ) : null}
            {closed ? null : (
              <Text style={styles.hint}>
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
          </>
        )}
      </KeyboardAwareScrollView>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  body: { padding: spacing.m, paddingBottom: spacing.xxl },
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
  candidate: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.s,
    backgroundColor: colors.blanc,
    borderRadius: radius.s,
    borderWidth: 1,
    borderColor: colors.bordure,
    marginBottom: spacing.xs,
    minHeight: 48,
  },
  candidateText: {
    ...typography.presets.labelMedium,
    color: colors.texte,
    flex: 1,
  },
  partCard: {
    backgroundColor: colors.blanc,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.bordure,
    padding: spacing.m,
    marginBottom: spacing.s,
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
  partRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.s },
  removeBtn: { minHeight: 44, minWidth: 44, justifyContent: 'center', paddingHorizontal: spacing.s },
  removeText: {
    ...typography.presets.labelLarge,
    color: colors.erreur,
    fontFamily: typography.fontFamily.bold,
  },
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
