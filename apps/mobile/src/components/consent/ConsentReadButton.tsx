import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { PrimaryButton, SecondaryButton, SemanticIcon } from '../common';
import { colors, radius, spacing, typography } from '../../theme';

/**
 * Button that opens the consent text so the agent reads it to the planter
 * before the planter signs. `read` shows the button as done.
 */
export function ConsentReadButton({
  body,
  read,
  onRead,
}: {
  body: string;
  read: boolean;
  onRead: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        style={[styles.button, read && styles.buttonDone]}
        accessibilityRole="button"
        accessibilityLabel="Lire le consentement au planteur"
      >
        <View style={styles.buttonRow}>
          <SemanticIcon name={read ? 'check' : 'document'} size={20} color={read ? colors.succes : colors.vert} />
          <Text style={[styles.buttonText, read && styles.buttonTextDone]}>
            {read ? 'Consentement lu au planteur (relire)' : 'Lire le consentement au planteur'}
          </Text>
        </View>
      </Pressable>
      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={styles.sheet}>
          <Text style={styles.title}>Consentement du planteur</Text>
          <Text style={styles.note}>Lisez ce texte à voix haute au planteur, puis il signe.</Text>
          <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollBody}>
            <Text style={styles.copy}>{body}</Text>
          </ScrollView>
          <PrimaryButton
            title="J’ai lu le texte au planteur"
            onPress={() => {
              onRead();
              setOpen(false);
            }}
          />
          <SecondaryButton title="Fermer" onPress={() => setOpen(false)} />
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  buttonRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.s },
  button: {
    borderWidth: 1.5,
    borderColor: colors.vert,
    borderRadius: radius.m,
    paddingVertical: spacing.s,
    paddingHorizontal: spacing.m,
    alignItems: 'center',
    backgroundColor: colors.blanc,
  },
  buttonDone: { backgroundColor: colors.vert },
  buttonText: { ...typography.presets.bodyMedium, color: colors.vert, fontFamily: typography.fontFamily.bold },
  buttonTextDone: { color: colors.blanc },
  sheet: { flex: 1, padding: spacing.m, paddingTop: spacing.xl, gap: spacing.s, backgroundColor: colors.blanc },
  title: { ...typography.presets.bodyMedium, fontFamily: typography.fontFamily.bold, color: colors.texte, fontSize: 18 },
  note: { ...typography.presets.bodySmall, color: colors.texteSecondaire },
  scroll: { flex: 1 },
  scrollBody: { paddingVertical: spacing.s },
  copy: { ...typography.presets.bodyMedium, color: colors.texte, fontSize: 17, lineHeight: 26 },
});
