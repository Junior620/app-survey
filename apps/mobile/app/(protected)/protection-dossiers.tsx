import React, { useCallback } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { PRIORITY_LABELS, STATUS_LABELS } from '@appsurvey/shared/src/protection/followup';
import { AppHeader, AppScreen, EmptyState, IconNote, KeyboardAwareScrollView, PrimaryButton, SecondaryButton, SectionHeader, StatusChip } from '../../src/components/common';
import { EntryCard } from '../../src/components/protectionCases/EntryCard';
import { FieldNotices } from '../../src/components/protectionCases/FieldNotices';
import { ROLE_AREAS, RoleGate, Routes, useSmartBack } from '../../src/navigation';
import { casePlace, caseTitle, frenchDay, isWaiting, sortCases } from '../../src/protectionCases/caseView';
import { useFieldCases } from '../../src/protectionCases/device';
import { loadFieldCases, syncFieldCases } from '../../src/protectionCases/service';
import type { FieldCase, FieldEntry } from '../../src/protectionCases/types';
import { colors, radius, spacing, typography } from '../../src/theme';
import { haptics } from '../../src/utils/haptics';

const downloaded = (iso: string | null): string => {
  if (!iso) return 'Pas encore téléchargés';
  const at = new Date(iso);
  const two = (n: number) => String(n).padStart(2, '0');
  return `Mis à jour le ${two(at.getDate())}/${two(at.getMonth() + 1)}/${at.getFullYear()} à ${two(at.getHours())}:${two(at.getMinutes())}`;
};

function CaseRow({ c, entries, onPress }: { c: FieldCase; entries: FieldEntry[]; onPress: () => void }) {
  const toDecide = entries.filter((e) => !isWaiting(e)).length;
  const waiting = entries.length - toDecide;
  const place = casePlace(c);
  return (
    <Pressable style={({ pressed }) => [styles.row, pressed && styles.pressed]} onPress={onPress} accessibilityRole="button">
      <View style={styles.rowHead}>
        <Text style={styles.rowTitle}>{caseTitle(c)}</Text>
        <StatusChip status={c.priority === 'IMMEDIATE' || c.urgent ? 'rejete' : c.priority === 'ELEVEE' ? 'encours' : 'brouillon'} label={`Priorité : ${PRIORITY_LABELS[c.priority].toLowerCase()}`} />
      </View>
      {place !== '' && <Text style={styles.sub}>{place}</Text>}
      <Text style={styles.sub}>{STATUS_LABELS[c.status]}</Text>
      {c.nextDue && <IconNote icon="calendar" tone={c.late ? 'warning' : 'neutral'} text={`${c.late ? 'En retard' : 'Prochaine échéance'} : ${frenchDay(c.nextDue)}`} />}
      {toDecide > 0 && <IconNote icon="warning" tone="warning" text={toDecide === 1 ? 'Une saisie attend votre décision' : `${toDecide} saisies attendent votre décision`} />}
      {waiting > 0 && <IconNote icon="pending" text={waiting === 1 ? 'Une saisie en attente d’envoi' : `${waiting} saisies en attente d’envoi`} />}
    </Pressable>
  );
}

function CasesScreen() {
  const router = useRouter();
  const { goBack } = useSmartBack();
  const { ready, unavailable, cases, entries, lastPullAt, syncing } = useFieldCases();

  useFocusEffect(
    useCallback(() => {
      void loadFieldCases().then(() => syncFieldCases({ force: true }));
    }, [])
  );

  // The case left the phone, not what the person wrote on it.
  const orphans = entries.filter((e) => !cases.some((c) => c.id === e.caseId));

  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader title="Mes dossiers de protection" subtitle={downloaded(lastPullAt)} onBack={() => void goBack()} />
      <KeyboardAwareScrollView contentContainerStyle={styles.container}>
        <FieldNotices />
        <PrimaryButton title="Mettre à jour" semanticIcon="refresh" loading={syncing} onPress={() => void syncFieldCases({ force: true })} />
        <SecondaryButton title="Urgence" icon="alert-octagon-outline" onPress={() => router.push(Routes.protectionUrgence as never)} />

        {orphans.length > 0 && (
          <>
            <SectionHeader title="Saisies à transmettre" subtitle="Ces dossiers ne vous sont plus confiés." />
            {orphans.map((e) => (
              <EntryCard key={e.key} entry={e} c={null} />
            ))}
          </>
        )}

        {!ready && !unavailable ? (
          <ActivityIndicator color={colors.vert} />
        ) : cases.length === 0 ? (
          <EmptyState
            semanticIcon="shield"
            title={lastPullAt ? 'Aucun dossier confié' : 'Aucun dossier sur ce téléphone'}
            description={lastPullAt ? 'Les dossiers qui vous sont confiés dans le portail apparaîtront ici.' : 'Connectez-vous au réseau, puis touchez « Mettre à jour ».'}
          />
        ) : (
          sortCases(cases).map((c) => (
            <CaseRow
              key={c.id}
              c={c}
              entries={entries.filter((e) => e.caseId === c.id)}
              onPress={() => {
                haptics.selection();
                router.push({ pathname: Routes.protectionDossier, params: { caseId: c.id } } as never);
              }}
            />
          ))
        )}
        <IconNote icon="lock" text="Seuls les dossiers qui vous sont confiés sont sur ce téléphone, chiffrés. Ils sont effacés quand vous vous déconnectez." />
      </KeyboardAwareScrollView>
    </AppScreen>
  );
}

export default function ProtectionDossiersScreen() {
  return (
    <RoleGate allow={ROLE_AREAS.protectionCases}>
      <CasesScreen />
    </RoleGate>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.m, paddingBottom: spacing.xxl, gap: spacing.m },
  row: { backgroundColor: colors.blanc, borderRadius: radius.m, borderWidth: 1, borderColor: colors.bordure, padding: spacing.m, gap: spacing.xs },
  pressed: { opacity: 0.85 },
  rowHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.xs },
  rowTitle: { ...typography.presets.titleMedium, color: colors.texte },
  sub: { ...typography.presets.bodyMedium, color: colors.texteSecondaire },
});
