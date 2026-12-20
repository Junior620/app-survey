import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { SiteListItem } from '@appsurvey/shared';
import { colors, spacing, typography } from '../../theme';
import { haptics } from '../../utils/haptics';
import { listSecteursForSite, type SecteurListItem } from '../../data/repositories/secteursRepository';
import { listSiteCooperatives, type SiteCooperativeListItem } from '../../data/repositories/siteCooperativesRepository';
import { useAuthStore } from '../../stores/useAuthStore';
import { DropdownSelect } from '../common/DropdownSelect';

/** What the administrator chooses for a field agent: one site, one sector, chef or cooperatives. */
export type AssignmentDraft = {
  siteId: string | null;
  secteurId: string | null;
  isChef: boolean;
  coopIds: string[];
};

export const EMPTY_ASSIGNMENT: AssignmentDraft = { siteId: null, secteurId: null, isChef: false, coopIds: [] };

/** Why the choice cannot be saved yet, or null. */
export function assignmentDraftError(draft: AssignmentDraft): string | null {
  if (!draft.siteId) return 'Choisissez le site de l’agent.';
  if (!draft.secteurId) return 'Choisissez le secteur de l’agent.';
  if (!draft.isChef && draft.coopIds.length === 0) return 'Choisissez au moins une coopérative, ou « Agent chef ».';
  return null;
}

/**
 * Site → sector → « Agent chef » (every cooperative of the site, also those added later, and the
 * follow-up of the sector's agents) or « Agent » with the cooperatives he works on.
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
  const [coops, setCoops] = useState<SiteCooperativeListItem[]>([]);

  useEffect(() => {
    let alive = true;
    if (!value.siteId) {
      setSectors([]);
      setCoops([]);
      return;
    }
    void Promise.all([
      listSecteursForSite(accountId, value.siteId).catch(() => [] as SecteurListItem[]),
      listSiteCooperatives(value.siteId).catch(() => [] as SiteCooperativeListItem[]),
    ]).then(([s, c]) => {
      if (!alive) return;
      const active = s.filter((x) => x.status === 'active');
      setSectors(active);
      setCoops(c);
      // A site with a single sector: chosen at once.
      if (!value.secteurId && active.length === 1) onChange({ ...value, secteurId: active[0]!.id });
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId, value.siteId]);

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
      <Text style={styles.title}>Site de l’agent</Text>
      {sites.length === 0 ? (
        <Text style={styles.hint}>Aucun site sur cet appareil. Créez un site ou synchronisez d’abord.</Text>
      ) : (
        <DropdownSelect
          title="Site de l’agent"
          placeholder="Choisir le site"
          value={value.siteId}
          onSelect={(siteId) => {
            if (siteId !== value.siteId) onChange({ siteId, secteurId: null, isChef: value.isChef, coopIds: [] });
          }}
          options={sites.map((site) => ({ value: site.id, label: `${site.code} — ${site.name}` }))}
        />
      )}

      {value.siteId ? (
        <>
          <Text style={styles.title}>Secteur</Text>
          {sectors.length === 0 ? (
            <Text style={styles.hint}>Ce site n’a pas encore de secteur : ajoutez-en un dans « Secteurs » du site.</Text>
          ) : (
            <DropdownSelect
              title="Secteur de l’agent"
              placeholder="Choisir le secteur"
              value={value.secteurId}
              onSelect={(secteurId) => onChange({ ...value, secteurId })}
              options={sectors.map((s) => ({ value: s.id, label: s.code ? `${s.code} — ${s.name}` : s.name }))}
            />
          )}
        </>
      ) : null}

      {value.secteurId ? (
        <>
          <Text style={styles.title}>Fonction</Text>
          {chip(
            'chef',
            'Agent chef',
            value.isChef,
            () => onChange({ ...value, isChef: true, coopIds: [] }),
            'Toutes les coopératives du site, même celles ajoutées plus tard, et le suivi des agents du secteur.'
          )}
          {chip(
            'agent',
            'Agent',
            !value.isChef,
            () => onChange({ ...value, isChef: false }),
            'Seulement les coopératives choisies ci-dessous ; les autres en consultation.'
          )}
          {!value.isChef ? (
            <>
              <Text style={styles.title}>Coopératives de l’agent</Text>
              {coops.length === 0 ? (
                <Text style={styles.hint}>Aucune coopérative sur ce site : ajoutez-les d’abord.</Text>
              ) : (
                <DropdownSelect
                  multiple
                  title="Coopératives de l’agent"
                  placeholder="Choisir une ou plusieurs coopératives"
                  selected={value.coopIds}
                  onChangeMulti={(coopIds) => onChange({ ...value, coopIds })}
                  counterText={(n) =>
                    n === 0 ? 'Cochez une ou plusieurs coopératives' : n === 1 ? '1 coopérative choisie' : `${n} coopératives choisies`
                  }
                  options={coops.map((c) => ({ value: c.id, label: c.code ? `${c.code} — ${c.name}` : c.name }))}
                />
              )}
            </>
          ) : null}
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
