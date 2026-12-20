import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Alert, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import type { SiteListItem, UserRole } from '@appsurvey/shared';
import {
  AppScreen,
  AppHeader,
  FormTextField,
  PasswordField,
  PrimaryButton,
  KeyboardAwareScrollView,
} from '../../../../src/components/common';
import { colors, spacing, typography } from '../../../../src/theme';
import { ADMIN_MANAGED_ROLES, createUserAccount, fetchFieldTeam, saveAgentAssignment, setUserSites } from '../../../../src/data/adminUsers';
import {
  AgentAssignmentPicker,
  assignmentDraftError,
  EMPTY_ASSIGNMENT,
  type AssignmentDraft,
} from '../../../../src/components/admin/AgentAssignmentPicker';
import { listSitesForAccount } from '../../../../src/data/repositories/sitesRepository';
import { useAuthStore } from '../../../../src/stores/useAuthStore';
import { formatRoleLabel } from '../../../../src/utils/roleLabels';
import { haptics } from '../../../../src/utils/haptics';
import { displayLogin, resolveLoginEmail } from '../../../../src/services/loginIdentifier';
import { useSmartBack } from '../../../../src/navigation';

export default function AdminUserCreateScreen() {
  const router = useRouter();
  const { goBack } = useSmartBack();
  const [fullName, setFullName] = useState('');
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [region, setRegion] = useState('');
  const [role, setRole] = useState<UserRole>('AGENT_TERRAIN');
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<{
    fullName?: string;
    login?: string;
    password?: string;
    sites?: string;
  }>({});
  const { user: me, profile: myProfile } = useAuthStore();
  const [sites, setSites] = useState<SiteListItem[]>([]);
  const [siteIds, setSiteIds] = useState<Set<string>>(new Set());
  /** Field agents and site managers only work on the sites chosen here. */
  const siteScoped = role === 'AGENT_TERRAIN' || role === 'RESPONSABLE_SITE';
  /** Does the server know sectors and cooperatives of agents (migration 025)? Else: sites only. */
  const [assignmentSupported, setAssignmentSupported] = useState(true);
  /** A field agent gets one site, one sector, and either « Agent chef » or his cooperatives. */
  const isFieldAgent = role === 'AGENT_TERRAIN' && assignmentSupported;
  const [assignment, setAssignment] = useState<AssignmentDraft>(EMPTY_ASSIGNMENT);

  useEffect(() => {
    let alive = true;
    void fetchFieldTeam()
      .then((team) => {
        if (alive) setAssignmentSupported(team !== null);
      })
      .catch(() => undefined);
    listSitesForAccount(me?.id || myProfile?.id || 'local-account')
      .then((list) => {
        if (alive) setSites(list);
      })
      .catch(() => {
        if (alive) setSites([]);
      });
    return () => {
      alive = false;
    };
  }, [me?.id, myProfile?.id]);

  const onSave = async () => {
    const next: typeof errors = {};
    if (!fullName.trim()) next.fullName = 'Indiquez un nom.';
    const resolved = resolveLoginEmail(login);
    if (!resolved.ok) next.login = resolved.message;
    if (password.length < 8) next.password = '8 caractères minimum.';
    if (isFieldAgent) {
      const problem = assignmentDraftError(assignment);
      if (problem) next.sites = problem;
    } else if (siteScoped && siteIds.size === 0) next.sites = 'Choisissez au moins un site pour cet agent.';
    setErrors(next);
    if (Object.keys(next).length) return;

    setSaving(true);
    try {
      const created = await createUserAccount({
        login,
        password,
        fullName,
        role,
        region: region.trim() || null,
      });
      if (siteScoped) {
        const coop = created.cooperativeId ?? myProfile?.cooperativeId;
        try {
          if (!coop) throw new Error('Coopérative inconnue.');
          await setUserSites(created.id, coop, isFieldAgent && assignment.siteId ? [assignment.siteId] : [...siteIds]);
          if (isFieldAgent && assignment.secteurId) {
            await saveAgentAssignment(created.id, {
              secteurId: assignment.secteurId,
              isChef: assignment.isChef,
              siteCooperativeIds: assignment.coopIds,
            });
          }
        } catch (siteError: unknown) {
          haptics.notificationError();
          Alert.alert(
            'Compte créé, affectation incomplète',
            `${siteError instanceof Error ? siteError.message : 'Erreur inconnue.'} Ouvrez la fiche de l’agent pour reprendre son affectation.`,
            [{ text: 'OK', onPress: () => router.replace(`/(protected)/(admin)/users/${created.id}` as never) }]
          );
          return;
        }
      }
      haptics.notificationSuccess();
      Alert.alert(
        'Compte créé',
        `${created.fullName} peut se connecter avec « ${displayLogin(created.email)} » et le mot de passe choisi.`,
        [
          {
            text: 'OK',
            onPress: () => router.replace(`/(protected)/(admin)/users/${created.id}` as never),
          },
        ]
      );
    } catch (e: unknown) {
      haptics.notificationError();
      Alert.alert(
        'Création impossible',
        e instanceof Error ? e.message : 'Une erreur est survenue.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader
        title="Nouvel utilisateur"
        subtitle="Compte et rôle"
        showBack
        onBack={() => void goBack()}
      />
      <KeyboardAwareScrollView contentContainerStyle={styles.container}>
        <FormTextField
          label="Nom complet"
          value={fullName}
          onChangeText={setFullName}
          error={errors.fullName}
          autoCapitalize="words"
        />
        <FormTextField
          label="Identifiant (numéro de téléphone) ou e-mail"
          value={login}
          onChangeText={setLogin}
          error={errors.login}
          placeholder="07 01 02 03 04"
          autoCapitalize="none"
          autoCorrect={false}
        />
        <Text style={styles.hint}>
          Pour un agent sans e-mail, saisissez son numéro de téléphone ou un nom simple (ex. kouassi.t). Il se connectera avec cet identifiant.
        </Text>
        <PasswordField
          label="Mot de passe temporaire"
          value={password}
          onChangeText={setPassword}
          error={errors.password}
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

        {isFieldAgent ? (
          <AgentAssignmentPicker sites={sites} value={assignment} onChange={setAssignment} error={errors.sites} />
        ) : siteScoped ? (
          <>
            <Text style={styles.roleTitle}>Site de l’agent</Text>
            <Text style={styles.hint}>
              L’agent ne pourra travailler que sur les sites cochés : il verra et enregistrera seulement leurs planteurs, parcelles et enquêtes.
            </Text>
            <View style={styles.roles}>
              {sites.length === 0 ? (
                <Text style={styles.hint}>Aucun site sur cet appareil. Créez un site ou synchronisez d’abord.</Text>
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
            {errors.sites ? <Text style={styles.error}>{errors.sites}</Text> : null}
          </>
        ) : null}

        <PrimaryButton
          title="Créer le compte"
          onPress={() => void onSave()}
          loading={saving}
          style={{ marginTop: spacing.m }}
        />
      </KeyboardAwareScrollView>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: spacing.m,
    paddingBottom: spacing.xxl,
    gap: spacing.s,
  },
  hint: {
    ...typography.presets.bodySmall,
    color: colors.texteSecondaire,
  },
  error: {
    ...typography.presets.bodySmall,
    color: colors.erreur,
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
