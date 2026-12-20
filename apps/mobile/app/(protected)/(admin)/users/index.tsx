import React, { useCallback, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  Pressable,
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  TextInput,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import type { UserProfile } from '@appsurvey/shared';
import {
  AppScreen,
  AppHeader,
  PrimaryButton,
  EmptyState,
  SemanticIcon,
} from '../../../../src/components/common';
import { colors, radius, spacing, typography, shadows } from '../../../../src/theme';
import { fetchFieldTeam, listUsers } from '../../../../src/data/adminUsers';
import { loadPlaceNames } from '../../../../src/data/siteAccess';
import type { FieldAssignment } from '../../../../src/data/siteAccessRules';
import { describeAssignment, filterUsers, unassignedAgents, type PlaceNames, type RoleFilter } from '../../../../src/data/fieldTeamView';
import { isSupabaseConfigured } from '../../../../src/services/supabaseConfig';
import { formatRoleLabel } from '../../../../src/utils/roleLabels';
import { haptics } from '../../../../src/utils/haptics';
import { displayLogin } from '../../../../src/services/loginIdentifier';
import { useSmartBack } from '../../../../src/navigation';

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
}

const ROLE_TABS: Array<{ value: RoleFilter; label: string }> = [
  { value: 'all', label: 'Tous' },
  { value: 'AGENT_TERRAIN', label: 'Agents terrain' },
  { value: 'RESPONSABLE_DURABILITE', label: 'Durabilité' },
  { value: 'AUDITEUR', label: 'Auditeurs' },
  { value: 'ADMIN', label: 'Administrateurs' },
];

