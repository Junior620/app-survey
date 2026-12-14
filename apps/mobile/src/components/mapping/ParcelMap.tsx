import React, { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type NativeSyntheticEvent } from 'react-native';
import type { CameraRef } from '@maplibre/maplibre-react-native';
import { SemanticIcon } from '../common';
import type { SemanticIconName } from '../common/icons/iconMap';
import { colors, mapColors, radius, spacing, typography } from '../../theme';
import { haptics } from '../../utils/haptics';
import { boundsOf, circleRing, rasterStyle, type LngLatBounds } from '../../mapping/basemaps';
import { closeRing, type LngLat, type ParcelFeature } from '../../mapping/geometry';
import { availableBasemaps, getMapLibre, resolveBasemap, useMapPrefs } from '../../mapping/offlineMaps';

export type MapPlot = {
  id: string;
  label: string;
  mappingStatus: string;
  feature: ParcelFeature;
  /** Overrides the status colour (e.g. red for a plot the capture overlaps). */
  color?: string;
};

/** Point of interest or track shown on the map (house, water point, path...). */
export type MapPoi = {
  id: string;
  label: string;
  color: string;
  geometry: { type: 'Point'; coordinates: LngLat } | { type: 'LineString'; coordinates: LngLat[] };
};

export type MapTrace = {
  /** Contour vertices (open ring) or the single point. */
  positions: LngLat[];
  kind: 'point' | 'contour' | 'line';
  closed?: boolean;
  pointAccuracyM?: number | null;
};

export type ParcelMapProps = {
  /** Height in dp, or 'fill' to take the parent's remaining space. */
  height?: number | 'fill';
  plots?: MapPlot[];
  onPlotPress?: (id: string) => void;
  pois?: MapPoi[];
  onPoiPress?: (id: string) => void;
  trace?: MapTrace | null;
  /** Live GPS position with its accuracy radius. */
  current?: { position: LngLat; accuracy: number | null } | null;
  selectedVertex?: number | null;
  onVertexPress?: (index: number) => void;
  onMapPress?: (position: LngLat) => void;
  /** Cross in the middle of the map: vertices can be placed exactly where it points. */
  crosshair?: boolean;
  onCenterChange?: (center: LngLat) => void;
  /** Change this value to fit the camera to the trace, the plots and the position again. */
  fitKey?: string | number;
  /**
   * Include the plots when fitting (default). Off on a capture screen: the camera goes to the
   * trace, or to the phone's position when there is no trace yet, not to the whole site.
   */
  fitToPlots?: boolean;
  /** false: a still preview (no gestures, no buttons), for a small map inside a scrolling form. */
  interactive?: boolean;
  /** Shown instead of the map when this build has no MapLibre. */
  fallback?: ReactNode;
  /**
   * Called with true while a finger is on the map: a map inside a ScrollView should stop the
   * scroll meanwhile, or vertical pans move the page instead of the map.
   */
  onTouchingChange?: (touching: boolean) => void;
};

/** Plot colours by mapping status (the same meaning as the status chips). */
export const PLOT_STATUS_COLOR: Record<string, string> = {
  validated: colors.succes,
  pending_validation: colors.succes,
  point_only: colors.succes,
  contour_complete: colors.succes,
  contour_draft: colors.info,
  not_started: colors.horsLigne,
};

const TRACE_COLOR = mapColors.trace;
const GPS_COLOR = mapColors.gps;

type FC = GeoJSON.FeatureCollection;
const emptyFc: FC = { type: 'FeatureCollection', features: [] };

function plotsCollection(plots: MapPlot[]): FC {
  return {
    type: 'FeatureCollection',
    features: plots.map((p) => ({
      type: 'Feature',
      id: p.id,
      geometry: p.feature.geometry as GeoJSON.Geometry,
      properties: {
        id: p.id,
        label: p.label,
        color: p.color ?? PLOT_STATUS_COLOR[p.mappingStatus] ?? colors.horsLigne,
      },
    })),
  };
}

function poisCollection(pois: MapPoi[]): FC {
  return {
    type: 'FeatureCollection',
    features: pois.map((p) => ({
      type: 'Feature',
      id: p.id,
      geometry: p.geometry as GeoJSON.Geometry,
      properties: { id: p.id, label: p.label, color: p.color },
    })),
  };
}

