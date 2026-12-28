import React from 'react';
import { StyleSheet, View } from 'react-native';
import { IconNote } from '../common';
import { colors, radius, spacing } from '../../theme';
import { useFieldCases, type FieldNotice } from '../../protectionCases/device';
import type { SyncOutcome } from '../../protectionCases/sync';

const lost = (n: number) => (n === 0 ? '' : n === 1 ? ' Une saisie non envoyée a été effacée avec eux.' : ` ${n} saisies non envoyées ont été effacées avec eux.`);
const noticeText = (n: FieldNotice): string =>
  n.kind === 'CLE_PERDUE'
    ? 'Ce téléphone ne pouvait plus lire les dossiers enregistrés. Ils sont téléchargés de nouveau ; une saisie non envoyée a pu être perdue.'
    : n.kind === 'APPAREIL_OUBLIE'
      ? `Un administrateur a retiré ce téléphone. Les dossiers ont été effacés.${lost(n.unsent)} Pour les recevoir de nouveau, déconnectez-vous puis reconnectez-vous.`
      : `Votre compte ne suit plus de dossiers. Ils ont été effacés de ce téléphone.${lost(n.unsent)}`;

const OUTCOME_TEXT: Partial<Record<SyncOutcome, string>> = {
  RESEAU: 'Pas de réponse du serveur. Vous pouvez continuer : vos saisies partiront dès que le réseau revient.',
  SESSION: 'Votre session n’est plus valable. Reconnectez-vous. Attention : se déconnecter efface les saisies non envoyées.',
  INDISPONIBLE: 'Le serveur n’est pas encore prêt pour les dossiers sur téléphone. Vos saisies restent ici. Utilisez le portail en attendant.',
};

/** What the person must know before reading or writing a case. */
export function FieldNotices() {
  const { notice, unavailable, outcome } = useFieldCases();
  const texts = [notice && noticeText(notice), unavailable, outcome && OUTCOME_TEXT[outcome]].filter((t): t is string => !!t);
  if (texts.length === 0) return null;
  return (
    <View style={styles.box}>
      {texts.map((text) => (
        <IconNote key={text} icon="warning" tone="warning" text={text} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: colors.ambreClair, borderRadius: radius.m, padding: spacing.m, gap: spacing.s },
});
