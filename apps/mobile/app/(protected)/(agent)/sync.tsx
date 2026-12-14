import React, { useCallback, useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Alert } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import {
  AppScreen,
  AppHeader,
  SemanticIcon,
  PrimaryButton,
  TertiaryButton,
} from '../../../src/components/common';
import { DemoModeBanner, SyncHeroCard, type SyncHeroState } from '../../../src/components/agent';
import { colors, radius, spacing, typography } from '../../../src/theme';
import { useAuthStore } from '../../../src/stores/useAuthStore';
import {
  formatLastSyncLabel,
  useSyncStatusStore,
} from '../../../src/stores/useSyncStatusStore';
import { useDemoModeStore } from '../../../src/stores/useDemoModeStore';
import { ensureDemoSeed, loadPendingWork } from '../../../src/data';
import { requestAutoSync, refreshUiCounts, sendsOnlyByHand } from '../../../src/data/autoSync';
import { pendingTitle, summarizePending, type PendingRecord } from '../../../src/data/pendingSummary';
import { plural } from '../../../src/utils/format';
import {
  getRemoteServiceState,
  canAttemptRemoteSync,
  runManualSync,
  resolveCooperativeId,
} from '../../../src/data/syncService';

/** « 14:05 » today, « lun. 13 déc. · 16:40 » before. */
function formatWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return `Aujourd’hui · ${time}`;
  return `${d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })} · ${time}`;
}

