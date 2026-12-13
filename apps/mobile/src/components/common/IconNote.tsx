import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { colors, spacing, typography } from '../../theme';
import { SemanticIcon } from './icons';
import type { SemanticIconName } from './icons/iconMap';

type Tone = 'success' | 'warning' | 'neutral' | 'current';

const TONE: Record<Tone, { icon: string; text: string }> = {
  success: { icon: colors.succes, text: colors.texte },
  warning: { icon: colors.attention, text: colors.attentionFonce },
  neutral: { icon: colors.texteSecondaire, text: colors.texteSecondaire },
  current: { icon: colors.vert, text: colors.texte },
};

/**
 * One line « icon + text » from the brand icon set (instead of ✓ ⚠ ● ○ characters or emoji,
 * which render differently on each phone).
 */
export function IconNote({
  icon,
  text,
  tone = 'neutral',
  style,
  textStyle,
}: {
  icon: SemanticIconName;
  text: string;
  tone?: Tone;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
}) {
  const t = TONE[tone];
  return (
    <View style={[styles.row, style]}>
      <SemanticIcon name={icon} size={18} color={t.icon} />
      <Text style={[styles.text, { color: t.text }, textStyle]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.xs },
  text: { ...typography.presets.bodySmall, flex: 1 },
});
