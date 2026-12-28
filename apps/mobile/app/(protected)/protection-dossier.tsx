import React, { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  FACT_LABELS, FINDING_LABELS, FOLLOWUP_LABELS, FOLLOWUP_STATE_LABELS, MEASURE_STATUS_LABELS, NEXT_MEASURE_STATUS, ORIGIN_LABELS, PRIORITY_LABELS, RULE_TITLES, sexLabel, STATUS_LABELS,
} from '@appsurvey/shared/src/protection/followup';
import { AppHeader, AppScreen, EmptyState, IconNote, KeyboardAwareScrollView, PrimaryButton, SecondaryButton, SectionHeader, StatusChip } from '../../src/components/common';
import { EntryCard } from '../../src/components/protectionCases/EntryCard';
import { FieldNotices } from '../../src/components/protectionCases/FieldNotices';
import { ROLE_AREAS, RoleGate, Routes, useSmartBack } from '../../src/navigation';
import { contactAtRisk, entryFor, frenchDay, isWaiting, openQuestions, questionText, SPECIALISED_CIRCUIT } from '../../src/protectionCases/caseView';
import { useFieldCases } from '../../src/protectionCases/device';
import { loadFieldCases, syncFieldCases } from '../../src/protectionCases/service';
import type { EntryContent } from '../../src/protectionCases/types';
import { colors, radius, spacing, typography } from '../../src/theme';

