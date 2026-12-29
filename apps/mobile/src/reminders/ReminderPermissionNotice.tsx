import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { TertiaryButton } from '../components/common';
import { colors, radius, spacing, typography } from '../theme';
import type { PermissionView } from './reminderPlan';
import { askReminderPermission, readReminderPermission } from './syncReminders';

/** Synchro page: says that the evening reminders are off, and how to turn them on. */
export function ReminderPermissionNotice() {
  const { t } = useTranslation();
  const [permission, setPermission] = useState<PermissionView | null>(null);

  const read = useCallback(() => {
    readReminderPermission().then(setPermission, () => undefined);
  }, []);
  useFocusEffect(read);
  // Back from the phone's settings.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') read();
    });
    return () => sub.remove();
  }, [read]);

  if (!permission || permission.granted) return null;

  const enable = async () => {
    if (!permission.canAskAgain) {
      await Linking.openSettings();
      return;
    }
    setPermission(await askReminderPermission());
  };

  return (
    <View style={styles.card}>
      <Text style={styles.text}>{t('reminders.off')}</Text>
      <TertiaryButton title={t('reminders.turnOn')} onPress={() => void enable().catch(() => undefined)} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: spacing.m,
    padding: spacing.m,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.bordure,
    backgroundColor: colors.blanc,
  },
  text: { ...typography.presets.bodySmall, color: colors.texte },
});