export default function AgentSyncScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { user, profile, isOffline, refreshConnectivity, lastSyncAt } = useAuthStore();
  const demoEnabled = useDemoModeStore((s) => s.enabled);
  const accountId = user?.id || profile?.id || 'local-account';
  const coop = resolveCooperativeId(profile?.cooperativeId);
  const hasSession = !!user;
  const [work, setWork] = useState<PendingRecord[]>([]);
  const report = useMemo(() => summarizePending(work), [work]);
  const byHand = sendsOnlyByHand();
  const [pushing, setPushing] = useState(false);

  const syncPhase = useSyncStatusStore((s) => s.phase);
  const pending = useSyncStatusStore((s) => s.pendingCount);
  const errorCount = useSyncStatusStore((s) => s.errorCount);
  const conflictCount = useSyncStatusStore((s) => s.conflictCount);
  const lastSuccessAt = useSyncStatusStore((s) => s.lastSuccessAt);
  const lastMessage = useSyncStatusStore((s) => s.lastMessage);
  const markSyncing = useSyncStatusStore((s) => s.markSyncing);
  const markResult = useSyncStatusStore((s) => s.markResult);

  const service = getRemoteServiceState(hasSession);

  const reloadList = useCallback(async () => {
    if (demoEnabled) await ensureDemoSeed(accountId);
    setWork(await loadPendingWork(accountId));
    await refreshUiCounts(accountId);
  }, [accountId, demoEnabled]);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        try {
          await refreshConnectivity();
          if (!alive) return;
          await reloadList();
          if (alive && !demoEnabled) requestAutoSync(accountId);
        } catch {
          /* The queue screen retries on focus. A locked database must not reject uncaught. */
        }
      })();
      return () => {
        alive = false;
      };
    }, [accountId, demoEnabled, refreshConnectivity, reloadList])
  );

  const heroState: SyncHeroState = useMemo(() => {
    if (pushing || syncPhase === 'syncing') return 'syncing';
    if (isOffline) return 'offline';
    if (syncPhase === 'error' || errorCount > 0) return 'error';
    if (pending > 0) return 'pending';
    return 'synced';
  }, [pushing, syncPhase, isOffline, errorCount, pending]);

  /** Last check before sending: the agent confirms what leaves the phone. */
  const onSyncPress = () => {
    if (work.length === 0) {
      void sendNow();
      return;
    }
    Alert.alert(
      'Envoyer au serveur ?',
      `${report.map((c) => `• ${c.label}`).join('\n')}\n\nUne fois envoyé, ce travail est visible par le responsable.`,
      [
        { text: 'Vérifier encore', style: 'cancel' },
        { text: 'Envoyer', onPress: () => void sendNow() },
      ]
    );
  };

  const sendNow = async () => {
    if (!canAttemptRemoteSync(hasSession)) {
      Alert.alert(
        t('sync.serviceUnavailable'),
        `${service.message}\n\n${t('sync.stayPending')}`
      );
      return;
    }
    const online = await refreshConnectivity();
    if (!online) {
      Alert.alert(t('common.offline'), t('sync.reconnect'));
      return;
    }
    setPushing(true);
    markSyncing();
    try {
      const result = await runManualSync(accountId, coop);
      const c = await refreshUiCounts(accountId);
      markResult(result, c);
      if (result.push.acked > 0) useAuthStore.setState({ lastSyncAt: new Date().toISOString() });
      await reloadList();
      const conflictNote =
        result.conflictCount > 0
          ? `\n${t('sync.conflictOpen', { count: result.conflictCount })}`
          : `\n${t('sync.conflicts', { count: 0 })}`;
      Alert.alert(
        t('sync.title'),
        t('sync.push', {
          acked: result.push.acked,
          attempted: result.push.attempted,
        }) +
          `\n${t('sync.pull', { applied: result.pull.applied })}` +
          conflictNote
      );
      if (result.conflictCount > 0) {
        router.push('/(protected)/s51-resolution-conflits' as never);
      }
    } catch (e) {
      useSyncStatusStore
        .getState()
        .markError(e instanceof Error ? e.message : t('sync.failed'));
      Alert.alert(t('common.error'), e instanceof Error ? e.message : t('sync.failedShort'));
    } finally {
      setPushing(false);
    }
  };

  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader title={t('sync.title')} subtitle={t('sync.subtitle')} showBack={false} />
      <ScrollView contentContainerStyle={styles.container}>
        {demoEnabled ? <DemoModeBanner /> : null}

        <SyncHeroCard
          state={heroState}
          lastSuccessfulSyncLabel={formatLastSyncLabel(lastSuccessAt ?? lastSyncAt)}
          errorCount={errorCount}
          onPrimaryAction={onSyncPress}
          style={styles.heroCard}
        />

        {lastMessage ? <Text style={styles.lastMsg}>{lastMessage}</Text> : null}

        {conflictCount > 0 ? (
          <PrimaryButton
            title={t('sync.resolveConflicts', { count: conflictCount })}
            onPress={() => router.push('/(protected)/s51-resolution-conflits' as never)}
            style={styles.conflictBtn}
          />
        ) : null}

        <Text style={styles.section}>Rapport du travail à envoyer</Text>
        {report.length === 0 ? (
          <Text style={styles.empty}>Rien en attente : tout votre travail est déjà sur le serveur.</Text>
        ) : (
          <View style={styles.reportGrid}>
            {report.map((c) => (
              <View key={c.key} style={styles.reportTile}>
                <Text style={styles.reportValue}>{c.count}</Text>
                <Text style={styles.reportLabel}>{c.label.replace(/^\d+\s/, '')}</Text>
              </View>
            ))}
          </View>
        )}

        {work.length > 0 ? (
          <>
            <Text style={styles.section}>Vérifier avant l’envoi ({plural(work.length, 'élément')})</Text>
            {work.map((it) => (
              <View key={`${it.entityType}:${it.entityId}`} style={styles.row}>
                <SemanticIcon
                  name={it.lastError ? 'warning' : 'pending'}
                  size={18}
                  color={it.lastError ? colors.erreur : colors.attention}
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>{pendingTitle(it)}</Text>
                  {it.name ? (
                    <Text style={styles.rowName} numberOfLines={2}>
                      {it.name}
                    </Text>
                  ) : null}
                  <Text style={styles.rowMeta}>
                    {formatWhen(it.lastAt)}
                    {it.lastError ? ` · Envoi refusé : ${it.lastError}` : ''}
                  </Text>
                </View>
              </View>
            ))}
          </>
        ) : null}

        {byHand ? <Text style={styles.note}>{t('sync.autoNote')}</Text> : null}

        <TertiaryButton title={t('sync.queueDetail')} onPress={() => router.push('/(protected)/s50-file-sync')} />
      </ScrollView>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.m, paddingBottom: spacing.xxl },
  heroCard: { marginBottom: spacing.m },
  lastMsg: {
    ...typography.presets.bodySmall,
    color: colors.texteSecondaire,
    textAlign: 'center',
    marginBottom: spacing.s,
  },
  stat: {
    alignItems: 'center',
    marginBottom: spacing.m,
  },
  statValue: {
    ...typography.presets.titleLarge,
    color: colors.vert,
    fontFamily: typography.fontFamily.bold,
  },
  statLabel: {
    ...typography.presets.bodySmall,
    color: colors.texteSecondaire,
  },
  conflictBtn: { marginBottom: spacing.m },
  reportGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.s },
  reportTile: {
    flexBasis: '47%',
    flexGrow: 1,
    backgroundColor: colors.blanc,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.bordure,
    padding: spacing.sm,
  },
  reportValue: { ...typography.presets.h2, color: colors.vert },
  reportLabel: { ...typography.presets.bodySmall, color: colors.texte },
  rowName: { ...typography.presets.bodySmall, color: colors.texte },
  section: {
    ...typography.presets.titleSmall,
    fontFamily: typography.fontFamily.bold,
    color: colors.texte,
    marginTop: spacing.l,
    marginBottom: spacing.s,
  },
  empty: {
    ...typography.presets.bodySmall,
    color: colors.texteSecondaire,
  },
  row: {
    flexDirection: 'row',
    gap: spacing.s,
    alignItems: 'center',
    backgroundColor: colors.blanc,
    borderRadius: radius.s,
    borderWidth: 1,
    borderColor: colors.bordure,
    padding: spacing.s,
    marginBottom: spacing.xs,
  },
  rowTitle: {
    ...typography.presets.labelMedium,
    fontFamily: typography.fontFamily.bold,
    color: colors.texte,
  },
  rowMeta: {
    ...typography.presets.labelSmall,
    color: colors.texteSecondaire,
  },
  note: {
    ...typography.presets.labelSmall,
    color: colors.texteSecondaire,
    marginTop: spacing.m,
  },
  link: {
    ...typography.presets.labelLarge,
    color: colors.vert,
    textAlign: 'center',
    marginTop: spacing.l,
    fontFamily: typography.fontFamily.semibold,
  },
});
