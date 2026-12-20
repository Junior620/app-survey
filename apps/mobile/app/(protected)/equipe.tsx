import React, { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { AppHeader, AppScreen, EmptyState, SemanticIcon } from '../../src/components/common';
import { colors, radius, spacing, typography } from '../../src/theme';
import { getDatabase, getSiteById, listSecteursForSite } from '../../src/data';
import { useMyAssignment, useSiteAccess } from '../../src/data/siteAccess';
import { sectorTeam } from '../../src/data/siteAccessRules';
import { teamProgress, type MemberProgress, type TeamCoop } from '../../src/data/teamProgress';
import { getActiveCampaign } from '../../src/data/repositories/campaignsRepository';
import { listSiteCooperatives } from '../../src/data/repositories/siteCooperativesRepository';
import { ANNUAL_EXPLOITATION_QUESTIONNAIRE_ID } from '../../src/survey/annual/exploitationAgricole';
import { useAuthStore } from '../../src/stores/useAuthStore';
import { useSmartBack } from '../../src/navigation';
import { plural } from '../../src/utils/format';

/**
 * « Mon équipe »: the agent chef follows the agents of his sector — their cooperatives, how many
 * of their planters gave consent and have their annual survey finalized, and their last activity.
 * Counted on this phone's copy of the cooperative, so as fresh as the last synchronisation.
 */
export default function EquipeScreen() {
  const { goBack } = useSmartBack();
  const chef = useMyAssignment();
  const team = useSiteAccess((s) => s.team);
  const { user, profile } = useAuthStore();
  const accountId = user?.id || profile?.id || 'local-account';

  const [loading, setLoading] = useState(true);
  const [members, setMembers] = useState<MemberProgress[]>([]);
  const [uncovered, setUncovered] = useState<TeamCoop[]>([]);
  const [place, setPlace] = useState('');
  const [campaignName, setCampaignName] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        if (!chef?.isChef) {
          setLoading(false);
          return;
        }
        setLoading(true);
        try {
          const db = await getDatabase();
          const [coops, sectors, site, campaign, planters, consents, responses] = await Promise.all([
            listSiteCooperatives(chef.siteId).catch(() => []),
            listSecteursForSite(accountId, chef.siteId).catch(() => []),
            getSiteById(accountId, chef.siteId).catch(() => null),
            getActiveCampaign().catch(() => null),
            db.getAllAsync<{ id: string; secteur_id: string; site_cooperative_id: string | null }>(
              `SELECT id, secteur_id, site_cooperative_id FROM planteurs WHERE site_id = ? AND status <> 'archived'`,
              [chef.siteId]
            ),
            db.getAllAsync<{ planteur_id: string }>(`SELECT DISTINCT planteur_id FROM survey_consents WHERE status = 'accepted'`),
            db.getAllAsync<{
              account_id: string;
              target_id: string | null;
              template_key: string;
              business_status: string;
              updated_at: string;
              campaign_id: string | null;
            }>(
              `SELECT account_id, target_id, template_key, business_status, updated_at, campaign_id
               FROM survey_responses WHERE site_id = ?`,
              [chef.siteId]
            ),
          ]);
          if (!alive) return;
          const result = teamProgress({
            members: [chef, ...sectorTeam(team ?? [], chef)],
            coops: coops.map((c) => ({ id: c.id, name: c.code ? `${c.code} — ${c.name}` : c.name })),
            planters: planters.map((p) => ({ id: p.id, secteurId: p.secteur_id, siteCooperativeId: p.site_cooperative_id })),
            consentedPlanterIds: new Set(consents.map((c) => c.planteur_id)),
            responses: responses.map((r) => ({
              accountId: r.account_id,
              targetId: r.target_id,
              templateKey: r.template_key,
              status: r.business_status,
              updatedAt: r.updated_at,
              campaignId: r.campaign_id,
            })),
            annualTemplateKey: ANNUAL_EXPLOITATION_QUESTIONNAIRE_ID,
            campaignId: campaign?.id ?? null,
          });
          setMembers(result.members);
          setUncovered(result.uncoveredCoops);
          const sector = sectors.find((s) => s.id === chef.secteurId);
          setPlace([sector?.name || sector?.code, site?.name].filter(Boolean).join(' · '));
          setCampaignName(campaign?.name ?? null);
        } finally {
          if (alive) setLoading(false);
        }
      })();
      return () => {
        alive = false;
      };
    }, [accountId, chef, team])
  );

  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader title="Mon équipe" subtitle={place || undefined} onBack={() => void goBack()} />
      {loading ? (
        <ActivityIndicator color={colors.vert} style={{ marginTop: spacing.xl }} />
      ) : !chef?.isChef ? (
        <EmptyState
          semanticIcon="profile"
          title="Réservé à l’agent chef"
          description="L’administrateur désigne l’agent chef d’un secteur ; lui seul suit ici les agents de son secteur."
        />
      ) : (
        <ScrollView contentContainerStyle={styles.container}>
          <Text style={styles.note}>
            {campaignName ? `${campaignName}. ` : ''}Chiffres de la dernière synchronisation : synchronisez pour voir le
            travail récent des agents.
          </Text>
          {members.length <= 1 ? (
            <Text style={styles.note}>Aucun autre agent n’est encore affecté à votre secteur.</Text>
          ) : null}
          {uncovered.length > 0 && members.length > 1 ? (
            <View style={styles.warning} accessibilityRole="alert">
              <SemanticIcon name="warning" size={18} color={colors.attention} />
              <Text style={styles.warningText}>
                Sans agent : {uncovered.map((c) => c.name).join(', ')}. Vous seul couvrez{' '}
                {uncovered.length > 1 ? 'ces coopératives' : 'cette coopérative'}.
              </Text>
            </View>
          ) : null}
          {members.map((m) => (
            <MemberCard key={m.member.profileId} progress={m} isMe={m.member.profileId === chef.profileId} />
          ))}
        </ScrollView>
      )}
    </AppScreen>
  );
}

