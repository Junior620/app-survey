import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  AppHeader,
  AppScreen,
  FormTextField,
  KeyboardAwareScrollView,
  PrimaryButton,
  SecondaryButton,
} from '../../../src/components/common';
import { AccuracyGauge } from '../../../src/components/mapping/AccuracyGauge';
import { colors, radius, spacing, typography } from '../../../src/theme';
import { useAuthStore } from '../../../src/stores/useAuthStore';
import { useSmartBack } from '../../../src/navigation';
import { getMappingSettings, saveMappingSettings } from '../../../src/data';
import { requestAutoSync } from '../../../src/data/autoSync';
import {
  DEFAULT_MAPPING_SETTINGS,
  resolveMappingSettings,
  type MappingSettings,
} from '../../../src/mapping/mappingSettings';
import { useCooperativeId, useMappingSettingsStore } from '../../../src/mapping/useMappingSettings';
import { haptics } from '../../../src/utils/haptics';

type NumKey = Exclude<keyof MappingSettings, 'autoKind' | 'allowExternalGnss'>;
type Draft = Record<NumKey, string> & Pick<MappingSettings, 'autoKind' | 'allowExternalGnss'>;

const NUM_KEYS: NumKey[] = [
  'accuracyExcellentM',
  'accuracyAcceptableM',
  'accuracyWeakM',
  'autoDistanceM',
  'autoIntervalS',
  'pointMinS',
  'pointMaxS',
  'overlapTolerancePct',
  'areaGapPct',
];

const toDraft = (s: MappingSettings): Draft => ({
  ...(Object.fromEntries(NUM_KEYS.map((k) => [k, String(s[k]).replace('.', ',')])) as Record<NumKey, string>),
  autoKind: s.autoKind,
  allowExternalGnss: s.allowExternalGnss,
});

const fromDraft = (d: Draft): MappingSettings =>
  resolveMappingSettings({ ...Object.fromEntries(NUM_KEYS.map((k) => [k, d[k]])), autoKind: d.autoKind, allowExternalGnss: d.allowExternalGnss });

