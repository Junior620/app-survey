import React, { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { PrimaryButton, SecondaryButton } from '../common';
import { colors, radius, spacing, typography } from '../../theme';
import { WEAK_ACCURACY_REASONS } from '../../mapping/mappingSettings';

const fmt = (v: number) => v.toFixed(v < 10 ? 1 : 0).replace('.', ',');

/**
 * Asks why a point is taken with a weak accuracy (between the acceptable and the weak limits).
 * The reason is stored with the point and shown to the validator.
 */
export function WeakAccuracyPrompt(props: {
  visible: boolean;
  accuracyM: number | null;
  acceptableM: number;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [choice, setChoice] = useState<string | null>(null);
  const [other, setOther] = useState('');

  useEffect(() => {
    if (props.visible) {
      setChoice(null);
      setOther('');
    }
  }, [props.visible]);

  const reason = choice === 'other' ? other.trim() : choice;

  return (
    <Modal visible={props.visible} transparent animationType="fade" onRequestClose={props.onCancel}>
      <Pressable style={styles.backdrop} onPress={props.onCancel}>
        <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
          <Text style={styles.title}>Précision faible</Text>
          <Text style={styles.body}>
            Précision actuelle {props.accuracyM != null ? `± ${fmt(props.accuracyM)} m` : 'inconnue'} (au-delà de{' '}
            {fmt(props.acceptableM)} m). Indiquez pourquoi vous prenez ce point maintenant :
          </Text>
          {[...WEAK_ACCURACY_REASONS, 'other'].map((r) => (
            <Pressable
              key={r}
              onPress={() => setChoice(r)}
              style={[styles.option, choice === r && styles.optionActive]}
              accessibilityRole="radio"
              accessibilityState={{ selected: choice === r }}
            >
              <View style={[styles.radio, choice === r && styles.radioActive]} />
              <Text style={styles.optionText}>{r === 'other' ? 'Autre raison' : r}</Text>
            </Pressable>
          ))}
          {choice === 'other' ? (
            <TextInput
              value={other}
              onChangeText={setOther}
              placeholder="Expliquez en quelques mots"
              placeholderTextColor={colors.texteSecondaire}
              style={styles.input}
              maxLength={120}
              autoFocus
            />
          ) : null}
          <View style={styles.row}>
            <SecondaryButton title="Annuler" onPress={props.onCancel} style={styles.flex} />
            <PrimaryButton
              title="Prendre le point"
              onPress={() => reason && props.onConfirm(reason)}
              disabled={!reason}
              style={styles.flex}
            />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.blanc,
    borderTopLeftRadius: radius.l,
    borderTopRightRadius: radius.l,
    padding: spacing.m,
    paddingBottom: spacing.xl,
    gap: spacing.s,
  },
  title: { ...typography.presets.titleSmall, fontFamily: typography.fontFamily.bold, color: colors.texte },
  body: { ...typography.presets.bodySmall, color: colors.texte, lineHeight: 20 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.s,
    padding: spacing.s,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.bordure,
  },
  optionActive: { borderColor: colors.vert, backgroundColor: colors.vertClair },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: colors.texteSecondaire },
  radioActive: { borderColor: colors.vert, backgroundColor: colors.vert },
  optionText: { ...typography.presets.bodyMedium, color: colors.texte, flex: 1 },
  input: {
    borderWidth: 1,
    borderColor: colors.bordure,
    borderRadius: radius.m,
    padding: spacing.s,
    color: colors.texte,
    ...typography.presets.bodyMedium,
  },
  row: { flexDirection: 'row', gap: spacing.s, marginTop: spacing.s },
  flex: { flex: 1 },
});
