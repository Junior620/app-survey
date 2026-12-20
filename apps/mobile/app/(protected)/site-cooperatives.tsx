import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TextInput,
  Pressable,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { useAccessChecker, useCanActOnSite, useMyAssignment, useSiteAccess } from '../../src/data/siteAccess';
import { fetchFieldTeam } from '../../src/data/adminUsers';
import { nextSiteCooperativeCode } from '../../src/data/repositories/codesRepository';
import { agentNames, agentsOfCooperative } from '../../src/data/fieldTeamView';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import {
  ActionMenu,
  AppScreen,
  AppHeader,
  EmptyState,
  MenuButton,
  PrimaryButton,
  SemanticIcon,
  ReadOnlySiteBanner,
} from '../../src/components/common';
import { Routes } from '../../src/navigation/routes';
import { colors, radius, spacing, typography } from '../../src/theme';
import { useAuthStore } from '../../src/stores/useAuthStore';
import { useSiteContext } from '../../src/stores/useSiteContext';
import {
  archiveSiteCooperative,
  countPlanteursWithoutCooperative,
  getSiteById,
  listSiteCooperatives,
  NO_COOPERATIVE,
  saveSiteCooperative,
  type SiteCooperativeListItem,
} from '../../src/data';
import { haptics } from '../../src/utils/haptics';
import { useSmartBack } from '../../src/navigation';
import { plural } from '../../src/utils/format';

/**
 * Opened when a site is tapped: the cooperatives of the site. The agent picks the one they
 * work in; the administrator also adds, renames or removes them here.
 */
