import React from 'react';
import { Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import { AppScreen, AppHeader, SecondaryButton, SensitiveContentNotice } from '../../../src/components/common';
import { colors, spacing, typography } from '../../../src/theme';
import { useAuthStore } from '../../../src/stores/useAuthStore';
import { confirmLogout } from '../../../src/utils/confirmLogout';

/**
 * Child-protection follow-up (signals, qualification, visits) is done in the web portal only,
 * under « Durabilité → Protection de l'enfant ». The phone shows no result, count or alert.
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
          message="Le suivi des enfants (vérifications, visites, décisions) se fait dans le portail web : Durabilité → Protection de l’enfant. Rien n’est affiché sur le téléphone."
        />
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
