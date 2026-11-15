import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G, Line, Path, Polygon, Polyline, Rect, Text as SvgText } from 'react-native-svg';
import { colors, radius, spacing, typography } from '../../theme';
import { fitToViewBox, type LngLat } from '../../mapping/geometry';

export type ParcelTracePreviewProps = {
  /** Contour vertices (open ring) or the single averaged point. */
  positions: LngLat[];
  kind: 'point' | 'contour';
  /** Draw the closing edge of the contour. */
  closed?: boolean;
  /** Accuracy circle around the point, in metres. */
  pointAccuracyM?: number | null;
  /** Live position while capturing. */
  current?: { position: LngLat; accuracy: number | null } | null;
  height?: number;
  width?: number;
};

const NICE_STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000];

function scaleBarMetres(pxPerMetre: number, maxPx: number): number {
  let best = NICE_STEPS[0]!;
  for (const step of NICE_STEPS) if (step * pxPerMetre <= maxPx) best = step;
  return best;
}

/** Offline trace, no basemap: plot outline in a local metric frame, north up, with a scale. */
export function ParcelTracePreview({
  positions,
  kind,
  closed = false,
  pointAccuracyM,
  current,
  height = 240,
  width = 320,
}: ParcelTracePreviewProps) {
  const all = useMemo(
    () => (current ? [...positions, current.position] : positions),
    [positions, current]
  );
  const singleSpan = Math.max(40, (pointAccuracyM ?? current?.accuracy ?? 10) * 3);
  const fit = useMemo(
    () => fitToViewBox(all, width, height, 24, singleSpan),
    [all, width, height, singleSpan]
  );

  if (all.length === 0) {
    return (
      <View style={[styles.frame, styles.empty, { height }]}>
        <Text style={styles.emptyText}>En attente de position GPS…</Text>
      </View>
    );
  }

  const pts = fit.points.slice(0, positions.length);
  const cur = current ? fit.points[fit.points.length - 1] : null;
  const ptsAttr = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const bar = scaleBarMetres(fit.scale, width * 0.35);
  const barPx = bar * fit.scale;

  return (
    <View style={[styles.frame, { height }]}>
      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
        <Rect x={0} y={0} width={width} height={height} fill={colors.blanc} />
        {kind === 'contour' && pts.length >= 3 && closed ? (
          <Polygon
            points={ptsAttr}
            fill={colors.vertClair}
            fillOpacity={0.8}
            stroke={colors.vert}
            strokeWidth={2.5}
            strokeLinejoin="round"
          />
        ) : null}
        {kind === 'contour' && pts.length >= 2 && !closed ? (
          <Polyline
            points={ptsAttr}
            fill="none"
            stroke={colors.vert}
            strokeWidth={2.5}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ) : null}
        {kind === 'contour' && pts.length >= 3 && !closed ? (
          <Line
            x1={pts[pts.length - 1]![0]}
            y1={pts[pts.length - 1]![1]}
            x2={pts[0]![0]}
            y2={pts[0]![1]}
            stroke={colors.vert}
            strokeWidth={1.5}
            strokeDasharray="6,5"
          />
        ) : null}
        {kind === 'contour'
          ? pts.map(([x, y], i) => (
              <Circle
                key={i}
                cx={x}
                cy={y}
                r={i === 0 ? 5 : 3}
                fill={i === 0 ? colors.soleil : colors.vert}
                stroke={colors.blanc}
                strokeWidth={1}
              />
            ))
          : null}
        {kind === 'point' && pts[0] ? (
          <G>
            {pointAccuracyM != null ? (
              <Circle
                cx={pts[0][0]}
                cy={pts[0][1]}
                r={Math.max(pointAccuracyM * fit.scale, 4)}
                fill={colors.vertClair}
                fillOpacity={0.7}
                stroke={colors.vert}
                strokeWidth={1}
              />
            ) : null}
            <Circle cx={pts[0][0]} cy={pts[0][1]} r={6} fill={colors.vert} stroke={colors.blanc} strokeWidth={2} />
          </G>
        ) : null}
        {cur ? (
          <G>
            {current?.accuracy != null ? (
              <Circle
                cx={cur[0]}
                cy={cur[1]}
                r={Math.max(current.accuracy * fit.scale, 4)}
                fill={colors.info}
                fillOpacity={0.12}
                stroke={colors.info}
                strokeWidth={1}
              />
            ) : null}
            <Circle cx={cur[0]} cy={cur[1]} r={5} fill={colors.info} stroke={colors.blanc} strokeWidth={2} />
          </G>
        ) : null}
        {/* North arrow */}
        <G>
          <Path d={`M ${width - 22} 30 L ${width - 16} 14 L ${width - 10} 30 Z`} fill={colors.texte} />
          <SvgText x={width - 16} y={44} fontSize={11} fill={colors.texte} textAnchor="middle">
            N
          </SvgText>
        </G>
        {/* Scale bar */}
        <G>
          <Line x1={12} y1={height - 14} x2={12 + barPx} y2={height - 14} stroke={colors.texte} strokeWidth={2} />
          <Line x1={12} y1={height - 18} x2={12} y2={height - 10} stroke={colors.texte} strokeWidth={2} />
          <Line
            x1={12 + barPx}
            y1={height - 18}
            x2={12 + barPx}
            y2={height - 10}
            stroke={colors.texte}
            strokeWidth={2}
          />
          <SvgText x={12 + barPx / 2} y={height - 22} fontSize={11} fill={colors.texte} textAnchor="middle">
            {`${bar} m`}
          </SvgText>
        </G>
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.bordure,
    overflow: 'hidden',
    backgroundColor: colors.blanc,
  },
  empty: { alignItems: 'center', justifyContent: 'center', padding: spacing.m },
  emptyText: { ...typography.presets.bodySmall, color: colors.texteSecondaire },
});
