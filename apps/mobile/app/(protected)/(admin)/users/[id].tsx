import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, Alert, Pressable, ActivityIndicator } from 'react-native';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import type { UserRole } from '@appsurvey/shared';
import {
  AppScreen,
  AppHeader,
  FormTextField,
  PrimaryButton,
  KeyboardAwareScrollView,
  EmptyState,
} from '../../../../src/components/common';
import { colors, spacing, typography } from '../../../../src/theme';
import {
  ADMIN_MANAGED_ROLES,
  fetchFieldTeam,
  getUserById,
  getUserSiteIds,
  saveAgentAssignment,
  setUserPassword,
  setUserSites,
  updateUserProfile,
} from '../../../../src/data/adminUsers';
import {
  AgentAssignmentPicker,
  assignmentDraftError,
  EMPTY_ASSIGNMENT,
  type AssignmentDraft,
} from '../../../../src/components/admin/AgentAssignmentPicker';
import type { SiteListItem } from '@appsurvey/shared';
import { listSitesForAccount } from '../../../../src/data/repositories/sitesRepository';
import { useAuthStore } from '../../../../src/stores/useAuthStore';
import { formatRoleLabel } from '../../../../src/utils/roleLabels';
import { haptics } from '../../../../src/utils/haptics';
import { displayLogin } from '../../../../src/services/loginIdentifier';
import { PasswordField } from '../../../../src/components/common/PasswordField';
import { useSmartBack } from '../../../../src/navigation';

