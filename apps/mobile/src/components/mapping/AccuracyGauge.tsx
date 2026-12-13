import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, mapColors, radius, spacing, typography } from '../../theme';
import { decimalFr } from '../../utils/format';
import {
  ACCURACY_LEVEL_LABEL,
  accuracyLevel,
  type AccuracyLevel,
  type MappingSettings,
} from '../../mapping/mappingSettings';

export const ACCURACY_LEVEL_COLOR: Record<AccuracyLevel, string> = {
  excellent: colors.succes,
  acceptable: mapColors.accuracyAcceptable,
  weak: colors.attention,
  blocked: colors.erreur,
  unknown: colors.texteSecondaire,
};

const fmt = (v: number) => decimalFr(v, v < 10 ? 1 : 0);

/**
 * Live GPS accuracy on a four-zone bar (good / acceptable / weak, justified / blocked), as the
 * cursor moves the agent sees at once whether the point can be taken.
 */
export function AccuracyGauge(props: {
  accuracyM: number | null;
  settings: Pick<MappingSettings, 'accuracyExcellentM' | 'accuracyAcceptableM' | 'accuracyWeakM'>;
  /** Bar only, when the caller shows the value itself. */
  barOnly?: boolean;
}) {
  const s = props.settings;
  const level = accuracyLevel(props.accuracyM, s);
  // The bar goes to 1.5 × the weak limit, so the blocked zone stays visible.
  const max = s.accuracyWeakM * 1.5;
  const pct = (v: number) => `${Math.min(100, Math.max(0, (v / max) * 100))}%` as const;
  const zones: Array<{ to: number; color: string }> = [
    { to: s.accuracyExcellentM, color: ACCURACY_LEVEL_COLOR.excellent },
    { to: s.accuracyAcceptableM, color: ACCURACY_LEVEL_COLOR.acceptable },
    { to: s.accuracyWeakM, color: ACCURACY_LEVEL_COLOR.weak },
    { to: max, color: ACCURACY_LEVEL_COLOR.blocked },
  ];
  let from = 0;
  return (
    <View style={styles.root} accessibilityLabel={`${ACCURACY_LEVEL_LABEL[level]}${props.accuracyM != null ? `, ${fmt(props.accuracyM)} mètres` : ''}`}>
      {props.barOnly ? null : (
      <View style={styles.header}>
        <Text style={[styles.value, { color: ACCURACY_LEVEL_COLOR[level] }]}>
          {props.accuracyM != null ? `± ${fmt(props.accuracyM)} m` : '— m'}
        </Text>
        <Text style={[styles.level, { color: ACCURACY_LEVEL_COLOR[level] }]}>{ACCURACY_LEVEL_LABEL[level]}</Text>
      </View>
      )}
      <View style={styles.bar}>
        {zones.map((z, i) => {
          const left = pct(from);
          const width = `${Math.max(0, ((z.to - from) / max) * 100)}%` as const;
          from = z.to;
          return <View key={i} style={[styles.zone, { left, width, backgroundColor: z.color }]} />;
        })}
        {props.accuracyM != null ? <View style={[styles.cursor, { left: pct(props.accuracyM) }]} /> : null}
      </View>
      <View style={styles.ticks}>
        {[s.accuracyExcellentM, s.accuracyAcceptableM, s.accuracyWeakM].map((t) => (
          <Text key={t} style={[styles.tick, { left: pct(t) }]}>
            {fmt(t)} m
          </Text>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing.xs },
  header: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.s, flexWrap: 'wrap' },
  value: { ...typography.presets.titleSmall, fontFamily: typography.fontFamily.bold },
  level: { ...typography.presets.labelSmall, flex: 1 },
  bar: { height: 10, borderRadius: radius.s, overflow: 'hidden', backgroundColor: colors.bordure },
  zone: { position: 'absolute', top: 0, bottom: 0, opacity: 0.85 },
  cursor: {
    position: 'absolute',
    top: -2,
    bottom: -2,
    width: 4,
    marginLeft: -2,
    borderRadius: 2,
    backgroundColor: colors.texte,
  },
  ticks: { height: 16 },
  tick: {
    position: 'absolute',
    ...typography.presets.labelSmall,
    fontSize: 12,
    color: colors.texteSecondaire,
    transform: [{ translateX: -12 }],
  },
});
