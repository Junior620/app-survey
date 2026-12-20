import React from 'react';
import { StyleSheet, View } from 'react-native';
import { IconNote } from './IconNote';
import { colors, radius, spacing } from '../../theme';
import { readOnlyMessage } from '../../data/siteAccess';
import type { AccessReason } from '../../data/siteAccessRules';

/**
 * Shown where the agent may read but not act: a site he is not assigned to, a planter of another
 * sector, or a cooperative that is not his (migration 025).
 */
export function ReadOnlySiteBanner({ reason = 'site' }: { reason?: AccessReason }) {
  return (
    <View style={styles.box} accessibilityRole="alert">
      <IconNote icon="info" tone="neutral" text={`Consultation seule. ${readOnlyMessage(reason)}`} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    backgroundColor: colors.surface2,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.bordure,
    padding: spacing.sm,
    marginBottom: spacing.s,
  },
});
