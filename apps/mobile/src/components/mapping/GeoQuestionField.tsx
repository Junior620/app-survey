import React, { useEffect, useMemo, useRef } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SecondaryButton, SemanticIcon } from '../common';
import { colors, spacing, typography } from '../../theme';
import { Routes } from '../../navigation/routes';
import { ParcelMap } from './ParcelMap';
import { openRing } from '../../mapping/geometry';
import {
  decodeGeoAnswer,
  describeGeoAnswer,
  type GeoQuestionKind,
} from '../../survey/geoAnswer';
import { useGeoCaptureStore } from '../../survey/geoCaptureStore';

const ACTION_LABEL: Record<GeoQuestionKind, string> = {
  geopoint: 'Relever le point',
  geotrace: 'Tracer la ligne',
  geoshape: 'Tracer la surface',
};

/** GPS question (point, line or area): a summary, a small map, and the full-screen capture. */
export function GeoQuestionField(props: {
  kind: GeoQuestionKind;
  title: string;
  value: unknown;
  onChange: (value: string | null) => void;
  readOnly: boolean;
  error?: string;
}) {
  const router = useRouter();
  const requestId = useRef(`geo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`).current;
  const result = useGeoCaptureStore((s) => s.results[requestId]);
  const consume = useGeoCaptureStore((s) => s.consume);
  const open = useGeoCaptureStore((s) => s.open);
  const onChangeRef = useRef(props.onChange);
  onChangeRef.current = props.onChange;

  useEffect(() => {
    if (result === undefined) return;
    onChangeRef.current(result);
    consume(requestId);
  }, [result, consume, requestId]);

  useEffect(() => () => consume(requestId), [consume, requestId]);

  const answer = useMemo(() => decodeGeoAnswer(props.value), [props.value]);

  const trace = useMemo(() => {
    if (!answer) return null;
    if (answer.type === 'Point') {
      return { positions: [answer.coordinates], kind: 'point' as const, pointAccuracyM: answer.accuracy_m };
    }
    if (answer.type === 'LineString') return { positions: answer.coordinates, kind: 'line' as const };
    return { positions: openRing(answer.coordinates[0] ?? []), kind: 'contour' as const, closed: true };
  }, [answer]);

  const startCapture = () => {
    open(requestId, typeof props.value === 'string' && props.value ? props.value : null);
    router.push({
      pathname: Routes.geoCapture,
      params: { requestId, kind: props.kind, title: props.title },
    } as never);
  };

  return (
    <View style={styles.root}>
      {answer ? (
        <>
          <ParcelMap height={180} trace={trace} fitKey={String(props.value)} interactive={false} />
          <View style={styles.summary}>
            <SemanticIcon name="success" size={18} color={colors.succes} />
            <Text style={styles.summaryText}>{describeGeoAnswer(answer)}</Text>
          </View>
        </>
      ) : (
        <Text style={styles.empty}>Aucun relevé.</Text>
      )}
      {props.readOnly ? null : (
        <View style={styles.row}>
          <SecondaryButton
            title={answer ? 'Refaire le relevé' : ACTION_LABEL[props.kind]}
            onPress={startCapture}
            style={styles.flex}
          />
          {answer ? (
            <SecondaryButton
              title="Effacer"
              onPress={() =>
                Alert.alert('Effacer le relevé', 'Supprimer ce relevé GPS ?', [
                  { text: 'Annuler', style: 'cancel' },
                  { text: 'Effacer', style: 'destructive', onPress: () => props.onChange(null) },
                ])
              }
            />
          ) : null}
        </View>
      )}
      {props.error ? <Text style={styles.error}>{props.error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing.s },
  summary: { flexDirection: 'row', gap: spacing.s, alignItems: 'flex-start' },
  summaryText: { ...typography.presets.bodySmall, color: colors.texte, flex: 1 },
  empty: { ...typography.presets.bodySmall, color: colors.texteSecondaire },
  row: { flexDirection: 'row', gap: spacing.s, flexWrap: 'wrap' },
  flex: { flex: 1, minWidth: 160 },
  error: { ...typography.presets.labelSmall, color: colors.erreur },
});