export default function AdminUserDetailScreen() {
  const router = useRouter();
  const { goBack } = useSmartBack();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [missing, setMissing] = useState(false);
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [region, setRegion] = useState('');
  const [role, setRole] = useState<UserRole>('AGENT_TERRAIN');
  const [nameError, setNameError] = useState<string | undefined>();
  const [newPassword, setNewPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | undefined>();
  const [savingPassword, setSavingPassword] = useState(false);
  const { user: me, profile: myProfile } = useAuthStore();
  const [cooperativeId, setCooperativeId] = useState<string | null>(null);
  const [sites, setSites] = useState<SiteListItem[]>([]);
  const [siteIds, setSiteIds] = useState<Set<string>>(new Set());
  /** Agents only see and share the data of their assigned sites. */
  const siteScoped = role === 'AGENT_TERRAIN' || role === 'RESPONSABLE_SITE';
  /** Field agent: one site, one sector, « Agent chef » or his cooperatives (when the server knows it). */
  const [assignment, setAssignment] = useState<AssignmentDraft>(EMPTY_ASSIGNMENT);
  const [assignmentSupported, setAssignmentSupported] = useState(false);
  const [assignmentError, setAssignmentError] = useState<string | undefined>();
  const withAssignment = role === 'AGENT_TERRAIN' && assignmentSupported;

  useFocusEffect(
    useCallback(() => {
      if (!id) {
        setMissing(true);
        setLoading(false);
        return;
      }
      let alive = true;
      (async () => {
        setLoading(true);
        try {
          const user = await getUserById(id);
          if (!alive) return;
          if (!user) {
            setMissing(true);
            return;
          }
          setEmail(user.email);
          setFullName(user.fullName);
          setRegion(user.region || '');
          setRole(user.role);
          setCooperativeId(user.cooperativeId ?? myProfile?.cooperativeId ?? null);
          const [siteList, assigned, team] = await Promise.all([
            listSitesForAccount(me?.id || myProfile?.id || 'local-account'),
            getUserSiteIds(id).catch(() => [] as string[]),
            fetchFieldTeam().catch(() => null),
          ]);
          if (!alive) return;
          setSites(siteList);
          setSiteIds(new Set(assigned));
          setAssignmentSupported(team !== null);
          const current = team?.find((m) => m.profileId === id);
          setAssignment(
            current
              ? { siteId: current.siteId, secteurId: current.secteurId, isChef: current.isChef, coopIds: current.siteCooperativeIds }
              : { ...EMPTY_ASSIGNMENT, siteId: assigned.length === 1 ? assigned[0]! : null }
          );
          setMissing(false);
        } catch (e: unknown) {
          if (alive) {
            Alert.alert(
              'Erreur',
              e instanceof Error ? e.message : 'Chargement impossible'
            );
            setMissing(true);
          }
        } finally {
          if (alive) setLoading(false);
        }
      })();
      return () => {
        alive = false;
      };
    }, [id])
  );

  const onSave = async () => {
    if (!id) return;
    if (!fullName.trim()) {
      setNameError('Indiquez un nom.');
      return;
    }
    setNameError(undefined);
    const problem = withAssignment ? assignmentDraftError(assignment) : null;
    setAssignmentError(problem ?? undefined);
    if (problem) return;
    setSaving(true);
    try {
      await updateUserProfile(id, {
        fullName,
        role,
        region: region.trim() || null,
      });
      if (withAssignment && assignment.secteurId) {
        // The server also keeps the agent on the site of his sector only.
        await saveAgentAssignment(id, {
          secteurId: assignment.secteurId,
          isChef: assignment.isChef,
          siteCooperativeIds: assignment.coopIds,
        });
      } else if (siteScoped && cooperativeId) {
        await setUserSites(id, cooperativeId, [...siteIds]);
      }
      haptics.notificationSuccess();
      Alert.alert('Enregistré', 'Le profil a été mis à jour.', [
        { text: 'OK', onPress: () => void goBack() },
      ]);
    } catch (e: unknown) {
      haptics.notificationError();
      Alert.alert(
        'Enregistrement impossible',
        e instanceof Error ? e.message : 'Une erreur est survenue.'
      );
    } finally {
      setSaving(false);
    }
  };

  const onSetPassword = async () => {
    if (!id) return;
    if (newPassword.length < 8) {
      setPasswordError('8 caractères minimum.');
      return;
    }
    setPasswordError(undefined);
    setSavingPassword(true);
    try {
      await setUserPassword(id, newPassword);
      setNewPassword('');
      haptics.notificationSuccess();
      Alert.alert(
        'Mot de passe changé',
        `Donnez ce nouveau mot de passe à ${fullName.trim() || 'l’utilisateur'}. L’ancien ne marche plus.`
      );
    } catch (e: unknown) {
      haptics.notificationError();
      Alert.alert(
        'Changement impossible',
        e instanceof Error ? e.message : 'Une erreur est survenue.'
      );
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader
        title="Utilisateur"
        subtitle={displayLogin(email) || 'Profil'}
        showBack
        onBack={() => void goBack()}
      />
      {loading ? (
        <ActivityIndicator color={colors.vert} style={{ marginTop: spacing.xl }} />
      ) : missing ? (
        <EmptyState
          title="Introuvable"
          description="Ce compte n’existe pas ou n’est plus accessible."
          actionTitle="Retour"
          onAction={() => void goBack()}
        />
      ) : (
        <KeyboardAwareScrollView contentContainerStyle={styles.container}>
          <FormTextField label="Identifiant de connexion" value={displayLogin(email)} editable={false} />
          <FormTextField
            label="Nom complet"
            value={fullName}
            onChangeText={setFullName}
            error={nameError}
            autoCapitalize="words"
          />
          <FormTextField
            label="Région (optionnel)"
            value={region}
            onChangeText={setRegion}
          />

          <Text style={styles.roleTitle}>Rôle</Text>
          <View style={styles.roles}>
            {ADMIN_MANAGED_ROLES.map((r) => {
              const on = r === role;
              return (
                <Pressable
                  key={r}
                  style={[styles.roleChip, on && styles.roleChipOn]}
                  onPress={() => {
                    haptics.selection();
                    setRole(r);
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                >
                  <Text style={[styles.roleText, on && styles.roleTextOn]}>
                    {formatRoleLabel(r)}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {withAssignment ? (
            <AgentAssignmentPicker sites={sites} value={assignment} onChange={setAssignment} error={assignmentError} />
          ) : siteScoped ? (
            <>
              <Text style={styles.roleTitle}>Sites de l’agent</Text>
              <Text style={styles.hint}>
                L’agent voit et partage les planteurs, parcelles et enquêtes de ces sites avec les autres agents du même site.
              </Text>
              <View style={styles.roles}>
                {sites.length === 0 ? (
                  <Text style={styles.hint}>Aucun site sur cet appareil. Synchronisez d’abord.</Text>
                ) : (
                  sites.map((site) => {
                    const on = siteIds.has(site.id);
                    return (
                      <Pressable
                        key={site.id}
                        style={[styles.roleChip, on && styles.roleChipOn]}
                        onPress={() => {
                          haptics.selection();
                          setSiteIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(site.id)) next.delete(site.id);
                            else next.add(site.id);
                            return next;
                          });
                        }}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: on }}
                      >
                        <Text style={[styles.roleText, on && styles.roleTextOn]}>
                          {site.code} — {site.name}
                        </Text>
                      </Pressable>
                    );
                  })
                )}
              </View>
            </>
          ) : null}

          <PrimaryButton
            title="Enregistrer"
            onPress={() => void onSave()}
            loading={saving}
            style={{ marginTop: spacing.m }}
          />

          <Text style={[styles.roleTitle, { marginTop: spacing.l }]}>Nouveau mot de passe</Text>
          <Text style={styles.hint}>
            Si l’utilisateur a oublié son mot de passe, choisissez-en un nouveau et donnez-le-lui.
          </Text>
          <PasswordField
            label="Nouveau mot de passe"
            value={newPassword}
            onChangeText={setNewPassword}
            error={passwordError}
          />
          <PrimaryButton
            title="Changer le mot de passe"
            onPress={() => void onSetPassword()}
            loading={savingPassword}
            disabled={savingPassword}
          />
        </KeyboardAwareScrollView>
      )}
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: spacing.m,
    paddingBottom: spacing.xxl,
    gap: spacing.s,
  },
  roleTitle: {
    ...typography.presets.labelLarge,
    color: colors.texte,
    fontFamily: typography.fontFamily.bold,
    marginTop: spacing.s,
  },
  roles: {
    gap: spacing.xs,
  },
  hint: {
    ...typography.presets.bodySmall,
    color: colors.texteSecondaire,
  },
  roleChip: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: spacing.m,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.bordure,
    backgroundColor: colors.blanc,
  },
  roleChipOn: {
    borderColor: colors.vert,
    backgroundColor: colors.vertClair,
  },
  roleText: {
    ...typography.presets.bodyMedium,
    color: colors.texte,
  },
  roleTextOn: {
    color: colors.vertFonce,
    fontFamily: typography.fontFamily.bold,
  },
});
