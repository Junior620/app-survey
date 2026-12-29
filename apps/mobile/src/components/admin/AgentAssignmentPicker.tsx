import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { SiteListItem } from '@appsurvey/shared';
import { colors, spacing, typography } from '../../theme';
import { haptics } from '../../utils/haptics';
import { listSecteursForSite, type SecteurListItem } from '../../data/repositories/secteursRepository';
import type { AgentAssignmentInput } from '../../data/adminUsers';
import { useAuthStore } from '../../stores/useAuthStore';
import { DropdownSelect } from '../common/DropdownSelect';

/** What the administrator chooses for a field agent: ADG, or one site and one sector. */
export type AssignmentDraft = {
  siteId: string | null;
  secteurId: string | null;
  isChef: boolean;
};

export const EMPTY_ASSIGNMENT: AssignmentDraft = { siteId: null, secteurId: null, isChef: false };

/** Why the choice cannot be saved yet, or null. */
export function assignmentDraftError(draft: AssignmentDraft): string | null {
  if (draft.isChef) return null;
  if (!draft.siteId) return 'Choisissez le site de l’agent, ou « ADG ».';
  if (!draft.secteurId) return 'Choisissez le secteur de l’agent.';
  return null;
}

/** The choice as the server takes it, or null while it is not complete. */
export function assignmentInput(draft: AssignmentDraft): AgentAssignmentInput | null {
  if (draft.isChef) return { isChef: true };
  return draft.secteurId ? { isChef: false, secteurId: draft.secteurId } : null;
}

/**
 * « ADG » (every site, also those added later, and the follow-up of all the agents) or « Agent »
 * with his site, where he works on every cooperative, and his usual sector.
 */
export function AgentAssignmentPicker({
  sites,
  value,
  onChange,
  error,
}: {
  sites: SiteListItem[];
  value: AssignmentDraft;
  onChange: (next: AssignmentDraft) => void;
  error?: string;
}) {
  const { user, profile } = useAuthStore();
  const accountId = user?.id || profile?.id || 'local-account';
  const [sectors, setSectors] = useState<SecteurListItem[]>([]);

  useEffect(() => {
    let alive = true;
    if (value.isChef || !value.siteId) {
      setSectors([]);
      return;
    }
    void listSecteursForSite(accountId, value.siteId).catch(() => [] as SecteurListItem[]).then((s) => {
      if (!alive) return;
      const active = s.filter((x) => x.status === 'active');
      setSectors(active);
      // A site with a single sector: chosen at once.
      if (!value.secteurId && active.length === 1) onChange({ ...value, secteurId: active[0]!.id });
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId, value.siteId, value.isChef]);

  const chip = (key: string, label: string, on: boolean, onPress: () => void, sub?: string) => (
    <Pressable
      key={key}
      style={[styles.chip, on && styles.chipOn]}
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      accessibilityRole="radio"
      accessibilityState={{ selected: on }}
    >
      <Text style={[styles.chipText, on && styles.chipTextOn]}>{label}</Text>
      {sub ? <Text style={styles.chipSub}>{sub}</Text> : null}
    </Pressable>
  );

  return (
    <View style={styles.box}>
      <Text style={styles.title}>Fonction</Text>
      {chip(
        'adg',
        'ADG',
        value.isChef,
        () => onChange({ ...value, isChef: true }),
        'Tous les sites et toutes les coopératives, même ceux ajoutés plus tard, et le suivi de tous les agents.'
      )}
      {chip(
        'agent',
        'Agent',
        !value.isChef,
        () => onChange({ ...value, isChef: false }),
        'Toutes les coopératives de son site ; les autres sites en consultation.'
      )}

      {!value.isChef ? (
        <>
          <Text style={styles.title}>Site de l’agent</Text>
          {sites.length === 0 ? (
            <Text style={styles.hint}>Aucun site sur cet appareil. Créez un site ou synchronisez d’abord.</Text>
          ) : (
            <DropdownSelect
              title="Site de l’agent"
              placeholder="Choisir le site"
              value={value.siteId}
              onSelect={(siteId) => {
                if (siteId !== value.siteId) onChange({ ...value, siteId, secteurId: null });
              }}
              options={sites.map((site) => ({ value: site.id, label: `${site.code} — ${site.name}` }))}
            />
          )}
        </>
      ) : null}

      {!value.isChef && value.siteId ? (
        <>
          <Text style={styles.title}>Secteur habituel</Text>
          {sectors.length === 0 ? (
            <Text style={styles.hint}>Ce site n’a pas encore de secteur : ajoutez-en un dans « Secteurs » du site.</Text>
          ) : (
            <DropdownSelect
              title="Secteur habituel de l’agent"
              placeholder="Choisir le secteur"
              value={value.secteurId}
              onSelect={(secteurId) => onChange({ ...value, secteurId })}
              options={sectors.map((s) => ({ value: s.id, label: s.code ? `${s.code} — ${s.name}` : s.name }))}
            />
          )}
          <Text style={styles.hint}>Proposé en premier pour un nouveau planteur. Il ne limite pas l’agent.</Text>
        </>
      ) : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: spacing.xs },
  title: {
    ...typography.presets.labelLarge,
    color: colors.texte,
    fontFamily: typography.fontFamily.bold,
    marginTop: spacing.s,
  },
  hint: { ...typography.presets.bodySmall, color: colors.texteSecondaire },
  error: { ...typography.presets.bodySmall, color: colors.erreur },
  chip: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: spacing.m,
    paddingVertical: spacing.xs,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.bordure,
    backgroundColor: colors.blanc,
  },
  chipOn: { borderColor: colors.vert, backgroundColor: colors.vertClair },
  chipText: { ...typography.presets.bodyMedium, color: colors.texte },
  chipTextOn: { color: colors.vertFonce, fontFamily: typography.fontFamily.bold },
  chipSub: { ...typography.presets.bodySmall, color: colors.texteSecondaire, marginTop: 2 },
});
