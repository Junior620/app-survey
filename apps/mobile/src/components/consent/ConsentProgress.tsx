import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { colors, spacing, typography } from '../../theme';
import { IconNote } from '../common';
import { consentStepCount, consentStepIndex, progressSteps, type ConsentStep } from '../../survey/consentPolicy';

const LABEL: Record<string, string> = {
  intro: 'consent.stepInfo',
  decision: 'consent.stepDecision',
  contact: 'consent.stepContact',
  signature: 'consent.stepSignature',
  photo: 'consent.stepPhoto',
};

export function ConsentProgress({ step }: { step: ConsentStep }) {
  const { t } = useTranslation();
  const steps = progressSteps();
  if (!steps.some((id) => id === step)) return null;
  const current = consentStepIndex(step);
  return (
    <View style={styles.wrap}>
      <Text style={styles.step}>{t('consent.step', { current, total: consentStepCount() })}</Text>
      <View style={styles.row}>
        {steps.map((id, index) => {
          const n = index + 1;
          const done = n < current;
          const isCurrent = n === current;
          return (
            <IconNote
              key={id}
              icon={done ? 'check' : isCurrent ? 'radioOn' : 'radioOff'}
              tone={done ? 'success' : isCurrent ? 'current' : 'neutral'}
              text={t(LABEL[id] ?? id)}
              style={styles.itemRow}
              textStyle={[styles.item, isCurrent && styles.current]}
            />
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xs },
  step: { ...typography.presets.labelSmall, color: colors.vert, fontFamily: typography.fontFamily.bold },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.s },
  itemRow: { flex: 0 },
  item: { ...typography.presets.meta, flex: 0 },
  current: { color: colors.texte, fontFamily: typography.fontFamily.bold },
});
