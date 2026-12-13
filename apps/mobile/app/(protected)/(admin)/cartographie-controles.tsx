import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { AppHeader, AppScreen, SecondaryButton, SemanticIcon } from '../../../src/components/common';
import { colors, radius, spacing, typography } from '../../../src/theme';
import { useSmartBack, useSmartNavigation } from '../../../src/navigation';
import { loadMappingQualityReport, type MappingQualityReport } from '../../../src/data/mappingQualityReport';
import { formatHa } from '../../../src/mapping/labels';
import { getParcelleById } from '../../../src/data';
import { useAuthStore } from '../../../src/stores/useAuthStore';
import { plural } from '../../../src/utils/format';

const INVALID_REASON = (reason: string) =>
  reason === 'unreadable'
    ? 'Géométrie illisible'
    : /self-intersection/i.test(reason)
      ? 'Le contour se croise'
      : reason || 'Géométrie invalide';

/** Admin: geography checks computed by the server (PostGIS) on the latest plot contours. */
export default function MappingControlsScreen() {
  const { goBack } = useSmartBack();
  const nav = useSmartNavigation();
  const { user, profile } = useAuthStore();
  const accountId = user?.id || profile?.id || 'local-account';
  const [report, setReport] = useState<MappingQualityReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setReport(await loadMappingQualityReport());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur inconnue.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const open = async (parcelleId: string) => {
    // The plot may not be on this phone yet (other site, not pulled): say so instead of opening an empty form.
    const p = await getParcelleById(accountId, parcelleId).catch(() => null);
    if (!p) {
      Alert.alert('Parcelle absente du téléphone', 'Synchronisez le téléphone pour l’ouvrir.');
      return;
    }
    void nav.openParcelle({ planteurId: p.planteurId, parcelleId: p.id, siteId: p.siteId ?? undefined });
  };

  return (
    <AppScreen padding={0} backgroundColor={colors.fond}>
      <AppHeader title="Contrôles géographiques" subtitle="Calculés sur le serveur" onBack={goBack} />
      {loading ? (
        <ActivityIndicator color={colors.vert} style={{ marginTop: spacing.l }} />
      ) : (
        <ScrollView contentContainerStyle={styles.container}>
          {error ? (
            <View style={styles.card}>
              <Text style={styles.error}>{error}</Text>
              <Text style={styles.hint}>Il faut une connexion internet.</Text>
              <SecondaryButton title="Réessayer" onPress={() => void load()} />
            </View>
          ) : report ? (
            <>
              <View style={styles.card}>
                <Text style={styles.body}>
                  {plural(report.plotsMapped, 'parcelle relevée', 'parcelles relevées')}, dont {plural(report.polygons, 'contour')}. Rapport du{' '}
                  {new Date(report.generatedAt).toLocaleString('fr-FR')}.
                </Text>
              </View>

              <Section
                title="Contours invalides"
                empty="Aucun contour invalide."
                count={report.invalid.length}
              >
                {report.invalid.map((x) => (
                  <Row
                    key={x.parcelleId}
                    title={[x.code, x.name].filter(Boolean).join(' — ') || x.parcelleId}
                    meta={INVALID_REASON(x.reason)}
                    onPress={() => void open(x.parcelleId)}
                  />
                ))}
              </Section>

              <Section
                title="Parcelles qui se chevauchent"
                empty="Aucun chevauchement."
                count={report.overlaps.length}
              >
                {report.overlaps.map((x) => (
                  <Row
                    key={`${x.aId}-${x.bId}`}
                    title={`${x.aCode ?? x.aId} et ${x.bCode ?? x.bId}`}
                    meta={`${formatHa(x.overlapHa, 3)} en commun${x.overlapPct != null ? ` (${String(x.overlapPct).replace('.', ',')} % de la plus petite)` : ''}`}
                    onPress={() => void open(x.aId)}
                  />
                ))}
              </Section>

              <Section
                title={`Surface mesurée très différente de l’estimation (plus de ${report.areaGapPct} %)`}
                empty="Aucun écart important."
                count={report.areaGaps.length}
              >
                {report.areaGaps.map((x) => (
                  <Row
                    key={x.parcelleId}
                    title={[x.code, x.name].filter(Boolean).join(' — ') || x.parcelleId}
                    meta={`Déclarée ${formatHa(x.declaredHa)} · mesurée ${formatHa(x.measuredHa, 3)} (${x.gapPct > 0 ? '+' : ''}${String(x.gapPct).replace('.', ',')} %)`}
                    onPress={() => void open(x.parcelleId)}
                  />
                ))}
              </Section>

              <SecondaryButton title="Actualiser" onPress={() => void load()} />
            </>
          ) : null}
        </ScrollView>
      )}
    </AppScreen>
  );
}

function Section(props: { title: string; empty: string; count: number; children: React.ReactNode }) {
  return (
    <View style={styles.card}>
      <View style={styles.sectionHead}>
        <SemanticIcon
          name={props.count === 0 ? 'success' : 'warning'}
          size={20}
          color={props.count === 0 ? colors.succes : colors.attentionFonce}
        />
        <Text style={styles.cardTitle}>
          {props.title} {props.count > 0 ? `(${props.count})` : ''}
        </Text>
      </View>
      {props.count === 0 ? <Text style={styles.hint}>{props.empty}</Text> : props.children}
    </View>
  );
}

function Row(props: { title: string; meta: string; onPress: () => void }) {
  return (
    <Pressable style={styles.row} onPress={props.onPress} accessibilityRole="button">
      <View style={{ flex: 1 }}>
        <Text style={styles.rowTitle}>{props.title}</Text>
        <Text style={styles.hint}>{props.meta}</Text>
      </View>
      <SemanticIcon name="next" size={18} color={colors.texteSecondaire} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.m, paddingBottom: spacing.xxl, gap: spacing.m },
  card: {
    backgroundColor: colors.blanc,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.bordure,
    padding: spacing.m,
    gap: spacing.s,
  },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.s },
  cardTitle: { ...typography.presets.titleSmall, fontFamily: typography.fontFamily.bold, color: colors.texte, flex: 1 },
  body: { ...typography.presets.bodySmall, color: colors.texte, lineHeight: 20 },
  hint: { ...typography.presets.labelSmall, color: colors.texteSecondaire, lineHeight: 18 },
  error: { ...typography.presets.bodySmall, color: colors.erreur },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.s,
    paddingVertical: spacing.s,
    borderTopWidth: 1,
    borderTopColor: colors.bordure,
  },
  rowTitle: { ...typography.presets.bodyMedium, color: colors.texte, fontFamily: typography.fontFamily.bold },
});
