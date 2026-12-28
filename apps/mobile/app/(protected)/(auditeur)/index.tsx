import React from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import {
  AppScreen,
  AppHeader,
  EmptyState,
  ErrorState,
  ReadOnlyBanner,
  SummaryCard,
} from '../../../src/components/common';
import { colors, spacing, typography } from '../../../src/theme';
import { useAuthStore } from '../../../src/stores/useAuthStore';
import { loadCooperativeCounts, useLocalCopy } from '../../../src/data/localCopy';
import { confirmLogout } from '../../../src/utils/confirmLogout';

/**
 * Home of the role AUDITEUR (« Visiteur »): counts of the records received on this phone, nothing
 * else. No conformity status: the app does not compute one. The web portal is closed to this role.
 */
export default function AuditeurHomeScreen() {
  const router = useRouter();
  const { profile, logout } = useAuthStore();
  const { data: counts, failed, reload } = useLocalCopy(loadCooperativeCounts);

  const handleLogout = async () => {
    if (!(await confirmLogout())) return;
    await logout();
    router.replace('/(public)/s02-login');
  };

  const nothingYet = !!counts && counts.sites + counts.planteurs + counts.parcelles === 0;

  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader
        title="Espace visiteur"
        subtitle={profile?.fullName || 'Visiteur'}
        showBack={false}
        rightActions={
          <TouchableOpacity onPress={handleLogout} style={styles.logout} accessibilityRole="button">
            <Text style={styles.logoutText}>Déconnexion</Text>
          </TouchableOpacity>
        }
      />
      <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
        <ReadOnlyBanner message="Vous voyez les chiffres de la coopérative. Vous ne pouvez rien modifier." />

        {failed ? (
          <ErrorState
            title="Chiffres non lus"
            message="Les données de ce téléphone n’ont pas pu être lues."
            onRetry={reload}
          />
        ) : !counts ? (
          <ActivityIndicator color={colors.vert} style={styles.loading} />
        ) : nothingYet ? (
          <EmptyState
            semanticIcon="cloud"
            title="Rien à afficher pour le moment"
            description="Aucune donnée n’est encore arrivée sur ce téléphone. Gardez l’application ouverte avec du réseau : les données arrivent toutes seules."
          />
        ) : (
          <SummaryCard
            title="Données de la coopérative"
            subtitle="Fiches actives reçues sur ce téléphone"
            items={[
              { label: 'Sites', value: counts.sites },
              { label: 'Planteurs', value: counts.planteurs },
              { label: 'Parcelles', value: counts.parcelles },
              { label: 'Parcelles cartographiées', value: counts.parcellesCartographiees },
            ]}
          />
        )}

        <Text style={styles.note}>
          Ces chiffres sont un simple compte. Ils ne disent pas si une parcelle est conforme. Pour une liste, une carte
          ou un rapport, adressez-vous à l’administrateur de la coopérative.
        </Text>
      </ScrollView>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.m, paddingBottom: spacing.xxl, gap: spacing.m },
  loading: { marginVertical: spacing.xl },
  note: { ...typography.presets.bodySmall, color: colors.texteSecondaire },
  logout: { paddingHorizontal: spacing.s, paddingVertical: spacing.xs, minHeight: 44, justifyContent: 'center' },
  logoutText: { ...typography.presets.labelMedium, color: colors.erreur, fontFamily: typography.fontFamily.bold },
});