function traceCollection(trace: MapTrace | null | undefined): {
  shape: FC;
  vertices: FC;
  accuracy: FC;
} {
  if (!trace || trace.positions.length === 0) return { shape: emptyFc, vertices: emptyFc, accuracy: emptyFc };
  const pts = trace.positions;
  if (trace.kind === 'point') {
    const p = pts[0]!;
    return {
      shape: emptyFc,
      vertices: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: p },
            properties: { index: 0 },
          },
        ],
      },
      accuracy:
        trace.pointAccuracyM && trace.pointAccuracyM > 0
          ? {
              type: 'FeatureCollection',
              features: [
                {
                  type: 'Feature',
                  geometry: {
                    type: 'Polygon',
                    coordinates: [circleRing(p, trace.pointAccuracyM)],
                  },
                  properties: {},
                },
              ],
            }
          : emptyFc,
    };
  }
  const polygon = trace.kind === 'contour' && trace.closed && pts.length >= 3;
  const shape: FC = {
    type: 'FeatureCollection',
    features:
      pts.length >= 2
        ? [
            polygon
              ? {
                  type: 'Feature',
                  geometry: { type: 'Polygon', coordinates: [closeRing(pts)] },
                  properties: {},
                }
              : {
                  type: 'Feature',
                  geometry: { type: 'LineString', coordinates: pts },
                  properties: {},
                },
          ]
        : [],
  };
  return {
    shape,
    vertices: {
      type: 'FeatureCollection',
      features: pts.map((p, i) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: p },
        properties: { index: i, first: i === 0 ? 1 : 0 },
      })),
    },
    accuracy: emptyFc,
  };
}

function currentCollection(current: ParcelMapProps['current']): {
  dot: FC;
  disc: FC;
} {
  if (!current) return { dot: emptyFc, disc: emptyFc };
  return {
    dot: {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: current.position },
          properties: {},
        },
      ],
    },
    disc:
      current.accuracy && current.accuracy > 0
        ? {
            type: 'FeatureCollection',
            features: [
              {
                type: 'Feature',
                geometry: {
                  type: 'Polygon',
                  coordinates: [circleRing(current.position, current.accuracy)],
                },
                properties: {},
              },
            ],
          }
        : emptyFc,
  };
}

function allPositions(props: ParcelMapProps): LngLat[] {
  const out: LngLat[] = [];
  for (const p of props.trace?.positions ?? []) out.push(p);
  if (props.fitToPlots === false) return out;
  for (const plot of props.plots ?? []) {
    const g = plot.feature.geometry;
    if (g.type === 'Point') out.push(g.coordinates);
    else for (const ring of g.coordinates) for (const p of ring) out.push(p);
  }
  return out;
}

/**
 * Interactive map (MapLibre): street plan or imported offline basemap, the plots of the
 * site, the trace being captured with touchable vertices, and the live GPS position.
 */