function Fact({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return null;
  return (
    <Text style={styles.text}>
      <Text style={styles.label}>{label} : </Text>
      {value}
    </Text>
  );
}

function CaseScreen() {
  const router = useRouter();
  const { goBack } = useSmartBack();
  const { caseId } = useLocalSearchParams<{ caseId: string }>();
  const { ready, cases, entries } = useFieldCases();
  const c = cases.find((x) => x.id === caseId);
  const [allQuestions, setAllQuestions] = useState(false);

  useFocusEffect(
    useCallback(() => {
      void loadFieldCases().then(() => syncFieldCases());
    }, [])
  );

  if (!c) {
    return (
      <AppScreen padding={0} backgroundColor={colors.fond}>
        <AppHeader title="Dossier" onBack={() => void goBack()} />
        {ready ? (
          <EmptyState semanticIcon="lock" title="Ce dossier n’est plus sur ce téléphone" description="Il ne vous est plus confié, ou il n’est plus suivi." actionTitle="Mes dossiers" onAction={() => router.replace(Routes.protectionDossiers as never)} />
        ) : (
          <ActivityIndicator color={colors.vert} />
        )}
      </AppScreen>
    );
  }

  const mine = entries.filter((e) => e.caseId === c.id);
  const toDecide = mine.filter((e) => !isWaiting(e));
  const waiting = mine.filter(isWaiting);
  const open = (type: EntryContent['type'], item = '') => router.push({ pathname: Routes.protectionSaisie, params: { caseId: c.id, type, item } } as never);
  const questions = openQuestions(c, entries);
  // What decides about safety first; the long list stays one tap away.
  const first = questions.filter((q) => q.first);
  const asked = allQuestions || first.length === 0 ? questions : first;
  const planned = c.followups.filter((f) => !f.doneOn);
  const done = c.followups.filter((f) => f.doneOn).sort((a, b) => b.doneOn!.localeCompare(a.doneOn!));
  const age = c.ageAtHouseholdVisit == null ? null : `${c.ageAtHouseholdVisit} ans à l’enquête du ménage`;

  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader title={c.firstName ?? 'Prénom non connu'} subtitle={c.childRef} onBack={() => void goBack()} />
      <KeyboardAwareScrollView contentContainerStyle={styles.container}>
        <FieldNotices />
        {contactAtRisk(c, entries) && (
          <View style={styles.alert} accessibilityRole="alert">
            <IconNote icon="priorityHigh" tone="warning" text={SPECIALISED_CIRCUIT} />
          </View>
        )}
        {toDecide.map((e) => (
          <EntryCard key={e.key} entry={e} c={c} />
        ))}

        <View style={styles.card}>
          <View style={styles.chips}>
            <StatusChip status="brouillon" label={STATUS_LABELS[c.status]} />
            <StatusChip status={c.priority === 'IMMEDIATE' || c.urgent ? 'rejete' : 'encours'} label={`Priorité : ${PRIORITY_LABELS[c.priority].toLowerCase()}`} />
          </View>
          <Fact label="Enfant" value={[sexLabel(c.sex), age].filter(Boolean).join(', ')} />
          <Fact label="Planteur" value={[c.planterName, c.planterCode].filter(Boolean).join(' · ')} />
          <Fact label="Lieu" value={[c.siteName, c.secteurName].filter(Boolean).join(' · ')} />
          <Fact label="Zone des faits" value={c.zoneName} />
          <Fact label="Suivi" value={c.followupState === 'NORMAL' ? null : FOLLOWUP_STATE_LABELS[c.followupState]} />
          <Fact label="Cas identifié le" value={c.identifiedOn && frenchDay(c.identifiedOn)} />
          <Fact label="À examiner avant le" value={c.dueOn && frenchDay(c.dueOn)} />
          {c.nextDue && <IconNote icon="calendar" tone={c.late ? 'warning' : 'neutral'} text={`${c.late ? 'En retard' : 'Prochaine échéance'} : ${frenchDay(c.nextDue)}`} />}
          {c.restricted && <IconNote icon="lock" text="Accès restreint. Seuls le circuit de protection spécialisée et la personne en charge peuvent ouvrir ce dossier." />}
        </View>

        {c.may.support && <PrimaryButton title="Enregistrer une visite faite" semanticIcon="visit" onPress={() => open('visit')} />}
        <SecondaryButton title="Urgence" icon="alert-octagon-outline" onPress={() => router.push(Routes.protectionUrgence as never)} />

        {waiting.length > 0 && <SectionHeader title="Sur ce téléphone" subtitle="Pas encore sur le serveur." />}
        {waiting.map((e) => (
          <EntryCard key={e.key} entry={e} c={c} />
        ))}

        {c.motifs.length > 0 && (
          <>
            <SectionHeader title="Pourquoi ce dossier existe" />
            <View style={styles.card}>
              {c.motifs.map((m, i) => (
                <Text key={`${m.regle}-${i}`} style={styles.text}>
                  • {RULE_TITLES[m.regle] ?? m.regle} ({frenchDay(m.on)})
                </Text>
              ))}
            </View>
          </>
        )}

        {questions.length > 0 && (
          <>
            <SectionHeader title="Questions à poser" subtitle={c.may.qualify ? 'Seulement si c’est sans risque pour l’enfant, et une seule fois.' : 'Votre rôle ne permet pas de répondre aux questions.'} />
            {asked.map((q) => (
              <View key={q.key} style={styles.card}>
                <Text style={styles.strong}>{q.text}</Text>
                {q.answer === 'INCONNU' && <Text style={styles.sub}>Dernière réponse : ne sait pas</Text>}
                {c.may.qualify && <SecondaryButton title="Répondre" icon="pencil-outline" accessibilityLabel={`Répondre : ${q.text}`} onPress={() => open('fact', q.key)} />}
              </View>
            ))}
            {asked.length < questions.length && <SecondaryButton title={`Voir les autres questions (${questions.length - asked.length})`} icon="chevron-down" onPress={() => setAllQuestions(true)} />}
          </>
        )}
        {c.facts.length > 0 && (
          <>
            <SectionHeader title="Réponses déjà connues" />
            <View style={styles.card}>
              {c.facts.map((f) => (
                <Text key={f.key} style={styles.text}>
                  • {questionText(f.key)} <Text style={styles.label}>{FACT_LABELS[f.value]}</Text> ({ORIGIN_LABELS[f.origin].toLowerCase()}, {frenchDay(f.factOn)})
                </Text>
              ))}
            </View>
          </>
        )}

        <SectionHeader title="Mesures du plan" />
        {c.measures.length === 0 && <Text style={styles.sub}>Aucune mesure. Le plan se prépare dans le portail.</Text>}
        {c.measures.map((m) => (
          <View key={m.id} style={styles.card}>
            <Text style={styles.strong}>{m.title}</Text>
            <View style={styles.chips}>
              <StatusChip status={m.status === 'VERIFIEE' ? 'valide' : m.status === 'BLOQUEE' ? 'rejete' : 'encours'} label={MEASURE_STATUS_LABELS[m.status]} />
              {m.essential && <StatusChip status="brouillon" label="Essentielle" />}
            </View>
            <Fact label="But" value={m.objective} />
            <Fact label="Responsable" value={m.ownerName} />
            <Fact label="Service" value={m.provider} />
            <Fact label="À faire avant le" value={m.dueOn && frenchDay(m.dueOn)} />
            <Fact label="Prochain contrôle" value={m.nextCheckOn && frenchDay(m.nextCheckOn)} />
            <Fact label="Faite le" value={m.effectiveOn && frenchDay(m.effectiveOn)} />
            <Fact label="Ce qui bloque" value={m.status === 'BLOQUEE' ? m.blockReason : null} />
            <Fact label="Résultat constaté" value={m.result} />
            {c.may.support && NEXT_MEASURE_STATUS[m.status].length > 0 && !entryFor(entries, c.id, 'measure', m.id) && (
              <SecondaryButton title="Mettre à jour" icon="pencil-outline" accessibilityLabel={`Mettre à jour : ${m.title}`} onPress={() => open('measure', m.id)} />
            )}
          </View>
        ))}

        <SectionHeader title="Visites et suivi" />
        {c.followups.length === 0 && <Text style={styles.sub}>Aucune visite prévue ni enregistrée.</Text>}
        {planned.map((f) => (
          <View key={f.id} style={styles.card}>
            <Text style={styles.strong}>{FOLLOWUP_LABELS[f.kind]}</Text>
            <Fact label="Prévue le" value={frenchDay(f.plannedOn)} />
            {c.may.support && !entryFor(entries, c.id, 'visit', f.id) && (
              <SecondaryButton title="Enregistrer cette visite" icon="clipboard-text-outline" onPress={() => open('visit', f.id)} />
            )}
          </View>
        ))}
        {done.map((f) => (
          <View key={f.id} style={styles.card}>
            <Text style={styles.strong}>{FOLLOWUP_LABELS[f.kind]} du {frenchDay(f.doneOn)}</Text>
            <Fact label="Constat" value={f.finding && FINDING_LABELS[f.finding]} />
            {f.dangerNow && <IconNote icon="warning" tone="warning" text="Danger signalé ce jour-là" />}
            {f.finding && !(f.inPerson && f.childInterviewed) && <Text style={styles.sub}>Sans entretien en personne avec l’enfant : cette visite ne compte pas pour la résolution.</Text>}
          </View>
        ))}

        <IconNote icon="info" text="Confirmer, résoudre ou clore un cas se décide dans le portail, jamais sur le téléphone." />
      </KeyboardAwareScrollView>
    </AppScreen>
  );
}

export default function ProtectionDossierScreen() {
  return (
    <RoleGate allow={ROLE_AREAS.protectionCases}>
      <CaseScreen />
    </RoleGate>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.m, paddingBottom: spacing.xxl, gap: spacing.m },
  card: { backgroundColor: colors.blanc, borderRadius: radius.m, borderWidth: 1, borderColor: colors.bordure, padding: spacing.m, gap: spacing.s },
  alert: { backgroundColor: colors.ambreClair, borderRadius: radius.m, borderWidth: 1, borderColor: colors.attention, padding: spacing.m },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  text: { ...typography.presets.bodyMedium, color: colors.texte },
  label: { fontFamily: typography.fontFamily.semibold },
  strong: { ...typography.presets.titleSmall, color: colors.texte },
  sub: { ...typography.presets.bodyMedium, color: colors.texteSecondaire },
});
