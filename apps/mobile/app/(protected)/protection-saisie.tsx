import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  FACT_LABELS, FINDING_LABELS, FOLLOWUP_LABELS, MEASURE_STATUS_LABELS, NEXT_MEASURE_STATUS, ORIGIN_LABELS,
  type FactOrigin, type FactValue, type Finding, type FollowupKind, type MeasureStatus,
} from '@appsurvey/shared/src/protection/followup';
import { AppHeader, AppScreen, ChoiceCard, DropdownSelect, EmptyState, FormTextField, IconNote, KeyboardAwareScrollView, PrimaryButton, SecondaryButton, ValidationMessage } from '../../src/components/common';
import { promptUnsavedExit, ROLE_AREAS, RoleGate, Routes, useSmartBack } from '../../src/navigation';
import { caseChanges, contactAtRisk, entryFor, frenchDay, HIDDEN_CHANGE, questionText, restrictsAccess, SPECIALISED_CIRCUIT, VISIT_QUESTIONS } from '../../src/protectionCases/caseView';
import { useFieldCases } from '../../src/protectionCases/device';
import { changeDraft, draftEntry, MEASURE_FIELDS, startDraft, type Draft, type EntryTarget } from '../../src/protectionCases/draft';
import { doualaToday, findingAllowed, typeDay } from '../../src/protectionCases/entryRules';
import { loadFieldCases, newEntryKey, saveFieldEntry } from '../../src/protectionCases/service';
import type { FieldCase, FieldEntry } from '../../src/protectionCases/types';
import { colors, radius, spacing, typography } from '../../src/theme';
import { haptics } from '../../src/utils/haptics';

type Set = (change: Partial<Draft>) => void;
const options = <T extends string>(labels: Record<T, string>, keys = Object.keys(labels) as T[]) => keys.map((value) => ({ value, label: labels[value] }));
const TITLES: Record<EntryTarget['type'], string> = { visit: 'Visite faite', fact: 'Répondre à une question', measure: 'Mettre à jour une mesure' };

function YesNo({ label, value, onChange }: { label: string; value: boolean | undefined; onChange: (v: boolean) => void }) {
  return (
    <ChoiceCard
      label={label}
      selectedValue={value === undefined ? null : value ? 'OUI' : 'NON'}
      onSelect={(v) => onChange(v === 'OUI')}
      choices={[{ value: 'OUI', text: 'Oui' }, { value: 'NON', text: 'Non' }]}
    />
  );
}
function DayField({ label, value, onChange, helper, required = false }: { label: string; value: string; onChange: (v: string) => void; helper?: string; required?: boolean }) {
  return (
    <FormTextField label={label} required={required} value={value} onChangeText={(text) => onChange(typeDay(text))} placeholder="jj/mm/aaaa" helperText={helper} keyboardType="number-pad" maxLength={10} />
  );
}
function Area({ label, value, onChange, max = 1000, required = false }: { label: string; value: string; onChange: (v: string) => void; max?: number; required?: boolean }) {
  return <FormTextField label={label} required={required} value={value} onChangeText={onChange} multiline maxLength={max} />;
}
function Choice({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      {children}
    </View>
  );
}

