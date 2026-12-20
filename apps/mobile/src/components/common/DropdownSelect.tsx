import React, { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius, spacing, typography } from '../../theme';
import { haptics } from '../../utils/haptics';
import { SemanticIcon } from './icons';
import { PrimaryButton } from './PrimaryButton';
import { toggleMulti, type DropdownOption } from './dropdownSelection';

export type { DropdownOption } from './dropdownSelection';

/** Lists longer than this get a search box. */
const SEARCH_FROM = 8;

/**
 * Drop-down list for answer choices: a closed field showing the answer, opening a sheet with
 * the choices (and a search box for long lists). Single choice closes on tap; multiple choice
 * keeps the sheet open until « Valider ».
 */
export function DropdownSelect(props: {
  options: DropdownOption[];
  /** Single choice: the chosen value, or null. */
  value?: string | null;
  onSelect?: (value: string) => void;
  /** Multiple choice: the chosen values. */
  multiple?: boolean;
  selected?: string[];
  onChangeMulti?: (values: string[]) => void;
  maxSelections?: number | null;
  title?: string;
  placeholder?: string;
  disabled?: boolean;
  /** Multiple choice: the line above the list, for how many are chosen (default speaks of « réponses »). */
  counterText?: (count: number) => string;
}) {
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const multiple = props.multiple === true;
  const selected = useMemo(
    () => (multiple ? (props.selected ?? []) : props.value ? [props.value] : []),
    [multiple, props.selected, props.value]
  );
  const labels = props.options.filter((option) => selected.includes(option.value)).map((option) => option.label);
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return props.options;
    return props.options.filter((option) => option.label.toLowerCase().includes(needle));
  }, [props.options, query]);

  const close = () => {
    setOpen(false);
    setQuery('');
  };

  const pick = (value: string) => {
    haptics.selection();
    if (multiple) {
      props.onChangeMulti?.(toggleMulti(selected, value, props.options, props.maxSelections));
      return;
    }
    props.onSelect?.(value);
    close();
  };

  const placeholder =
    props.placeholder ?? (multiple ? 'Choisir une ou plusieurs réponses' : 'Choisir une réponse');

  return (
    <>
      <Pressable
        onPress={() => {
          if (props.disabled) return;
          haptics.selection();
          setOpen(true);
        }}
        disabled={props.disabled}
        style={[styles.field, labels.length > 0 && styles.fieldFilled, props.disabled && styles.fieldDisabled]}
        accessibilityRole="button"
        accessibilityLabel={labels.length ? labels.join(', ') : placeholder}
        accessibilityHint="Ouvre la liste des réponses"
      >
        <View style={styles.fieldBody}>
          {labels.length === 0 ? <Text style={styles.placeholder}>{placeholder}</Text> : null}
          {labels.length > 0 && !multiple ? <Text style={styles.value}>{labels[0]}</Text> : null}
          {labels.length > 0 && multiple ? (
            <View style={styles.chips}>
              {labels.map((label) => (
                <View key={label} style={styles.chip}>
                  <Text style={styles.chipText}>{label}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
        {props.disabled ? null : <SemanticIcon name="expand" size={22} color={colors.texteSecondaire} />}
      </Pressable>

      <Modal visible={open} transparent animationType="slide" statusBarTranslucent onRequestClose={close}>
        <Pressable style={styles.backdrop} onPress={close}>
          <Pressable
            style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing.m) + spacing.s }]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.handle} />
            <View style={styles.head}>
              <Text style={styles.title} numberOfLines={3}>
                {props.title ?? placeholder}
              </Text>
              <Pressable onPress={close} hitSlop={10} accessibilityRole="button" accessibilityLabel="Fermer">
                <SemanticIcon name="close" size={24} color={colors.texte} />
              </Pressable>
            </View>
            {multiple ? (
              <Text style={styles.counter}>
                {props.counterText
                  ? props.counterText(selected.length)
                  : selected.length === 0
                    ? 'Plusieurs réponses possibles'
                    : `${selected.length} réponse(s) choisie(s)`}
              </Text>
            ) : null}
            {props.options.length > SEARCH_FROM ? (
              <View style={styles.search}>
                <SemanticIcon name="search" size={20} color={colors.texteSecondaire} />
                <TextInput
                  value={query}
                  onChangeText={setQuery}
                  placeholder="Rechercher"
                  placeholderTextColor={colors.horsLigne}
                  style={styles.searchInput}
                />
              </View>
            ) : null}
            <FlatList
              data={shown}
              keyExtractor={(item) => item.value}
              style={styles.list}
              keyboardShouldPersistTaps="handled"
              ItemSeparatorComponent={() => <View style={styles.separator} />}
              ListEmptyComponent={<Text style={styles.empty}>Aucune réponse ne correspond.</Text>}
              renderItem={({ item }) => {
                const on = selected.includes(item.value);
                return (
                  <Pressable
                    onPress={() => pick(item.value)}
                    style={({ pressed }) => [styles.row, on && styles.rowOn, pressed && styles.rowPressed]}
                    accessibilityRole={multiple ? 'checkbox' : 'radio'}
                    accessibilityState={{ checked: on }}
                  >
                    <SemanticIcon
                      name={multiple ? (on ? 'checkboxOn' : 'checkboxOff') : on ? 'radioOn' : 'radioOff'}
                      size={22}
                      color={on ? colors.vert : colors.texteSecondaire}
                    />
                    <Text style={[styles.rowText, on && styles.rowTextOn]}>{item.label}</Text>
                  </Pressable>
                );
              }}
            />
            {multiple ? <PrimaryButton title="Valider" onPress={close} /> : null}
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  field: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.s,
    borderWidth: 1,
    borderColor: colors.outlineStrong,
    borderRadius: radius.s,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    backgroundColor: colors.blanc,
  },
  fieldFilled: { borderColor: colors.vert, backgroundColor: colors.vertClair },
  fieldDisabled: { opacity: 0.7 },
  fieldBody: { flex: 1 },
  placeholder: { ...typography.presets.bodyMedium, color: colors.texteSecondaire },
  value: { ...typography.presets.bodyMedium, fontFamily: typography.fontFamily.bold, color: colors.texte },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xxs },
  chip: {
    backgroundColor: colors.vert,
    borderRadius: radius[999],
    paddingHorizontal: spacing.s,
    paddingVertical: 4,
  },
  chipText: { ...typography.presets.labelSmall, color: colors.blanc, fontFamily: typography.fontFamily.bold },
  backdrop: { flex: 1, backgroundColor: 'rgba(20, 24, 14, 0.55)', justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '85%',
    backgroundColor: colors.blanc,
    borderTopLeftRadius: radius[24],
    borderTopRightRadius: radius[24],
    paddingHorizontal: spacing.m,
    paddingTop: spacing.s,
    gap: spacing.s,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.bordure },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.s },
  title: { ...typography.presets.titleSmall, fontFamily: typography.fontFamily.bold, color: colors.texte, flex: 1 },
  counter: { ...typography.presets.labelSmall, color: colors.vert, fontFamily: typography.fontFamily.bold },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    borderWidth: 1,
    borderColor: colors.bordure,
    borderRadius: radius.s,
    paddingHorizontal: spacing.s,
    backgroundColor: colors.fond,
  },
  searchInput: { flex: 1, minHeight: 44, color: colors.texte, ...typography.presets.bodyMedium },
  list: { flexGrow: 0 },
  separator: { height: 1, backgroundColor: colors.bordure, marginLeft: 44 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 52,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.xs,
    borderRadius: radius.s,
  },
  rowOn: { backgroundColor: colors.vertClair },
  rowPressed: { backgroundColor: colors.fond },
  rowText: { ...typography.presets.bodyMedium, color: colors.texte, flex: 1 },
  rowTextOn: { fontFamily: typography.fontFamily.bold, color: colors.vertFonce },
  empty: { ...typography.presets.bodySmall, color: colors.texteSecondaire, paddingVertical: spacing.m },
});