export default function SiteCooperativesScreen() {
  const router = useRouter();
  const { goBack } = useSmartBack();
  const params = useLocalSearchParams<{ siteId?: string }>();
  const { user, profile, userRole } = useAuthStore();
  const currentSiteId = useSiteContext((s) => s.currentSiteId);
  const setCurrentSiteId = useSiteContext((s) => s.setCurrentSiteId);
  const setCurrentCooperativeId = useSiteContext((s) => s.setCurrentCooperativeId);
  const siteId = params.siteId || currentSiteId || '';
  const canAct = useCanActOnSite(siteId);
  /** Assigned agent on this site: his cooperatives first, the others in consultation only. */
  const myAssignment = useMyAssignment();
  const assignedHere = myAssignment && myAssignment.siteId === siteId ? myAssignment : null;
  const checkAccess = useAccessChecker();
  const isMine = (cooperativeId: string) => checkAccess({ siteId, siteCooperativeId: cooperativeId }) === 'ok';
  const accountId = user?.id || profile?.id || 'local-account';
  const isAdmin = (userRole || profile?.role) === 'ADMIN';
  /** The administrator sees who records on each cooperative (migration 025). */
  const team = useSiteAccess((s) => s.team);
  useFocusEffect(
    useCallback(() => {
      if (isAdmin) void fetchFieldTeam().catch(() => null);
    }, [isAdmin])
  );

  const [siteName, setSiteName] = useState('');
  const [rows, setRows] = useState<SiteCooperativeListItem[]>([]);
  const [withoutCoop, setWithoutCoop] = useState(0);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  /** Code of the next new cooperative (COOP1, COOP2…): given automatically, never typed. */
  const [nextCode, setNextCode] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const menuItems = [
    ...(isAdmin
      ? [
          {
            key: 'sectors',
            label: 'Secteurs du site',
            hint: 'Ajouter, renommer ; voir les agents de chaque secteur',
            icon: 'map' as const,
            onPress: () => router.push({ pathname: Routes.secteurs, params: { siteId } } as never),
          },
          {
            key: 'users',
            label: 'Affecter les agents',
            hint: 'Secteur, agent chef ou coopératives de chaque agent',
            icon: 'profile' as const,
            onPress: () => router.push('/(protected)/(admin)/users' as never),
          },
        ]
      : []),
    ...(assignedHere?.isChef
      ? [
          {
            key: 'team',
            label: 'Mon équipe',
            hint: 'Avancement des agents de votre secteur',
            icon: 'profile' as const,
            onPress: () => router.push({ pathname: Routes.equipe } as never),
          },
        ]
      : []),
    {
      key: 'add-infra',
      label: 'Ajouter une infrastructure',
      hint: 'Point d’eau, école, centre de santé, magasin, coopérative…',
      icon: 'building' as const,
      onPress: () => router.push({ pathname: Routes.mapFeatureForm, params: { siteId } } as never),
    },
    {
      key: 'add-training',
      label: 'Ajouter une formation',
      hint: 'Vous choisirez ensuite la coopérative où elle a lieu',
      icon: 'school' as const,
      onPress: () =>
        router.push({ pathname: Routes.formations, params: { siteId, create: '1', askCoop: '1' } } as never),
    },
    {
      key: 'list-infra',
      label: 'Voir les infrastructures',
      icon: 'map' as const,
      onPress: () => router.push({ pathname: Routes.infrastructures, params: { siteId } } as never),
    },
    {
      key: 'list-training',
      label: 'Voir les formations',
      icon: 'calendar' as const,
      onPress: () => router.push({ pathname: Routes.formations, params: { siteId } } as never),
    },
  ];

  const load = useCallback(async () => {
    if (!siteId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      // Same site: the cooperative chosen earlier is kept until another one is opened.
      await setCurrentSiteId(siteId);
      const [site, list, orphans] = await Promise.all([
        getSiteById(accountId, siteId),
        listSiteCooperatives(siteId),
        countPlanteursWithoutCooperative(siteId),
      ]);
      setSiteName(site?.name ?? '');
      setRows(list);
      setWithoutCoop(orphans);
      setNextCode(await nextSiteCooperativeCode(siteId).catch(() => ''));
    } catch (e: unknown) {
      Alert.alert('Erreur', e instanceof Error ? e.message : 'Chargement impossible.');
    } finally {
      setLoading(false);
    }
  }, [accountId, siteId, setCurrentSiteId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const open = async (cooperativeId: string) => {
    haptics.selection();
    await setCurrentCooperativeId(cooperativeId);
    // A cooperative opens on its planters; the site dashboard stays in the ☰ menu.
    router.push({ pathname: Routes.cooperativePlanteurs, params: { siteId } } as never);
  };

  const resetForm = () => {
    setName('');
    setCode('');
    setEditingId(null);
  };

  const startEdit = (item: SiteCooperativeListItem) => {
    haptics.selection();
    setEditingId(item.id);
    setName(item.name);
    setCode(item.code);
  };

  const onSubmit = async () => {
    if (!name.trim()) {
      Alert.alert('Nom requis', 'Indiquez le nom de la coopérative.');
      return;
    }
    setSaving(true);
    try {
      await saveSiteCooperative(accountId, {
        id: editingId,
        siteId,
        name,
        code: editingId ? code : await nextSiteCooperativeCode(siteId),
      });
      haptics.notificationSuccess();
      resetForm();
      await load();
    } catch (e: unknown) {
      haptics.notificationError();
      Alert.alert('Enregistrement impossible', e instanceof Error ? e.message : 'Échec');
    } finally {
      setSaving(false);
    }
  };

  const onArchive = (item: SiteCooperativeListItem) => {
    Alert.alert('Retirer la coopérative', `Retirer « ${item.name} » de ce site ?`, [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Retirer',
        style: 'destructive',
        onPress: async () => {
          try {
            await archiveSiteCooperative(accountId, item.id);
            if (editingId === item.id) resetForm();
            await load();
          } catch (e: unknown) {
            Alert.alert('Impossible', e instanceof Error ? e.message : 'Échec');
          }
        },
      },
    ]);
  };

  const header = (
    <View>
      {isAdmin ? (
        <View style={styles.form}>
          <Text style={styles.section}>
            {editingId ? 'Modifier la coopérative' : 'Ajouter une coopérative'}
          </Text>
          <TextInput
            style={styles.input}
            placeholder="Nom de la coopérative"
            value={name}
            onChangeText={setName}
            placeholderTextColor={colors.horsLigne}
          />
          {editingId ? (
            <TextInput
              style={styles.input}
              placeholder="Code (optionnel)"
              value={code}
              onChangeText={setCode}
              autoCapitalize="characters"
              placeholderTextColor={colors.horsLigne}
            />
          ) : (
            <>
              <TextInput style={[styles.input, styles.inputLocked]} value={nextCode} editable={false} accessibilityLabel="Code" />
              <Text style={styles.autoCode}>Code donné automatiquement.</Text>
            </>
          )}
          <PrimaryButton
            title={editingId ? 'Enregistrer' : 'Ajouter la coopérative'}
            onPress={() => void onSubmit()}
            loading={saving}
            disabled={saving}
          />
          {editingId ? (
            <Pressable onPress={resetForm} style={styles.cancelEdit}>
              <Text style={styles.cancelText}>Annuler la modification</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      <Text style={styles.section}>Choisissez la coopérative</Text>
    </View>
  );

  const footer =
    withoutCoop > 0 ? (
      <Pressable
        style={[styles.card, styles.cardMuted]}
        onPress={() => void open(NO_COOPERATIVE)}
        accessibilityRole="button"
      >
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Sans coopérative</Text>
          <Text style={styles.meta}>
            {plural(withoutCoop, 'planteur enregistré', 'planteurs enregistrés')} avant les coopératives. Ouvrez leur fiche pour choisir leur coopérative.
          </Text>
        </View>
        <SemanticIcon name="next" size={20} color={colors.texteSecondaire} />
      </Pressable>
    ) : null;

  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader
        title={siteName || 'Site'}
        subtitle="Coopératives du site"
        onBack={() => void goBack()}
        rightActions={siteId && canAct ? <MenuButton onPress={() => setMenuOpen(true)} label="Menu du site" /> : undefined}
      />
      <ActionMenu
        visible={menuOpen}
        title={siteName ? `Site ${siteName}` : 'Site'}
        items={menuItems}
        onClose={() => setMenuOpen(false)}
      />
      {!canAct ? (
        <View style={{ paddingHorizontal: spacing.m, paddingTop: spacing.s }}>
          <ReadOnlySiteBanner />
        </View>
      ) : null}
      {loading ? (
        <ActivityIndicator color={colors.vert} style={{ marginTop: spacing.xl }} />
      ) : (
        <FlatList
          contentContainerStyle={styles.body}
          data={assignedHere ? [...rows].sort((a, b) => Number(isMine(b.id)) - Number(isMine(a.id))) : rows}
          keyExtractor={(i) => i.id}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={header}
          ListFooterComponent={footer}
          ListEmptyComponent={
            withoutCoop > 0 ? null : (
              <EmptyState
                semanticIcon="building"
                title="Aucune coopérative"
                description={
                  isAdmin
                    ? 'Ajoutez les coopératives de ce site ci-dessus.'
                    : 'L’administrateur n’a pas encore ajouté de coopérative dans ce site.'
                }
              />
            )
          }
          renderItem={({ item }) => (
            <View style={[styles.card, editingId === item.id && styles.cardEditing]}>
              <Pressable
                style={{ flex: 1 }}
                onPress={() => void open(item.id)}
                accessibilityRole="button"
                accessibilityLabel={`Ouvrir ${item.name}`}
              >
                <Text style={styles.title}>
                  {item.code ? `${item.code} — ${item.name}` : item.name}
                </Text>
                <Text style={styles.meta}>{plural(item.planteurCount, 'planteur')}</Text>
                {isAdmin && team ? (
                  <Text
                    style={[styles.access, agentsOfCooperative(team, siteId, item.id).length === 0 && styles.accessNone]}
                    numberOfLines={2}
                  >
                    Agents : {agentNames(agentsOfCooperative(team, siteId, item.id))}
                  </Text>
                ) : null}
                {assignedHere ? (
                  isMine(item.id) ? (
                    <Text style={[styles.access, styles.accessMine]}>
                      {assignedHere.isChef ? 'Votre secteur (agent chef)' : 'Votre coopérative'}
                    </Text>
                  ) : (
                    <Text style={styles.access}>Consultation seule</Text>
                  )
                ) : null}
              </Pressable>
              {isAdmin ? (
                <>
                  <Pressable onPress={() => startEdit(item)} accessibilityLabel="Modifier" style={styles.iconBtn}>
                    <SemanticIcon name="edit" size={18} color={colors.vert} />
                  </Pressable>
                  <Pressable onPress={() => onArchive(item)} accessibilityLabel="Retirer" style={styles.iconBtn}>
                    <SemanticIcon name="folder" size={18} color={colors.texteSecondaire} />
                  </Pressable>
                </>
              ) : (
                <SemanticIcon name="next" size={20} color={colors.texteSecondaire} />
              )}
            </View>
          )}
        />
      )}
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  body: { padding: spacing.m, paddingBottom: spacing.xxl },
  access: { ...typography.presets.labelSmall, color: colors.texteSecondaire, marginTop: 2 },
  accessMine: { color: colors.vertFonce, fontFamily: typography.fontFamily.semibold },
  accessNone: { color: colors.attentionFonce },
  form: { marginBottom: spacing.m },
  section: {
    ...typography.presets.labelLarge,
    fontFamily: typography.fontFamily.bold,
    marginBottom: spacing.xs,
    color: colors.texte,
  },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.bordure,
    borderRadius: radius.m,
    backgroundColor: colors.blanc,
    paddingHorizontal: spacing.s,
    marginBottom: spacing.s,
    ...typography.presets.bodyMedium,
    color: colors.texte,
  },
  inputLocked: { backgroundColor: colors.fond, color: colors.texteSecondaire },
  autoCode: { ...typography.presets.bodySmall, color: colors.texteSecondaire, marginTop: -spacing.xs, marginBottom: spacing.s },
  cancelEdit: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  cancelText: {
    ...typography.presets.labelLarge,
    color: colors.vert,
    fontFamily: typography.fontFamily.semibold,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.blanc,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.bordure,
    padding: spacing.m,
    marginBottom: spacing.s,
    minHeight: 64,
  },
  cardMuted: { backgroundColor: colors.fond, borderStyle: 'dashed' },
  cardEditing: { borderColor: colors.vert },
  title: {
    ...typography.presets.labelLarge,
    fontFamily: typography.fontFamily.bold,
    color: colors.texte,
  },
  meta: { ...typography.presets.bodySmall, color: colors.texteSecondaire },
  iconBtn: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});
