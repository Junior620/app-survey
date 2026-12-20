import React, { useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SecondaryButton } from '../common/SecondaryButton';
import { PrimaryButton } from '../common/PrimaryButton';
import { colors, radius, spacing, typography } from '../../theme';
import { PROTECTION_PROCEDURE } from '../../protection/procedure';

/**
 * Fixed button shown in every child interview. It opens the same static, offline text for every
 * child; it never shows or depends on the answers or on any evaluation result.
 */
export function ProtectionProcedureButton({ style }: { style?: object }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <SecondaryButton
        title={PROTECTION_PROCEDURE.button}
        icon="shield-account-outline"
        variant="outline"
        onPress={() => setOpen(true)}
        style={style}
        testID="protection-procedure"
      />
      <Modal visible={open} animationType="slide" transparent onRequestClose={() => setOpen(false)}>
        <View style={styles.scrim}>
          <View style={styles.sheet} accessibilityViewIsModal>
            <Text style={styles.title} accessibilityRole="header">
              {PROTECTION_PROCEDURE.title}
            </Text>
            <Text style={styles.status}>{PROTECTION_PROCEDURE.status}</Text>
            <ScrollView style={styles.body}>
              {PROTECTION_PROCEDURE.steps.map((step, i) => (
                <View key={i} style={styles.step}>
                  <Text style={styles.stepNumber}>{i + 1}</Text>
                  <Text style={styles.stepText}>{step}</Text>
                </View>
              ))}
            </ScrollView>
            <PrimaryButton title={PROTECTION_PROCEDURE.close} onPress={() => setOpen(false)} />
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.blanc,
    borderTopLeftRadius: radius.l,
    borderTopRightRadius: radius.l,
    padding: spacing.l,
    gap: spacing.m,
    maxHeight: '85%',
  },
  title: { ...typography.presets.titleLarge, color: colors.texte },
  status: { ...typography.presets.bodyMedium, color: colors.texteSecondaire },
  body: { flexGrow: 0 },
  step: { flexDirection: 'row', gap: spacing.s, marginBottom: spacing.m },
  stepNumber: { ...typography.presets.titleMedium, color: colors.vert, minWidth: 20 },
  stepText: { ...typography.presets.bodyLarge, color: colors.texte, flex: 1 },
});
