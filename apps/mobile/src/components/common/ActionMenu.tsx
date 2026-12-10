import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius, spacing, typography } from '../../theme';
import { SemanticIcon } from './icons/SemanticIcon';
import type { SemanticIconName } from './icons/iconMap';

export type ActionMenuItem = {
  key: string;
  label: string;
  hint?: string;
  icon: SemanticIconName;
  onPress: () => void;
};

/** Round « ☰ » button for a screen header. */
export function MenuButton({ onPress, label = 'Menu' }: { onPress: () => void; label?: string }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.menuButton, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
    >
      <View style={styles.bar} />
      <View style={styles.bar} />
      <View style={styles.bar} />
    </Pressable>
  );
}

/** Bottom sheet listing the actions of a screen. */
export function ActionMenu({
  visible,
  title,
  items,
  onClose,
}: {
  visible: boolean;
  title: string;
  items: ActionMenuItem[];
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Fermer le menu">
        <Pressable style={[styles.sheet, { paddingBottom: spacing.l + insets.bottom }]} onPress={() => undefined}>
          <View style={styles.handle} />
          <Text style={styles.title}>{title}</Text>
          {items.map((item) => (
            <Pressable
              key={item.key}
              onPress={() => {
                onClose();
                item.onPress();
              }}
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              accessibilityRole="button"
            >
              <View style={styles.icon}>
                <SemanticIcon name={item.icon} size={22} color={colors.vert} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>{item.label}</Text>
                {item.hint ? <Text style={styles.hint}>{item.hint}</Text> : null}
              </View>
              <SemanticIcon name="next" size={18} color={colors.texteSecondaire} />
            </Pressable>
          ))}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  menuButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.blanc,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  bar: { width: 20, height: 2.5, borderRadius: 2, backgroundColor: colors.vert },
  pressed: { opacity: 0.7 },
  backdrop: { flex: 1, backgroundColor: 'rgba(20, 24, 14, 0.55)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.blanc,
    borderTopLeftRadius: radius.l,
    borderTopRightRadius: radius.l,
    paddingHorizontal: spacing.m,
    paddingTop: spacing.s,
    gap: spacing.xs,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.bordure },
  title: {
    ...typography.presets.titleSmall,
    fontFamily: typography.fontFamily.bold,
    color: colors.texte,
    marginVertical: spacing.s,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.s,
    minHeight: 64,
    paddingHorizontal: spacing.s,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.bordure,
  },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.vertClair,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { ...typography.presets.labelLarge, fontFamily: typography.fontFamily.bold, color: colors.texte },
  hint: { ...typography.presets.bodySmall, color: colors.texteSecondaire },
});