export default function AdminUsersListScreen() {
  const router = useRouter();
  const { goBack } = useSmartBack();
  const [items, setItems] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** Sector and cooperatives of the field agents (null: the server does not know them yet). */
  const [team, setTeam] = useState<FieldAssignment[] | null>(null);
  const [names, setNames] = useState<PlaceNames>({ sectors: new Map(), cooperatives: new Map() });
  const [role, setRole] = useState<RoleFilter>('all');
  const [search, setSearch] = useState('');

  const assignmentOf = useMemo(() => new Map((team ?? []).map((m) => [m.profileId, m])), [team]);
  const describe = useCallback(
    (id: string) => {
      const member = assignmentOf.get(id);
      return member ? describeAssignment(member, names) : '';
    },
    [assignmentOf, names]
  );
  const shown = useMemo(() => filterUsers(items, { role, search, team, describe }), [items, role, search, team, describe]);
  const withoutSector = unassignedAgents(items, team);

  const load = useCallback(async () => {
    setError(null);
    if (!isSupabaseConfigured()) {
      setItems([]);
      setError('Serveur non configuré. Connectez Supabase pour gérer les comptes.');
      setLoading(false);
      return;
    }
    try {
      const [list, fieldTeam, placeNames] = await Promise.all([
        listUsers(),
        fetchFieldTeam().catch(() => null),
        loadPlaceNames().catch(() => ({ sectors: new Map<string, string>(), cooperatives: new Map<string, string>() })),
      ]);
      setItems(list);
      setTeam(fieldTeam);
      setNames(placeNames);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Chargement impossible');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      void load();
    }, [load])
  );

  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader
        title="Utilisateurs"
        subtitle="Comptes et rôles"
        showBack
        onBack={() => void goBack()}
        rightActions={
          <Pressable
            onPress={() => {
              haptics.selection();
              router.push('/(protected)/(admin)/users/new' as never);
            }}
            style={styles.headerBtn}
            accessibilityRole="button"
            accessibilityLabel="Ajouter un utilisateur"
          >
            <SemanticIcon name="add" size={24} color={colors.vert} />
          </Pressable>
        }
      />

      {loading && items.length === 0 ? (
        <ActivityIndicator color={colors.vert} style={{ marginTop: spacing.xl }} />
      ) : error && items.length === 0 ? (
        <EmptyState
          title="Utilisateurs"
          description={error}
          actionTitle="Réessayer"
          onAction={() => {
            setLoading(true);
            void load();
          }}
        />
      ) : (
        <FlatList
          data={shown}
          keyboardShouldPersistTaps="handled"
          keyExtractor={(u) => u.id}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={loading}
              onRefresh={() => {
                setLoading(true);
                void load();
              }}
              tintColor={colors.vert}
            />
          }
          ListHeaderComponent={
            <View style={styles.head}>
              <PrimaryButton
                title="Ajouter un utilisateur"
                onPress={() => router.push('/(protected)/(admin)/users/new' as never)}
              />
              {withoutSector ? (
                <Pressable
                  style={styles.warning}
                  onPress={() => {
                    haptics.selection();
                    setRole('unassigned');
                  }}
                  accessibilityRole="button"
                  accessibilityHint="Affiche seulement ces agents"
                >
                  <SemanticIcon name="warning" size={18} color={colors.attention} />
                  <Text style={styles.warningText}>
                    {withoutSector > 1
                      ? `${withoutSector} agents de terrain sans secteur : ils gardent seulement la règle de leur site. Touchez pour les voir.`
                      : '1 agent de terrain sans secteur : il garde seulement la règle de son site. Touchez pour le voir.'}
                  </Text>
                </Pressable>
              ) : null}
              <View style={styles.search}>
                <SemanticIcon name="search" size={18} color={colors.texteSecondaire} />
                <TextInput
                  style={styles.searchInput}
                  value={search}
                  onChangeText={setSearch}
                  placeholder="Rechercher (nom, identifiant, secteur, coopérative)"
                  placeholderTextColor={colors.horsLigne}
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="search"
                />
                {search ? (
                  <Pressable onPress={() => setSearch('')} hitSlop={12} accessibilityRole="button" accessibilityLabel="Effacer la recherche">
                    <SemanticIcon name="close" size={18} color={colors.texteSecondaire} />
                  </Pressable>
                ) : null}
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
                {[...ROLE_TABS, ...(role === 'unassigned' ? [{ value: 'unassigned' as const, label: 'Sans secteur' }] : [])].map((tab) => {
                  const on = role === tab.value;
                  const count =
                    tab.value === 'all'
                      ? items.length
                      : tab.value === 'unassigned'
                        ? withoutSector ?? 0
                        : items.filter((u) => u.role === tab.value).length;
                  return (
                    <Pressable
                      key={tab.value}
                      onPress={() => {
                        haptics.selection();
                        setRole(tab.value);
                      }}
                      style={[styles.tab, on && styles.tabOn]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                    >
                      <Text style={[styles.tabText, on && styles.tabTextOn]}>
                        {tab.label} {count}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          }
          ListEmptyComponent={
            items.length === 0 ? (
              <EmptyState
                title="Aucun compte"
                description="Créez le premier utilisateur pour les équipes terrain."
                actionTitle="Ajouter"
                onAction={() => router.push('/(protected)/(admin)/users/new' as never)}
              />
            ) : (
              <Text style={styles.empty}>Aucun compte pour cette recherche ou ce rôle.</Text>
            )
          }
          renderItem={({ item }) => (
            <Pressable
              style={styles.row}
              onPress={() => {
                haptics.selection();
                router.push(`/(protected)/(admin)/users/${item.id}` as never);
              }}
              accessibilityRole="button"
              accessibilityLabel={`${item.fullName}, ${formatRoleLabel(item.role)}`}
            >
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{initials(item.fullName)}</Text>
              </View>
              <View style={styles.text}>
                <Text style={styles.name} numberOfLines={1}>
                  {item.fullName}
                </Text>
                <Text style={styles.meta} numberOfLines={1}>
                  {formatRoleLabel(item.role)} · {displayLogin(item.email)}
                </Text>
                {assignmentOf.get(item.id) ? (
                  <Text style={[styles.assignment, assignmentOf.get(item.id)!.isChef && styles.assignmentChef]} numberOfLines={2}>
                    {describe(item.id)}
                  </Text>
                ) : team && item.role === 'AGENT_TERRAIN' ? (
                  <Text style={styles.noSector}>Secteur à choisir</Text>
                ) : null}
              </View>
              <SemanticIcon name="next" size={20} color={colors.texteSecondaire} />
            </Pressable>
          )}
        />
      )}
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  head: { gap: spacing.s, marginBottom: spacing.m },
  warning: {
    flexDirection: 'row',
    gap: spacing.s,
    alignItems: 'flex-start',
    padding: spacing.s,
    borderRadius: radius.m,
    backgroundColor: colors.ambreClair,
    borderWidth: 1,
    borderColor: colors.attention,
  },
  warningText: { ...typography.presets.bodySmall, color: colors.attentionFonce, flex: 1 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.s,
    minHeight: 48,
    paddingHorizontal: spacing.s,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.bordure,
    backgroundColor: colors.blanc,
  },
  searchInput: { flex: 1, ...typography.presets.bodyMedium, color: colors.texte, paddingVertical: spacing.xs },
  tabs: { gap: spacing.xs, paddingVertical: 2 },
  tab: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: spacing.m,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.bordure,
    backgroundColor: colors.blanc,
  },
  tabOn: { backgroundColor: colors.vertClair, borderColor: colors.vert },
  tabText: { ...typography.presets.labelSmall, color: colors.texteSecondaire },
  tabTextOn: { color: colors.vertFonce, fontFamily: typography.fontFamily.bold },
  empty: { ...typography.presets.bodyMedium, color: colors.texteSecondaire, textAlign: 'center', marginTop: spacing.l },
  assignment: { ...typography.presets.labelSmall, color: colors.vertFonce, marginTop: 2 },
  assignmentChef: { fontFamily: typography.fontFamily.bold },
  noSector: { ...typography.presets.labelSmall, color: colors.attentionFonce, marginTop: 2 },
  headerBtn: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: {
    padding: spacing.m,
    paddingBottom: spacing.xxl,
    flexGrow: 1,
  },
  row: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.s,
    padding: spacing.m,
    backgroundColor: colors.blanc,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.bordure,
    marginBottom: spacing.s,
    ...shadows.sm,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.vertClair,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    ...typography.presets.labelLarge,
    color: colors.vertFonce,
    fontFamily: typography.fontFamily.bold,
  },
  text: { flex: 1 },
  name: {
    ...typography.presets.titleSmall,
    color: colors.texte,
    fontFamily: typography.fontFamily.bold,
  },
  meta: {
    ...typography.presets.bodySmall,
    color: colors.texteSecondaire,
    marginTop: 2,
  },
});