function VisitFields({ d, set, planned }: { d: Draft; set: Set; planned: boolean }) {
  const visit = d.kind === 'VISITE' || d.kind === 'SECURITE';
  return (
    <>
      <Text style={styles.sub}>Indiquez la vraie date de la visite, même si elle est en retard. Une visite enregistrée ne se modifie plus.</Text>
      {planned ? (
        <Text style={styles.strong}>{FOLLOWUP_LABELS[d.kind]}</Text>
      ) : (
        <Choice label="Type">
          <DropdownSelect title="Type" options={options(FOLLOWUP_LABELS)} value={d.kind} onSelect={(v) => set({ kind: v as FollowupKind })} />
          {d.kind === 'SECURITE' && <Text style={styles.sub}>Possible à tout moment. Elle ne compte pas parmi les deux visites de la résolution.</Text>}
        </Choice>
      )}
      <DayField label="Date réelle" required value={d.doneOn} onChange={(doneOn) => set({ doneOn })} />
      {visit && (
        <>
          {(Object.keys(VISIT_QUESTIONS) as (keyof typeof VISIT_QUESTIONS)[]).map((k) => (
            <React.Fragment key={k}>
              <YesNo label={VISIT_QUESTIONS[k]} value={d[k]} onChange={(v) => set({ [k]: v })} />
              {k === 'dangerNow' && d.dangerNow && <EmergencyLink />}
            </React.Fragment>
          ))}
          <ChoiceCard
            label="Constat sur toute la période"
            selectedValue={d.finding ?? null}
            onSelect={(v) => set({ finding: v as Finding })}
            choices={(Object.keys(FINDING_LABELS) as Finding[]).filter((f) => findingAllowed(f, d)).map((value) => ({ value, text: FINDING_LABELS[value] }))}
          />
          {!findingAllowed('ABSENCE', d) && <Text style={styles.sub}>« Pas de travail constaté » se choisit seulement si l’enfant a été entendu en personne et ne travaille pas ailleurs.</Text>}
          <Area label="École (facultatif)" max={500} value={d.schooling} onChange={(schooling) => set({ schooling })} />
          <Area label="Aide vraiment reçue (facultatif)" max={500} value={d.support} onChange={(support) => set({ support })} />
        </>
      )}
      <Area label="Prochaines étapes (facultatif)" value={d.nextSteps} onChange={(nextSteps) => set({ nextSteps })} />
      <Area label="Note (facultatif, sans récit détaillé)" max={2000} value={d.note} onChange={(note) => set({ note })} />
    </>
  );
}

function FactFields({ d, set, factKey }: { d: Draft; set: Set; factKey: string }) {
  return (
    <>
      <ChoiceCard
        label={questionText(factKey)}
        selectedValue={d.value ?? null}
        onSelect={(v) => set({ value: v as FactValue })}
        choices={(Object.keys(FACT_LABELS) as FactValue[]).map((value) => ({ value, text: FACT_LABELS[value] }))}
      />
      {d.value === 'OUI' && restrictsAccess(factKey) && (
        <View style={styles.alert} accessibilityRole="alert">
          <IconNote icon="lock" tone="warning" text="L’accès au dossier sera limité au circuit de protection spécialisée dès l’envoi. Vous ne pourrez peut-être plus l’ouvrir." />
          <IconNote icon="priorityHigh" tone="warning" text={SPECIALISED_CIRCUIT} />
          <EmergencyLink />
        </View>
      )}
      <Choice label="D’où vient la réponse ?">
        <DropdownSelect title="D’où vient la réponse ?" placeholder="Choisir" options={options(ORIGIN_LABELS)} value={d.origin ?? null} onSelect={(v) => set({ origin: v as FactOrigin })} />
      </Choice>
      <DayField label="Date du constat" required value={d.factOn} onChange={(factOn) => set({ factOn })} />
      <Area label="Note courte (facultatif, sans récit détaillé)" value={d.note} onChange={(note) => set({ note })} />
    </>
  );
}

function MeasureFields({ d, set, c, itemId }: { d: Draft; set: Set; c: FieldCase; itemId: string }) {
  const m = c.measures.find((x) => x.id === itemId);
  if (!m) return <ValidationMessage message="Cette mesure n’est plus dans le plan." />;
  const asked = d.status ? MEASURE_FIELDS[d.status] : [];
  const already = (iso: string | null) => (iso ? `Déjà noté : ${frenchDay(iso)}. Laissez vide pour ne pas le changer.` : undefined);
  return (
    <>
      <Text style={styles.strong}>{m.title}</Text>
      <Text style={styles.sub}>État actuel : {MEASURE_STATUS_LABELS[m.status].toLowerCase()}</Text>
      <Choice label="Où en est la mesure ?">
        <DropdownSelect title="Où en est la mesure ?" placeholder="Choisir" options={options(MEASURE_STATUS_LABELS, NEXT_MEASURE_STATUS[m.status])} value={d.status ?? null} onSelect={(v) => set({ status: v as MeasureStatus })} />
      </Choice>
      {asked.includes('blockReason') && <Area label="Qu’est-ce qui bloque ?" required={!m.blockReason} value={d.blockReason} onChange={(blockReason) => set({ blockReason })} />}
      {asked.includes('effectiveOn') && <DayField label="Date où l’action a vraiment eu lieu" required={!m.effectiveOn} helper={already(m.effectiveOn)} value={d.effectiveOn} onChange={(effectiveOn) => set({ effectiveOn })} />}
      {asked.includes('result') && <Area label={d.status === 'VERIFIEE' ? 'Résultat constaté pour l’enfant' : 'Résultat constaté pour l’enfant (facultatif)'} required={d.status === 'VERIFIEE' && !m.result} value={d.result} onChange={(result) => set({ result })} />}
      {asked.includes('setAsideReason') && <Area label="Pourquoi écarter cette mesure ?" required value={d.setAsideReason} onChange={(setAsideReason) => set({ setAsideReason })} />}
      {asked.includes('replacement') && m.essential && <Area label="Cette action est essentielle. Quelle solution sûre la remplace ?" required value={d.replacement} onChange={(replacement) => set({ replacement })} />}
      {asked.includes('nextCheckOn') && <DayField label="Prochain contrôle (facultatif)" helper={already(m.nextCheckOn)} value={d.nextCheckOn} onChange={(nextCheckOn) => set({ nextCheckOn })} />}
    </>
  );
}

