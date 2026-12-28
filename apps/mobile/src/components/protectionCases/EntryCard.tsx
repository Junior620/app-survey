import React, { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { IconNote, PrimaryButton, SecondaryButton, StatusChip } from '../common';
import { colors, radius, spacing, typography } from '../../theme';
import { Routes } from '../../navigation/routes';
import { ENTRY_STATUS_LABELS, entryLines, entryTitle } from '../../protectionCases/caseView';
import { doualaToday, entryError } from '../../protectionCases/entryRules';
import { discardFieldEntry, keepFieldEntry } from '../../protectionCases/service';
import type { FieldCase, FieldEntry } from '../../protectionCases/types';

/** One entry of this phone the server does not have yet: where it stands, and what the person can do. */
export function EntryCard({ entry, c }: { entry: FieldEntry; c: FieldCase | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const toDecide = entry.status === 'CONFLIT' || entry.status === 'REFUSE' || entry.status === 'PLUS_CONFIE';

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    try {
      await task();
    } catch {
      Alert.alert('Action impossible', 'Le téléphone n’a pas pu enregistrer ce choix. Réessayez.');
    } finally {
      setBusy(false);
    }
  };

  const keep = () => {
    if (!c) return;
    const error = entryError(entry, c, doualaToday());
    if (error) {
      Alert.alert('Saisie à corriger', error);
      return;
    }
    void run(async () => {
      const result = await keepFieldEntry(entry.key, c.version);
      if (result === 'CHANGED') Alert.alert('Le dossier vient encore de changer', 'Relisez les changements avant de décider.');
      else if (result === 'GONE') Alert.alert('Dossier retiré', 'Ce dossier ne vous est plus confié. Votre saisie n’est pas envoyée.');
      else if (result === 'BUSY') Alert.alert('Envoi en cours', 'Attendez la réponse du serveur.');
    });
  };
  const correct = () => {
    if (!c) return;
    const item = entry.type === 'fact' ? entry.data.key : (entry.itemId ?? '');
    router.push({ pathname: Routes.protectionSaisie, params: { caseId: c.id, type: entry.type, item, replaces: entry.key } } as never);
  };
  const remove = () =>
    Alert.alert('Supprimer cette saisie ?', 'Elle n’est pas sur le serveur. Elle sera perdue.', [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Supprimer',
        style: 'destructive',
        onPress: () =>
          void run(async () => {
            if (!(await discardFieldEntry(entry.key))) Alert.alert('Envoi en cours', 'Cette saisie vient de partir. Attendez la réponse du serveur.');
          }),
      },
    ]);

  return (
    <View style={[styles.card, toDecide && styles.toDecide]}>
      <StatusChip status={toDecide ? 'rejete' : 'encours'} label={ENTRY_STATUS_LABELS[entry.status]} />
      <Text style={styles.title}>{entryTitle(entry, c)}</Text>
      {!c && <Text style={styles.sub}>Dossier {entry.childRef}</Text>}

      {entry.status === 'CONFLIT' && (
        <>
          <IconNote icon="warning" tone="warning" text="Le dossier a changé depuis votre saisie. Rien n’a été envoyé. Voici ce qui a changé :" />
          {entry.changes.map((change) => (
            <Text key={change} style={styles.line}>• {change}</Text>
          ))}
        </>
      )}
      {entry.status === 'REFUSE' && <IconNote icon="error" tone="warning" text={entry.message ?? 'Le serveur a refusé cette saisie.'} />}
      {entry.status === 'PLUS_CONFIE' && (
        <IconNote icon="warning" tone="warning" text="Ce dossier ne vous est plus confié. Votre saisie n’est pas envoyée. Transmettez-la à la personne qui suit maintenant le cas, puis supprimez-la." />
      )}
      {entry.status === 'EN_ENVOI' && <IconNote icon="sync" text="Le téléphone attend la réponse du serveur. Il renverra cette saisie si besoin ; elle ne sera enregistrée qu’une fois." />}

      {toDecide && (
        <View style={styles.block}>
          <Text style={styles.sub}>Votre saisie</Text>
          {entryLines(entry, c).map((line) => (
            <Text key={line} style={styles.line}>• {line}</Text>
          ))}
        </View>
      )}

      {entry.status !== 'EN_ENVOI' && (
        <View style={styles.actions}>
          {entry.status === 'CONFLIT' && c && <PrimaryButton title="Garder ma saisie" onPress={keep} loading={busy} />}
          {entry.status !== 'PLUS_CONFIE' && c && <SecondaryButton title="Corriger" icon="pencil-outline" onPress={correct} disabled={busy} />}
          <SecondaryButton title="Supprimer" icon="trash-can-outline" onPress={remove} disabled={busy} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.blanc, borderRadius: radius.m, borderWidth: 1, borderColor: colors.bordure, padding: spacing.m, gap: spacing.s },
  toDecide: { borderColor: colors.attention },
  title: { ...typography.presets.titleSmall, color: colors.texte },
  sub: { ...typography.presets.labelLarge, color: colors.texteSecondaire },
  line: { ...typography.presets.bodyMedium, color: colors.texte },
  block: { gap: 2 },
  actions: { gap: spacing.s },
});
