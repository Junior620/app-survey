import React from 'react';
import { Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import { AppScreen, AppHeader, PrimaryButton, SecondaryButton, SensitiveContentNotice } from '../../../src/components/common';
import { colors, spacing, typography } from '../../../src/theme';
import { useAuthStore } from '../../../src/stores/useAuthStore';
import { confirmLogout } from '../../../src/utils/confirmLogout';
import { Routes } from '../../../src/navigation';

/**
 * Child-protection follow-up: the phone keeps the cases given to this person, for the visits made
 * without network. Decisions (confirming, assigning, closing) stay in the web portal. No count or
 * alert here: this screen can be seen over someone's shoulder.
 */
export default function DurabiliteHomeScreen() {
  const router = useRouter();
  const { profile, logout } = useAuthStore();

  const handleLogout = async () => {
    if (!(await confirmLogout())) return;
    await logout();
    router.replace('/(public)/s02-login');
  };

  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader
        title="Durabilité"
        subtitle={profile?.fullName || 'Responsable Durabilité'}
        showBack={false}
        rightActions={
          <TouchableOpacity onPress={handleLogout} style={styles.logout} accessibilityRole="button">
            <Text style={styles.logoutText}>Déconnexion</Text>
          </TouchableOpacity>
        }
      />
      <ScrollView contentContainerStyle={styles.container}>
        <SensitiveContentNotice
          type="audit"
          title="Protection de l’enfant"
          message="Le téléphone garde seulement les dossiers qui vous sont confiés, pour vos visites sans réseau. Les décisions (confirmer, confier, clore) se prennent dans le portail web : Durabilité → Protection de l’enfant."
        />
        <PrimaryButton title="Mes dossiers de protection" semanticIcon="shield" onPress={() => router.push(Routes.protectionDossiers as never)} />
        <SecondaryButton title="Urgence" icon="alert-octagon-outline" onPress={() => router.push(Routes.protectionUrgence as never)} />
        <SecondaryButton
          title="Recherche"
          icon="magnify"
          onPress={() => router.push('/(protected)/(durabilite)/recherche')}
          style={styles.btn}
        />
      </ScrollView>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.m, gap: spacing.m },
  btn: { marginTop: spacing.s },
  logout: { paddingHorizontal: spacing.s, paddingVertical: spacing.xs, minHeight: 44, justifyContent: 'center' },
  logoutText: { ...typography.presets.labelMedium, color: colors.erreur, fontFamily: typography.fontFamily.bold },
});