function EmergencyLink() {
  const router = useRouter();
  return <SecondaryButton title="Ouvrir l’écran d’urgence" icon="alert-octagon-outline" onPress={() => router.push(Routes.protectionUrgence as never)} />;
}

function EntryForm({ opened, target, correcting }: { opened: FieldCase; target: EntryTarget; correcting: FieldEntry | undefined }) {
  const router = useRouter();
  const { cases, entries } = useFieldCases();
  const today = doualaToday();
  /** The version the person has read. Moves only when they have been shown what changed. */
  const [read, setRead] = useState(opened);
  const [changes, setChanges] = useState<string[]>(correcting?.status === 'CONFLIT' ? correcting.changes : []);
  const [draft, setDraft] = useState(() => startDraft(target, opened, today, correcting));
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  // One key per form: two taps on « Enregistrer » make one entry.
  const [key] = useState(newEntryKey);
  // A second tap comes before the button is drawn as disabled: it must not leave the screen twice.
  const busy = useRef(false);

  const { goBack } = useSmartBack({
    onDirtyExit: () =>
      promptUnsavedExit({
        isDirty: dirty,
        onDiscard: () => leave(),
      }),
  });
  const leave = () => {
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: Routes.protectionDossier, params: { caseId: read.id } } as never);
  };
  const set: Set = (change) => {
    setDraft((d) => changeDraft(d, change));
    setDirty(true);
    setError('');
  };

  const save = async () => {
    if (busy.current) return;
    const built = draftEntry(target, draft, read, today);
    if ('error' in built) {
      haptics.notificationError();
      setError(built.error);
      return;
    }
    busy.current = true;
    setSaving(true);
    try {
      const result = await saveFieldEntry({ key, caseId: read.id, readVersion: read.version, content: built.content, ...(correcting ? { replaces: correcting.key } : {}) });
      if (result === 'OK') {
        haptics.notificationSuccess();
        leave();
        return;
      }
      haptics.notificationError();
      if (result === 'CHANGED') {
        const now = useFieldCases.getState().cases.find((x) => x.id === read.id);
        if (now) {
          const found = caseChanges(read, now);
          setChanges(found.length ? found : [HIDDEN_CHANGE]);
          setRead(now);
        }
        setError('Le dossier a changé pendant votre saisie. Relisez les changements en haut, puis enregistrez de nouveau.');
      } else if (result === 'GONE') setError('Ce dossier ne vous est plus confié. Rien n’a été enregistré.');
      else if (result === 'ALREADY') setError('Une saisie existe déjà sur ce téléphone pour ce point. Corrigez-la depuis le dossier.');
      else setError('Votre première saisie vient de partir. Attendez la réponse du serveur, puis regardez le dossier.');
    } catch {
      setError('Le téléphone n’a pas pu enregistrer. Votre saisie est encore à l’écran : réessayez.');
    } finally {
      setSaving(false);
    }
    busy.current = false;
  };

  const live = cases.find((x) => x.id === read.id);
  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader title={correcting ? 'Corriger ma saisie' : TITLES[target.type]} subtitle={[read.firstName, read.childRef].filter(Boolean).join(' · ')} onBack={() => void goBack()} />
      <KeyboardAwareScrollView contentContainerStyle={styles.container}>
        {changes.length > 0 && (
          <View style={styles.alert} accessibilityRole="alert">
            <IconNote icon="warning" tone="warning" text="Le dossier a changé. Relisez avant d’enregistrer :" />
            {changes.map((c) => (
              <Text key={c} style={styles.text}>• {c}</Text>
            ))}
          </View>
        )}
        {target.type === 'visit' && contactAtRisk(read, entries) && (
          <View style={styles.alert} accessibilityRole="alert">
            <IconNote icon="priorityHigh" tone="warning" text={SPECIALISED_CIRCUIT} />
          </View>
        )}
        {target.type === 'visit' && <VisitFields d={draft} set={set} planned={target.itemId !== null} />}
        {target.type === 'fact' && <FactFields d={draft} set={set} factKey={target.key} />}
        {target.type === 'measure' && <MeasureFields d={draft} set={set} c={read} itemId={target.itemId} />}
        {!live && <ValidationMessage message="Ce dossier n’est plus sur ce téléphone. Votre saisie ne peut pas être enregistrée." />}
        <ValidationMessage message={error} />
        <PrimaryButton title="Enregistrer sur le téléphone" semanticIcon="saveLocal" loading={saving} disabled={!live} onPress={() => void save()} />
        <IconNote icon="cloudUpload" text="Votre saisie part vers le serveur dès qu’il y a du réseau. Elle est contrôlée avant d’être ajoutée au dossier." />
      </KeyboardAwareScrollView>
    </AppScreen>
  );
}