export function ParcelMap(props: ParcelMapProps) {
  const ml = getMapLibre();
  const { basemapId, layers, load, setBasemap } = useMapPrefs();
  const cameraRef = useRef<CameraRef>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    void load();
  }, [load]);

  const basemap = resolveBasemap(basemapId, layers);
  const mapStyle = useMemo(() => rasterStyle(basemap), [basemap]);
  const plots = useMemo(() => plotsCollection(props.plots ?? []), [props.plots]);
  const pois = useMemo(() => poisCollection(props.pois ?? []), [props.pois]);
  const trace = useMemo(() => traceCollection(props.trace), [props.trace]);
  const live = useMemo(() => currentCollection(props.current), [props.current]);

  const dataBounds = useMemo(
    () => boundsOf(allPositions(props), 30),
    [props.trace, props.plots, props.fitToPlots],
  ); // eslint-disable-line react-hooks/exhaustive-deps
  const fitBounds = (b: LngLatBounds | null, duration = 600) => {
    if (!b) return;
    cameraRef.current?.fitBounds(b, {
      padding: { top: 56, bottom: 40, left: 40, right: 40 },
      duration,
    });
  };

  // Fit once the map is ready, and again whenever the caller changes fitKey.
  useEffect(() => {
    if (!ready) return;
    if (dataBounds) fitBounds(dataBounds, 0);
    else if (props.current) cameraRef.current?.jumpTo({ center: props.current.position, zoom: 17 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, props.fitKey]);

  // No data yet: jump to the first GPS fix.
  const jumpedToGps = useRef(false);
  useEffect(() => {
    if (!ready || jumpedToGps.current || dataBounds || !props.current) return;
    jumpedToGps.current = true;
    cameraRef.current?.jumpTo({ center: props.current.position, zoom: 17 });
  }, [ready, dataBounds, props.current]);

  const heightStyle = props.height === 'fill' ? styles.fill : { height: props.height ?? 320 };

  if (!ml) {
    return (
      <View style={[styles.frame, heightStyle]}>
        {props.fallback ?? (
          <View style={styles.unavailable}>
            <SemanticIcon name="info" size={20} color={colors.texteSecondaire} />
            <Text style={styles.unavailableText}>
              Carte indisponible dans cette version de l’application. Installez la nouvelle version pour voir
              la carte.
            </Text>
          </View>
        )}
      </View>
    );
  }

  const { Map, Camera, GeoJSONSource, Layer } = ml;

  const onMapPress = (e: NativeSyntheticEvent<{ lngLat: [number, number] }>) => {
    props.onMapPress?.(e.nativeEvent.lngLat);
  };

  const touch = props.onTouchingChange;
  const interactive = props.interactive !== false;
  return (
    <View
      style={[styles.frame, heightStyle]}
      onTouchStart={touch ? () => touch(true) : undefined}
      onTouchEnd={touch ? () => touch(false) : undefined}
      onTouchCancel={touch ? () => touch(false) : undefined}
    >
      <Map
        style={StyleSheet.absoluteFill}
        pointerEvents={interactive ? 'auto' : 'none'}
        dragPan={interactive}
        touchZoom={interactive}
        doubleTapZoom={interactive}
        doubleTapHoldZoom={interactive}
        touchRotate={interactive}
        mapStyle={mapStyle as never}
        logo={false}
        attribution
        attributionPosition={{ bottom: 6, right: 6 }}
        compass
        compassPosition={{ top: 52, right: 8 }}
        scaleBar
        scaleBarPosition={{ bottom: 8, left: 8 }}
        touchPitch={false}
        onDidFinishLoadingMap={() => setReady(true)}
        onPress={props.onMapPress ? onMapPress : undefined}
        onRegionDidChange={
          props.onCenterChange ? (e) => props.onCenterChange?.(e.nativeEvent.center) : undefined
        }
      >
        <Camera ref={cameraRef} initialViewState={{ zoom: 2, center: [0, 8] }} maxZoom={21} />

        {props.plots?.length ? (
          <GeoJSONSource
            id="plots"
            data={plots}
            onPress={
              props.onPlotPress
                ? (e) => {
                    const id = e.nativeEvent.features?.[0]?.properties?.id;
                    if (typeof id === 'string') {
                      haptics.selection();
                      props.onPlotPress?.(id);
                    }
                  }
                : undefined
            }
          >
            <Layer
              id="plots-fill"
              type="fill"
              filter={['==', ['geometry-type'], 'Polygon']}
              paint={{ 'fill-color': ['get', 'color'], 'fill-opacity': 0.28 }}
            />
            <Layer
              id="plots-line"
              type="line"
              filter={['==', ['geometry-type'], 'Polygon']}
              paint={{ 'line-color': ['get', 'color'], 'line-width': 2 }}
            />
            <Layer
              id="plots-point"
              type="circle"
              filter={['==', ['geometry-type'], 'Point']}
              paint={{
                'circle-radius': 7,
                'circle-color': ['get', 'color'],
                'circle-stroke-color': mapColors.vertexHalo,
                'circle-stroke-width': 2,
              }}
            />
          </GeoJSONSource>
        ) : null}

        {props.pois?.length ? (
          <GeoJSONSource
            id="pois"
            data={pois}
            onPress={
              props.onPoiPress
                ? (e) => {
                    const id = e.nativeEvent.features?.[0]?.properties?.id;
                    if (typeof id === 'string') {
                      haptics.selection();
                      props.onPoiPress?.(id);
                    }
                  }
                : undefined
            }
          >
            <Layer
              id="pois-line"
              type="line"
              filter={['==', ['geometry-type'], 'LineString']}
              paint={{ 'line-color': ['get', 'color'], 'line-width': 3, 'line-dasharray': [2, 1] }}
            />
            <Layer
              id="pois-point"
              type="circle"
              filter={['==', ['geometry-type'], 'Point']}
              paint={{
                'circle-radius': 6,
                'circle-color': ['get', 'color'],
                'circle-stroke-color': mapColors.vertexHalo,
                'circle-stroke-width': 2,
              }}
            />
          </GeoJSONSource>
        ) : null}

        <GeoJSONSource id="trace-accuracy" data={trace.accuracy}>
          <Layer
            id="trace-accuracy-fill"
            type="fill"
            paint={{ 'fill-color': TRACE_COLOR, 'fill-opacity': 0.2 }}
          />
        </GeoJSONSource>

        <GeoJSONSource id="trace-shape" data={trace.shape}>
          <Layer
            id="trace-fill"
            type="fill"
            filter={['==', ['geometry-type'], 'Polygon']}
            paint={{ 'fill-color': TRACE_COLOR, 'fill-opacity': 0.25 }}
          />
          <Layer
            id="trace-line"
            type="line"
            paint={{ 'line-color': TRACE_COLOR, 'line-width': 3 }}
            layout={{ 'line-join': 'round', 'line-cap': 'round' }}
          />
        </GeoJSONSource>

        <GeoJSONSource id="gps-disc" data={live.disc}>
          <Layer id="gps-disc-fill" type="fill" paint={{ 'fill-color': GPS_COLOR, 'fill-opacity': 0.15 }} />
        </GeoJSONSource>
        <GeoJSONSource id="gps-dot" data={live.dot}>
          <Layer
            id="gps-dot-circle"
            type="circle"
            paint={{
              'circle-radius': 7,
              'circle-color': GPS_COLOR,
              'circle-stroke-color': mapColors.vertexHalo,
              'circle-stroke-width': 2.5,
            }}
          />
        </GeoJSONSource>

        <GeoJSONSource
          id="trace-vertices"
          data={trace.vertices}
          hitbox={{ top: 14, bottom: 14, left: 14, right: 14 }}
          onPress={
            props.onVertexPress
              ? (e) => {
                  const index = e.nativeEvent.features?.[0]?.properties?.index;
                  if (typeof index === 'number') {
                    haptics.selection();
                    props.onVertexPress?.(index);
                  }
                }
              : undefined
          }
        >
          <Layer
            id="trace-vertex"
            type="circle"
            paint={{
              'circle-radius': [
                'case',
                ['==', ['get', 'index'], props.selectedVertex ?? -1],
                10,
                props.trace?.kind === 'point' ? 8 : 6,
              ],
              'circle-color': [
                'case',
                ['==', ['get', 'index'], props.selectedVertex ?? -1],
                mapColors.vertexHalo,
                TRACE_COLOR,
              ],
              'circle-stroke-color': ['case', ['==', ['get', 'first'], 1], colors.vertFonce, mapColors.vertexInk],
              'circle-stroke-width': ['case', ['==', ['get', 'first'], 1], 3, 1.5],
            }}
          />
        </GeoJSONSource>
      </Map>

      {props.crosshair ? (
        <View pointerEvents="none" style={styles.crosshairWrap}>
          <View style={styles.crossH} />
          <View style={styles.crossV} />
        </View>
      ) : null}

      {interactive && availableBasemaps(layers).length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.basemapBar}
          contentContainerStyle={styles.basemapBarContent}
        >
          {availableBasemaps(layers).map((b) => {
            const on = b.id === basemap.id;
            return (
              <Pressable
                key={b.id}
                onPress={() => {
                  haptics.selection();
                  setBasemap(b.id);
                }}
                style={[styles.basemapChip, on && styles.basemapChipOn]}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`Fond de carte ${b.label}`}
              >
                <Text style={[styles.basemapText, on && styles.basemapTextOn]} numberOfLines={1}>
                  {b.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      {interactive ? (
        <View style={styles.tools}>
          {props.current ? (
            <MapButton
              icon="myLocation"
              label="Centrer sur ma position"
              onPress={() =>
                cameraRef.current?.easeTo({
                  center: props.current!.position,
                  zoom: 18,
                  duration: 500,
                })
              }
            />
          ) : null}
          {dataBounds ? (
            <MapButton icon="fitAll" label="Voir tout le tracé" onPress={() => fitBounds(dataBounds)} />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function MapButton({ icon, label, onPress }: { icon: SemanticIconName; label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={styles.toolButton}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <SemanticIcon name={icon} size={20} color={colors.texte} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  frame: {
    borderRadius: radius.m,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.bordure,
    backgroundColor: mapColors.mapBackground,
  },
  fill: { flex: 1 },
  unavailable: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.m,
    gap: spacing.s,
  },
  unavailableText: {
    ...typography.presets.bodySmall,
    color: colors.texteSecondaire,
    textAlign: 'center',
  },
  crosshairWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  crossH: {
    position: 'absolute',
    width: 36,
    height: 2,
    backgroundColor: mapColors.panel,
    borderRadius: 1,
  },
  crossV: {
    position: 'absolute',
    width: 2,
    height: 36,
    backgroundColor: mapColors.panel,
    borderRadius: 1,
  },
  basemapBar: { position: 'absolute', top: 8, left: 8, right: 56 },
  basemapBarContent: { gap: spacing.xs },
  basemapChip: {
    minHeight: 36,
    paddingHorizontal: spacing.m,
    borderRadius: radius.l,
    backgroundColor: 'rgba(255,255,255,0.92)',
    borderWidth: 1,
    borderColor: colors.bordure,
    justifyContent: 'center',
    maxWidth: 180,
  },
  basemapChipOn: { backgroundColor: colors.vert, borderColor: colors.vert },
  basemapText: { ...typography.presets.labelMedium, color: colors.texte },
  basemapTextOn: {
    color: colors.blanc,
    fontFamily: typography.fontFamily.bold,
  },
  tools: { position: 'absolute', right: 8, bottom: 36, gap: spacing.xs },
  toolButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.95)',
    borderWidth: 1,
    borderColor: colors.bordure,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
