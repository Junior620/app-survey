import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { PrimaryButton, SecondaryButton, SemanticIcon } from '../common';
import { colors, radius, spacing, typography } from '../../theme';
import type { MappingSettings } from '../../mapping/mappingSettings';
import { AccuracyGauge } from './AccuracyGauge';

const fmt = (v: number) => v.toFixed(v < 10 ? 1 : 0).replace('.', ',');

/**
 * Shown when a one-tap position (plantation, household) comes with a medium accuracy:
 * the agent sees how precise it is, gets a tip, then retries or keeps it.
 */
export function WeakPositionSheet(props: {
  visible: boolean;
  /** What is being located, e.g. « Position de la plantation ». */
  place: string;
  accuracyM: number | null;
  settings: Pick<MappingSettings, 'accuracyExcellentM' | 'accuracyAcceptableM' | 'accuracyWeakM'>;
  saving?: boolean;
  onRetry: () => void;
  onSave: () => void;
  onClose: () => void;
}) {
  const known = props.accuracyM != null;
  return (
    <Modal visible={props.visible} transparent animationType="slide" statusBarTranslucent onRequestClose={props.onClose}>
      <Pressable style={styles.backdrop} onPress={props.saving ? undefined : props.onClose}>
        <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
          <View style={styles.handle} />

          <View style={styles.head}>
            <View style={styles.badge}>
              <SemanticIcon name="myLocation" size={26} color={colors.attention} />
            </View>
            <View style={styles.headText}>
              <Text style={styles.kicker}>{props.place}</Text>
              <Text style={styles.title}>Précision moyenne</Text>
            </View>
          </View>

          <View style={styles.card}>
            <View style={styles.valueRow}>
              <Text style={styles.value}>{known ? `± ${fmt(props.accuracyM!)} m` : 'Inconnue'}</Text>
              <Text style={styles.valueLabel}>précision du GPS</Text>
            </View>
            {known ? <AccuracyGauge accuracyM={props.accuracyM} settings={props.settings} barOnly /> : null}
            <Text style={styles.body}>
              {known
                ? `La position peut être décalée d’environ ${fmt(props.accuracyM!)} mètres.`
                : 'Le téléphone n’a pas donné la précision de cette position.'}
            </Text>
          </View>

          <View style={styles.tip}>
            <SemanticIcon name="tree" size={18} color={colors.vert} />
            <Text style={styles.tipText}>
              Pour faire mieux : mettez-vous à découvert, loin des arbres et des toits, attendez quelques secondes puis
              réessayez.
            </Text>
          </View>

          <PrimaryButton title="Réessayer" semanticIcon="refresh" onPress={props.onRetry} disabled={props.saving} />
          <SecondaryButton
            title="Enregistrer quand même"
            onPress={props.onSave}
            loading={props.saving}
            disabled={props.saving}
          />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(20, 24, 14, 0.55)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.blanc,
    borderTopLeftRadius: radius[24],
    borderTopRightRadius: radius[24],
    paddingHorizontal: spacing.l,
    paddingTop: spacing.s,
    paddingBottom: spacing.xxl,
    gap: spacing.m,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.bordure,
    marginBottom: spacing.xs,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.m },
  badge: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.ambreClair,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headText: { flex: 1, gap: 2 },
  kicker: { ...typography.presets.labelMedium, color: colors.texteSecondaire },
  title: { ...typography.presets.titleMedium, fontFamily: typography.fontFamily.bold, color: colors.texte },
  card: {
    borderWidth: 1,
    borderColor: colors.bordure,
    borderRadius: radius[16],
    padding: spacing.m,
    gap: spacing.s,
    backgroundColor: colors.fond,
  },
  valueRow: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.s },
  value: { ...typography.presets.titleLarge, fontFamily: typography.fontFamily.bold, color: colors.attention },
  valueLabel: { ...typography.presets.labelMedium, color: colors.texteSecondaire },
  body: { ...typography.presets.bodyMedium, color: colors.texte },
  tip: {
    flexDirection: 'row',
    gap: spacing.s,
    alignItems: 'flex-start',
    backgroundColor: colors.vertClair,
    borderRadius: radius[12],
    padding: spacing.sm,
  },
  tipText: { ...typography.presets.bodySmall, color: colors.texte, flex: 1, lineHeight: 20 },
});
