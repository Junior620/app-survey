import React from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { AppScreen, AppHeader, LanguagePicker } from '../../src/components/common';
import { colors, spacing, typography } from '../../src/theme';
import { useSmartBack } from '../../src/navigation';
import { appVersionLabel } from '../../src/updates/appVersion';
import { useUpdateReady } from '../../src/updates/appUpdates';

export default function SettingsScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { goBack } = useSmartBack();
  const updateReady = useUpdateReady();

  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader title={t('settings.title')} onBack={() => void goBack()} />
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.sectionTitle}>{t('settings.languageTitle')}</Text>
        <Text style={styles.sectionSub}>{t('settings.languageSubtitle')}</Text>
        <LanguagePicker />
        <Text style={[styles.sectionTitle, styles.next]}>{t('settings.versionTitle')}</Text>
        <Text style={styles.sectionSub}>{appVersionLabel() ?? t('settings.versionUnknown')}</Text>
        <Text style={styles.sectionSub}>{t(updateReady ? 'settings.updateReady' : 'settings.updateAuto')}</Text>
      </ScrollView>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: spacing.m,
    paddingBottom: spacing.xxl,
  },
  sectionTitle: {
    ...typography.presets.titleMedium,
    color: colors.texte,
    fontFamily: typography.fontFamily.bold,
    marginBottom: spacing.xs,
  },
  next: {
    marginTop: spacing.l,
  },
  sectionSub: {
    ...typography.presets.bodySmall,
    color: colors.texteSecondaire,
    marginBottom: spacing.m,
  },
});
