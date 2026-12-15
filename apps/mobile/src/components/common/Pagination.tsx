import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, radius, spacing, typography } from '../../theme';
import { SemanticIcon } from './icons';

type Props = {
  page: number;
  pageCount: number;
  onChange: (page: number) => void;
};

/** « ‹ Précédent · Page 2 / 5 · Suivant › » under a long list. Hidden when everything fits on one page. */
export function Pagination({ page, pageCount, onChange }: Props) {
  if (pageCount <= 1) return null;
  const first = page <= 1;
  const last = page >= pageCount;
  return (
    <View style={styles.bar}>
      <Pressable
        onPress={() => onChange(page - 1)}
        disabled={first}
        style={[styles.button, first && styles.disabled]}
        accessibilityRole="button"
        accessibilityLabel="Page précédente"
        accessibilityState={{ disabled: first }}
      >
        <SemanticIcon name="previous" size={20} color={first ? colors.texteSecondaire : colors.vert} />
        <Text style={[styles.buttonText, first && styles.disabledText]}>Précédent</Text>
      </Pressable>
      <Text style={styles.page} accessibilityLabel={`Page ${page} sur ${pageCount}`}>
        Page {page} / {pageCount}
      </Text>
      <Pressable
        onPress={() => onChange(page + 1)}
        disabled={last}
        style={[styles.button, last && styles.disabled]}
        accessibilityRole="button"
        accessibilityLabel="Page suivante"
        accessibilityState={{ disabled: last }}
      >
        <Text style={[styles.buttonText, last && styles.disabledText]}>Suivant</Text>
        <SemanticIcon name="next" size={20} color={last ? colors.texteSecondaire : colors.vert} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.s,
    paddingVertical: spacing.s,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
    minHeight: 48,
    paddingHorizontal: spacing.m,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.vert,
    backgroundColor: colors.blanc,
  },
  disabled: { borderColor: colors.bordure },
  buttonText: { ...typography.presets.bodyLarge, fontFamily: typography.fontFamily.bold, color: colors.vert },
  disabledText: { color: colors.texteSecondaire },
  page: { ...typography.presets.bodyLarge, color: colors.texte },
});