function EntryScreen() {
  const router = useRouter();
  const { caseId, type, item, replaces } = useLocalSearchParams<{ caseId: string; type: string; item?: string; replaces?: string }>();
  const { ready, cases, entries } = useFieldCases();
  useFocusEffect(
    useCallback(() => {
      if (!useFieldCases.getState().ready) void loadFieldCases();
    }, [])
  );
  const target = useMemo<EntryTarget | null>(
    () => (type === 'visit' ? { type, itemId: item || null } : type === 'fact' && item ? { type, key: item } : type === 'measure' && item ? { type, itemId: item } : null),
    [type, item]
  );
  // What the form starts from is fixed when it opens: a download must not change it under the person's hands.
  const [start, setStart] = useState<{ c: FieldCase; correcting: FieldEntry | undefined } | null>(null);
  useEffect(() => {
    if (start || !ready || !target) return;
    const c = cases.find((x) => x.id === caseId);
    if (!c) return;
    const correcting = replaces ? entries.find((e) => e.key === replaces) : item ? entryFor(entries, c.id, target.type, item) : undefined;
    if (replaces && !correcting) return;
    if (correcting?.status === 'EN_ENVOI') {
      Alert.alert('Envoi en cours', 'Votre saisie vient de partir. Attendez la réponse du serveur.');
      router.back();
      return;
    }
    setStart({ c, correcting });
  }, [start, ready, target, cases, entries, caseId, item, replaces, router]);

  const missing = ready && (!target || !cases.some((x) => x.id === caseId) || (!!replaces && !entries.some((e) => e.key === replaces)));
  if (start && target) return <EntryForm opened={start.c} target={target} correcting={start.correcting} />;
  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader title="Saisie" />
      {missing ? <EmptyState semanticIcon="lock" title="Rien à saisir ici" description="Ce dossier ou cette saisie n’est plus sur ce téléphone." actionTitle="Mes dossiers" onAction={() => router.replace(Routes.protectionDossiers as never)} /> : <ActivityIndicator color={colors.vert} />}
    </AppScreen>
  );
}

export default function ProtectionSaisieScreen() {
  return (
    <RoleGate allow={ROLE_AREAS.protectionCases}>
      <EntryScreen />
    </RoleGate>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.m, paddingBottom: spacing.xxl, gap: spacing.m },
  alert: { backgroundColor: colors.ambreClair, borderRadius: radius.m, borderWidth: 1, borderColor: colors.attention, padding: spacing.m, gap: spacing.s },
  field: { gap: spacing.xs },
  label: { ...typography.presets.labelLarge, color: colors.texte },
  strong: { ...typography.presets.titleMedium, color: colors.texte },
  text: { ...typography.presets.bodyMedium, color: colors.texte },
  sub: { ...typography.presets.bodyMedium, color: colors.texteSecondaire },
});
