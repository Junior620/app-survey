import React from 'react';
import { Alert, Linking, StyleSheet, Text, View } from 'react-native';
import { AppHeader, AppScreen, IconNote, KeyboardAwareScrollView, PrimaryButton, SectionHeader, StatusChip } from '../../src/components/common';
import { useSmartBack } from '../../src/navigation';
import { emergencySheet } from '../../src/protection/emergency';
import { frenchDay } from '../../src/protectionCases/caseView';
import { doualaToday } from '../../src/protectionCases/entryRules';
import { colors, radius, spacing, typography } from '../../src/theme';

function ToFill({ text }: { text: string }) {
  return (
    <View style={styles.card}>
      <StatusChip status="incomplet" label="À renseigner" />
      <Text style={styles.text}>{text}</Text>
    </View>
  );
}

/** Everything here is in the app itself: it opens without network, for every role. */
export default function ProtectionUrgenceScreen() {
  const { goBack } = useSmartBack();
  const { approbation, consignes, numeros } = emergencySheet(doualaToday());
  const call = (numero: string) =>
    void Linking.openURL(`tel:${numero.replace(/ /g, '')}`).catch(() => Alert.alert('Appel impossible', `Composez le ${numero} vous-même.`));

  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader title="Urgence" subtitle="Enfant en danger" onBack={() => void goBack()} />
      <KeyboardAwareScrollView contentContainerStyle={styles.container}>
        <SectionHeader title="Numéros à appeler" />
        {numeros.length === 0 && <ToFill text="Aucun numéro n’est approuvé par la SCPB pour le moment. Cette application n’en propose pas d’autre." />}
        {numeros.map((n) => (
          <View key={`${n.nom}-${n.numero}`} style={styles.card}>
            <Text style={styles.strong}>{n.nom}</Text>
            {n.horaires && <Text style={styles.sub}>{n.horaires}</Text>}
            <PrimaryButton title={`Appeler le ${n.numero}`} semanticIcon="phone" onPress={() => call(n.numero)} />
          </View>
        ))}

        <SectionHeader title="Que faire" />
        {consignes.length === 0 && <ToFill text="Aucune consigne n’est approuvée par la SCPB pour le moment." />}
        {consignes.map((text, i) => (
          <Text key={text} style={styles.text}>{i + 1}. {text}</Text>
        ))}

        {approbation && <IconNote icon="success" text={`Approuvé par ${approbation.par}, ${approbation.fonction}, le ${frenchDay(approbation.le)}.`} />}
        <IconNote icon="offline" text="Cet écran s’ouvre aussi sans réseau. L’application n’appelle et ne prévient personne toute seule." />
      </KeyboardAwareScrollView>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.m, paddingBottom: spacing.xxl, gap: spacing.m },
  card: { backgroundColor: colors.blanc, borderRadius: radius.m, borderWidth: 1, borderColor: colors.bordure, padding: spacing.m, gap: spacing.s },
  strong: { ...typography.presets.titleMedium, color: colors.texte },
  text: { ...typography.presets.bodyMedium, color: colors.texte },
  sub: { ...typography.presets.bodyMedium, color: colors.texteSecondaire },
});