/** Admin: GPS mapping rules for every agent of the cooperative (accuracy, automatic points…). */
export default function MappingSettingsScreen() {
  const router = useRouter();
  const { goBack } = useSmartBack();
  const { user, profile } = useAuthStore();
  const accountId = user?.id || profile?.id || 'local-account';
  const cooperativeId = useCooperativeId();
  const reloadStore = useMappingSettingsStore((s) => s.load);

  const [draft, setDraft] = useState<Draft>(toDraft(DEFAULT_MAPPING_SETTINGS));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        try {
          const s = await getMappingSettings(cooperativeId);
          if (alive) setDraft(toDraft(s));
        } finally {
          if (alive) setLoading(false);
        }
      })();
      return () => {
        alive = false;
      };
    }, [cooperativeId])
  );

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setSaved(false);
    setDraft((d) => ({ ...d, [k]: v }));
  };

  const preview = fromDraft(draft);

  const onSave = async () => {
    setSaving(true);
    try {
      const s = await saveMappingSettings(accountId, cooperativeId, preview);
      setDraft(toDraft(s));
      await reloadStore(cooperativeId, true);
      requestAutoSync(accountId);
      haptics.notificationSuccess();
      setSaved(true);
    } finally {
      setSaving(false);
    }
  };

  const field = (k: NumKey, label: string, unit: string, helper?: string) => (
    <FormTextField
      label={`${label} (${unit})`}
      value={draft[k]}
      onChangeText={(v) => set(k, v)}
      keyboardType="decimal-pad"
      helperText={helper}
    />
  );

  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader title="Réglages de cartographie" subtitle="Pour tous les agents" onBack={goBack} />
      {loading ? (
        <ActivityIndicator color={colors.vert} style={{ marginTop: spacing.l }} />
      ) : (
        <KeyboardAwareScrollView contentContainerStyle={styles.container}>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Précision GPS</Text>
            <Text style={styles.hint}>
              Bonne et acceptable : le point est pris. Faible : l’agent doit donner une raison. Au-delà : le point
              est refusé.
            </Text>
            {field('accuracyExcellentM', 'Bonne jusqu’à', 'm')}
            {field('accuracyAcceptableM', 'Acceptable jusqu’à', 'm')}
            {field('accuracyWeakM', 'Faible jusqu’à', 'm', 'Au-delà, la capture est bloquée.')}
            <AccuracyGauge accuracyM={null} settings={preview} />
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Contour en marchant</Text>
            <Text style={styles.label}>Points automatiques, par défaut</Text>
            <View style={styles.segment}>
              {(
                [
                  ['distance', 'Selon la distance'],
                  ['time', 'Selon le temps'],
                ] as const
              ).map(([id, label]) => (
                <Pressable
                  key={id}
                  onPress={() => set('autoKind', id)}
                  style={[styles.segmentItem, draft.autoKind === id && styles.segmentOn]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: draft.autoKind === id }}
                >
                  <Text style={[styles.segmentText, draft.autoKind === id && styles.segmentTextOn]}>{label}</Text>
                </Pressable>
              ))}
            </View>
            {field('autoDistanceM', 'Un point tous les', 'm')}
            {field('autoIntervalS', 'Un point toutes les', 's')}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Point moyenné</Text>
            {field('pointMinS', 'Durée minimale', 's')}
            {field('pointMaxS', 'Durée maximale', 's')}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Contrôles</Text>
            {field(
              'overlapTolerancePct',
              'Chevauchement toléré',
              '% de la parcelle',
              'En dessous, un chevauchement le long d’une limite commune est ignoré.'
            )}
            {field('areaGapPct', 'Écart de surface signalé au-delà de', '%')}
          </View>

          <View style={styles.card}>
            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>Récepteur GNSS externe</Text>
                <Text style={styles.hint}>
                  Les récepteurs Bluetooth passent par une « position fictive » d’Android. Activez ceci pour accepter
                  ces positions ; elles sont marquées « récepteur externe ».
                </Text>
              </View>
              <Switch
                value={draft.allowExternalGnss}
                onValueChange={(v) => set('allowExternalGnss', v)}
                trackColor={{ true: colors.vert, false: colors.bordure }}
                accessibilityLabel="Accepter un récepteur GNSS externe"
              />
            </View>
          </View>

          {saved ? <Text style={styles.ok}>Réglages enregistrés. Ils arrivent aux agents à leur prochaine synchronisation.</Text> : null}
          <PrimaryButton title="Enregistrer" onPress={() => void onSave()} loading={saving} />
          <SecondaryButton
            title="Revenir aux valeurs par défaut"
            onPress={() => {
              setSaved(false);
              setDraft(toDraft(DEFAULT_MAPPING_SETTINGS));
            }}
          />
          <SecondaryButton
            title="Contrôles géographiques"
            onPress={() => router.push('/(protected)/(admin)/cartographie-controles' as never)}
          />
        </KeyboardAwareScrollView>
      )}
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.m, paddingBottom: spacing.xxl, gap: spacing.m },
  card: {
    backgroundColor: colors.blanc,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.bordure,
    padding: spacing.m,
    gap: spacing.s,
  },
  cardTitle: { ...typography.presets.titleSmall, fontFamily: typography.fontFamily.bold, color: colors.texte },
  label: { ...typography.presets.labelMedium, color: colors.texte },
  hint: { ...typography.presets.labelSmall, color: colors.texteSecondaire, lineHeight: 18 },
  ok: { ...typography.presets.bodySmall, color: colors.succes },
  segment: { flexDirection: 'row', gap: spacing.s },
  segmentItem: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.bordure,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentOn: { backgroundColor: colors.vertClair, borderColor: colors.vert },
  segmentText: { ...typography.presets.labelMedium, color: colors.texte },
  segmentTextOn: { color: colors.vertFonce, fontFamily: typography.fontFamily.bold },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.m },
});
