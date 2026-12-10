import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { AppHeader, AppScreen, SecondaryButton } from '../../../src/components/common';
import { colors, radius, spacing, typography } from '../../../src/theme';
import { useSmartBack } from '../../../src/navigation';
import { loadActivityLog, type ActivityLine } from '../../../src/data/activityLog';
import { activityAction, activityDay, formatActivityTime } from '../../../src/data/activityLabels';

/** Admin only: what each agent did in the app, with the date and time on the phone. */
export default function ActivityLogScreen() {
  const { goBack } = useSmartBack();
  const [lines, setLines] = useState<ActivityLine[]>([]);
  const [agent, setAgent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setLines(await loadActivityLog({ limit: 500 }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur inconnue.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const agents = useMemo(() => {
    const seen = new Map<string, string>();
    for (const l of lines) if (!seen.has(l.accountId)) seen.set(l.accountId, l.agentName || 'Agent sans nom');
    return [...seen.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [lines]);

  const days = useMemo(() => {
    const shown = agent ? lines.filter((l) => l.accountId === agent) : lines;
    const groups: Array<{ day: string; label: string; items: ActivityLine[] }> = [];
    for (const l of shown) {
      const day = activityDay(l.occurredAt);
      let g = groups[groups.length - 1];
      if (!g || g.day !== day) {
        g = { day, label: formatActivityTime(l.occurredAt).split(' à ')[0] ?? day, items: [] };
        groups.push(g);
      }
      g.items.push(l);
    }
    return groups;
  }, [lines, agent]);

  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader title="Journal des opérations" subtitle="Visible uniquement par l’administrateur" onBack={goBack} />
      {loading ? (
        <ActivityIndicator color={colors.vert} style={{ marginTop: spacing.l }} />
      ) : (
        <ScrollView contentContainerStyle={styles.container}>
          {error ? (
            <View style={styles.card}>
              <Text style={styles.error}>{error}</Text>
              <Text style={styles.hint}>Il faut une connexion internet.</Text>
              <SecondaryButton title="Réessayer" onPress={() => void load()} />
            </View>
          ) : (
            <>
              <Text style={styles.hint}>
                Chaque opération d’un agent (planteur, parcelle, enquête, consentement…) avec le jour et l’heure où
                il l’a faite. Une opération apparaît ici après la synchronisation de son téléphone.
              </Text>
              {agents.length > 1 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                  <Chip label="Tous les agents" on={agent === null} onPress={() => setAgent(null)} />
                  {agents.map((a) => (
                    <Chip key={a.id} label={a.name} on={agent === a.id} onPress={() => setAgent(a.id)} />
                  ))}
                </ScrollView>
              ) : null}
              {days.length === 0 ? (
                <View style={styles.card}>
                  <Text style={styles.hint}>Aucune opération enregistrée pour le moment.</Text>
                </View>
              ) : (
                days.map((g) => (
                  <View key={g.day} style={styles.card}>
                    <Text style={styles.day}>{g.label}</Text>
                    {g.items.map((l) => (
                      <View key={l.id} style={styles.row}>
                        <Text style={styles.time}>{formatActivityTime(l.occurredAt).split(' à ')[1] ?? ''}</Text>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.action}>{activityAction(l.entityType, l.operation)}</Text>
                          {l.summary ? <Text style={styles.summary}>{l.summary}</Text> : null}
                          <Text style={styles.hint}>par {l.agentName || 'agent sans nom'}</Text>
                        </View>
                      </View>
                    ))}
                  </View>
                ))
              )}
              <SecondaryButton title="Actualiser" onPress={() => void load()} />
            </>
          )}
        </ScrollView>
      )}
    </AppScreen>
  );
}

function Chip(props: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={props.onPress}
      style={[styles.chip, props.on && styles.chipOn]}
      accessibilityRole="button"
      accessibilityState={{ selected: props.on }}
    >
      <Text style={[styles.chipText, props.on && styles.chipTextOn]}>{props.label}</Text>
    </Pressable>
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
  chips: { gap: spacing.s },
  chip: {
    borderWidth: 1,
    borderColor: colors.bordure,
    borderRadius: 999,
    paddingVertical: 6,
    paddingHorizontal: spacing.m,
    backgroundColor: colors.blanc,
  },
  chipOn: { backgroundColor: colors.vert, borderColor: colors.vert },
  chipText: { ...typography.presets.labelLarge, color: colors.texte },
  chipTextOn: { color: colors.blanc },
  day: { ...typography.presets.titleSmall, fontFamily: typography.fontFamily.bold, color: colors.texte },
  row: {
    flexDirection: 'row',
    gap: spacing.m,
    paddingVertical: spacing.s,
    borderTopWidth: 1,
    borderTopColor: colors.bordure,
  },
  time: { ...typography.presets.labelLarge, fontFamily: typography.fontFamily.bold, color: colors.vert, width: 64 },
  action: { ...typography.presets.bodyMedium, fontFamily: typography.fontFamily.bold, color: colors.texte },
  summary: { ...typography.presets.bodySmall, color: colors.texte },
  hint: { ...typography.presets.labelSmall, color: colors.texteSecondaire, lineHeight: 18 },
  error: { ...typography.presets.bodySmall, color: colors.erreur },
});
