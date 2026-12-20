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
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import { AppScreen, AppHeader, EmptyState, PrimaryButton, SemanticIcon } from '../../src/components/common';
import { DemoModeBanner } from '../../src/components/agent';
import { colors, radius, spacing, typography } from '../../src/theme';
import { useAuthStore } from '../../src/stores/useAuthStore';
import { useDemoModeStore } from '../../src/stores/useDemoModeStore';
import {
  archiveSecteur,
  createSecteur,
  ensureDemoSeed,
  listSecteursForSite,
  updateSecteur,
  type SecteurListItem,
} from '../../src/data';
import { haptics } from '../../src/utils/haptics';
import { useSiteAccess } from '../../src/data/siteAccess';
import { fetchFieldTeam } from '../../src/data/adminUsers';
import { agentNames, agentsOfSector } from '../../src/data/fieldTeamView';
import { useSmartBack } from '../../src/navigation';
import { nextSecteurCode } from '../../src/data/repositories/codesRepository';
import { plural, statusLabel } from '../../src/utils/format';

export default function SecteursScreen() {
  const router = useRouter();
  const { goBack } = useSmartBack();
  const { siteId } = useLocalSearchParams<{ siteId: string }>();
  const { user, profile } = useAuthStore();
  const demoEnabled = useDemoModeStore((s) => s.enabled);
  const accountId = user?.id || profile?.id || 'local-account';

  const [rows, setRows] = useState<SecteurListItem[]>([]);
  const [code, setCode] = useState('');
  /** Code of the next new sector (S1, S2…): given automatically, never typed. */
  const [nextCode, setNextCode] = useState('');
  const [name, setName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  /** Agents of each sector (migration 025), refreshed from the server when online. */
  const team = useSiteAccess((s) => s.team);

  const load = useCallback(async () => {
    if (!siteId) return;
    setLoading(true);
    try {
      if (demoEnabled) await ensureDemoSeed(accountId);
      setRows(await listSecteursForSite(accountId, siteId));
      setNextCode(await nextSecteurCode(siteId).catch(() => ''));
    } finally {
      setLoading(false);
    }
  }, [accountId, demoEnabled, siteId]);

  useFocusEffect(
    useCallback(() => {
      load();
      void fetchFieldTeam().catch(() => null);
    }, [load])
  );

  const resetForm = () => {
    setCode('');
    setName('');
    setEditingId(null);
  };

  const startEdit = (item: SecteurListItem) => {
    haptics.selection();
    setEditingId(item.id);
    setCode(item.code);
    setName(item.name);
  };

  const onSubmit = async () => {
    if (!siteId || !name.trim() || (editingId && !code.trim())) {
      Alert.alert('Champs requis', editingId ? 'Indiquez un code et un nom.' : 'Indiquez le nom du secteur.');
      return;
    }
    try {
      if (editingId) {
        await updateSecteur(accountId, editingId, { code, name });
        haptics.notificationSuccess();
        resetForm();
      } else {
        await createSecteur(accountId, siteId, { code: await nextSecteurCode(siteId), name });
        haptics.notificationSuccess();
        setCode('');
        setName('');
      }
      await load();
    } catch (e: unknown) {
      Alert.alert('Erreur', e instanceof Error ? e.message : 'Échec');
    }
  };

  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader title="Secteurs" subtitle="Sectorisation opérationnelle" onBack={() => void goBack()} />
      <View style={styles.body}>
        {demoEnabled ? <DemoModeBanner /> : null}

        <Text style={styles.section}>
          {editingId ? 'Modifier le secteur' : 'Nouveau secteur'}
        </Text>
        {editingId ? (
          <TextInput
            style={styles.input}
            placeholder="Code"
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
        <TextInput
          style={styles.input}
          placeholder="Nom"
          value={name}
          onChangeText={setName}
          placeholderTextColor={colors.horsLigne}
        />
        <PrimaryButton
          title={editingId ? 'Enregistrer' : 'Créer le secteur'}
          onPress={onSubmit}
          style={{ marginBottom: spacing.s }}
        />
        {editingId ? (
          <Pressable onPress={resetForm} style={styles.cancelEdit}>
            <Text style={styles.cancelText}>Annuler la modification</Text>
          </Pressable>
        ) : null}

        {loading ? (
          <ActivityIndicator color={colors.vert} />
        ) : (
          <FlatList
            data={rows}
            keyExtractor={(i) => i.id}
            ListEmptyComponent={
              <EmptyState semanticIcon="map" title="Aucun secteur" description="Créez un secteur pour ce site." />
            }
            renderItem={({ item }) => (
              <View style={[styles.card, editingId === item.id && styles.cardEditing]}>
                <Pressable style={{ flex: 1 }} onPress={() => item.status === 'active' && startEdit(item)}>
                  <Text style={styles.title}>
                    {item.code} — {item.name}
                  </Text>
                  <Text style={styles.meta}>
                    {plural(item.villageCount, 'village')} · {plural(item.planteurCount, 'planteur')} · {statusLabel('secteur', item.status)}
                  </Text>
                  {team && item.status === 'active' ? (
                    <Text style={[styles.agents, agentsOfSector(team, item.id).length === 0 && styles.agentsNone]} numberOfLines={3}>
                      Agents : {agentNames(agentsOfSector(team, item.id))}
                    </Text>
                  ) : null}
                </Pressable>
                {item.status === 'active' ? (
                  <>
                    <Pressable
                      onPress={() => startEdit(item)}
                      accessibilityLabel="Modifier"
                      style={styles.iconBtn}
                    >
                      <SemanticIcon name="edit" size={18} color={colors.vert} />
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        Alert.alert('Archiver', 'Archiver ce secteur ? L’historique est conservé.', [
                          { text: 'Annuler', style: 'cancel' },
                          {
                            text: 'Archiver',
                            style: 'destructive',
                            onPress: async () => {
                              await archiveSecteur(accountId, item.id);
                              if (editingId === item.id) resetForm();
                              await load();
                            },
                          },
                        ]);
                      }}
                      accessibilityLabel="Archiver"
                      style={styles.iconBtn}
                    >
                      <SemanticIcon name="folder" size={18} color={colors.texteSecondaire} />
                    </Pressable>
                  </>
                ) : null}
              </View>
            )}
          />
        )}
      </View>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1, padding: spacing.m },
  agents: { ...typography.presets.labelSmall, color: colors.vertFonce, marginTop: 2 },
  agentsNone: { color: colors.attentionFonce },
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
  cancelEdit: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.m,
  },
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
  },
  cardEditing: {
    borderColor: colors.vert,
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
  iconBtn: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});
