import React from 'react';
import { StyleSheet, View } from 'react-native';
import { IconNote } from './IconNote';
import { colors, radius, spacing } from '../../theme';
import { NOT_ASSIGNED_MESSAGE } from '../../data/siteAccess';

/** Shown where the agent may read but not act: a site he is not assigned to. */
export function ReadOnlySiteBanner() {
  return (
    <View style={styles.box} accessibilityRole="alert">
      <IconNote icon="info" tone="neutral" text={`Consultation seule. ${NOT_ASSIGNED_MESSAGE}`} />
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