function MemberCard({ progress, isMe }: { progress: MemberProgress; isMe: boolean }) {
  const { member, planters } = progress;
  return (
    <View style={styles.card}>
      <View style={styles.cardHead}>
        <Text style={styles.name}>{isMe ? `${member.fullName} (vous)` : member.fullName}</Text>
        {member.isChef ? <Text style={styles.tag}>Agent chef</Text> : null}
      </View>
      <Text style={styles.meta}>
        {member.isChef
          ? 'Toutes les coopératives du secteur'
          : progress.cooperatives.map((c) => c.name).join(', ') || 'Aucune coopérative'}
      </Text>
      <Text style={styles.meta}>{plural(planters, 'planteur')}</Text>
      <Bar label="Consentement recueilli" done={progress.consented} total={planters} />
      <Bar label="Enquête annuelle finalisée" done={progress.annualDone} total={planters} />
      <Text style={styles.meta}>
        {plural(progress.submittedByMember, 'enquête finalisée', 'enquêtes finalisées')} par{' '}
        {isMe ? 'vous' : 'l’agent'}
        {progress.lastActivity ? ` · dernière activité le ${shortDate(progress.lastActivity)}` : ' · aucune activité reçue'}
      </Text>
    </View>
  );
}

function Bar({ label, done, total }: { label: string; done: number; total: number }) {
  const ratio = total > 0 ? Math.min(1, done / total) : 0;
  return (
    <View style={styles.bar}>
      <View style={styles.barRow}>
        <Text style={styles.barLabel}>{label}</Text>
        <Text style={styles.barValue}>
          {done} / {total}
        </Text>
      </View>
      <View style={styles.track} accessibilityLabel={`${label} : ${done} sur ${total}`}>
        <View style={[styles.fill, { width: `${Math.round(ratio * 100)}%` }]} />
      </View>
    </View>
  );
}

function shortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
}

const styles = StyleSheet.create({
  container: { padding: spacing.m, paddingBottom: spacing.xxl, gap: spacing.m },
  note: { ...typography.presets.bodySmall, color: colors.texteSecondaire },
  warning: {
    flexDirection: 'row',
    gap: spacing.s,
    alignItems: 'flex-start',
    padding: spacing.s,
    borderRadius: radius.m,
    backgroundColor: colors.ambreClair,
    borderWidth: 1,
    borderColor: colors.attention,
  },
  warningText: { ...typography.presets.bodySmall, color: colors.attentionFonce, flex: 1 },
  card: {
    padding: spacing.m,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.bordure,
    backgroundColor: colors.blanc,
    gap: spacing.xs,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.s },
  name: { ...typography.presets.titleSmall, fontFamily: typography.fontFamily.bold, color: colors.texte, flex: 1 },
  tag: {
    ...typography.presets.labelSmall,
    color: colors.vertFonce,
    backgroundColor: colors.vertClair,
    paddingHorizontal: spacing.s,
    paddingVertical: 2,
    borderRadius: radius.xs,
  },
  meta: { ...typography.presets.bodySmall, color: colors.texteSecondaire },
  bar: { marginTop: spacing.xs },
  barRow: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.s },
  barLabel: { ...typography.presets.bodySmall, color: colors.texte, flex: 1 },
  barValue: { ...typography.presets.labelSmall, color: colors.texteSecondaire },
  track: { height: 8, borderRadius: radius.xs, backgroundColor: colors.surface2, marginTop: 4, overflow: 'hidden' },
  fill: { height: 8, borderRadius: radius.xs, backgroundColor: colors.vert },
});
