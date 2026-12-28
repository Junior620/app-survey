import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { boundsOf, centerOf, outlineOf, type MappedParcel } from '../../domain/parcels';
import { satelliteBasemap } from '../../lib/basemap';

/** Below this zoom an outline is a few pixels wide: a dot marks the plot instead. */
const OUTLINE_ZOOM = 15;
const MAX_ZOOM = 20;
/** Cameroon, before any plot is known. */
const START: L.LatLngTuple = [5.5, 11.5];

const COLORS = { contour: '#f6ad22', invalid: '#ff6b5e', point: '#7fd4ff', selected: '#ffffff' } as const;
const colorOf = (p: MappedParcel) => (p.kind === 'point' ? COLORS.point : p.valid ? COLORS.contour : COLORS.invalid);

type Drawn = { parcel: MappedParcel; outline: L.Polygon | null; dot: L.CircleMarker };

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Plots over the satellite imagery (Leaflet, loaded only with this page). The list beside the map
 * gives the same choice with the keyboard. Names never go into the map's HTML: the page shows them.
 */
export default function ParcelMap({ parcels, selectedId, onSelect }: { parcels: MappedParcel[]; selectedId: string | null; onSelect: (id: string | null) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<L.Map | null>(null);
  const [imageryDown, setImageryDown] = useState(false);
  const drawn = useRef(new Map<string, Drawn>());
  const select = useRef(onSelect);
  useEffect(() => {
    select.current = onSelect;
  }, [onSelect]);

  useEffect(() => {
    const basemap = satelliteBasemap({ tiles: import.meta.env.VITE_MAP_SATELLITE_TILES, attribution: import.meta.env.VITE_MAP_SATELLITE_ATTRIBUTION });
    const m = L.map(host.current!, { center: START, zoom: 6, maxZoom: MAX_ZOOM, preferCanvas: true, zoomControl: false, scrollWheelZoom: false });
    m.attributionControl.setPrefix('Leaflet');
    L.control.zoom({ position: 'topright', zoomInTitle: 'Zoomer', zoomOutTitle: 'Dézoomer' }).addTo(m);
    L.control.scale({ imperial: false }).addTo(m);

    // The imagery is « down » after several failures in a row, and back as soon as one tile arrives.
    let failures = 0;
    L.tileLayer(basemap.tiles, { attribution: basemap.attribution, maxNativeZoom: basemap.maxNativeZoom, maxZoom: MAX_ZOOM })
      .on('tileerror', () => {
        failures += 1;
        if (failures >= 4) setImageryDown(true);
      })
      .on('tileload', () => {
        failures = 0;
        setImageryDown(false);
      })
      .addTo(m);
    for (const url of basemap.overlays) L.tileLayer(url, { maxNativeZoom: basemap.maxNativeZoom, maxZoom: MAX_ZOOM }).addTo(m);

    // The wheel zooms only once the map is in use: scrolling the page must not get stuck on it.
    m.on('focus', () => m.scrollWheelZoom.enable());
    m.on('blur', () => m.scrollWheelZoom.disable());
    m.on('click', () => select.current(null));
    const resize = new ResizeObserver(() => m.invalidateSize());
    resize.observe(host.current!);
    setMap(m);
    return () => {
      resize.disconnect();
      m.remove();
      setMap(null);
    };
  }, []);

  useEffect(() => {
    if (!map) return;
    const plots = drawn.current;
    const outlines = L.layerGroup();
    const contourDots = L.layerGroup();
    const points = L.layerGroup().addTo(map);
    for (const parcel of parcels) {
      if (!parcel.geometry) continue;
      const color = colorOf(parcel);
      const pick = (event: L.LeafletMouseEvent) => {
        L.DomEvent.stopPropagation(event);
        select.current(parcel.id);
      };
      const dot = L.circleMarker(centerOf(parcel.geometry), { radius: 7, color: '#1e2318', weight: 2, fillColor: color, fillOpacity: 1 }).on('click', pick);
      const rings = outlineOf(parcel.geometry);
      const outline = rings.length > 0 ? L.polygon(rings, { color, weight: 3, fillColor: color, fillOpacity: 0.18 }).on('click', pick) : null;
      if (outline) {
        outline.addTo(outlines);
        dot.addTo(contourDots);
      } else dot.addTo(points);
      plots.set(parcel.id, { parcel, outline, dot });
    }
    const byZoom = () => {
      const close = map.getZoom() >= OUTLINE_ZOOM;
      (close ? outlines : contourDots).addTo(map);
      (close ? contourDots : outlines).remove();
    };
    const all = boundsOf(parcels.flatMap((p) => (p.geometry ? [p.geometry] : [])));
    if (all) map.fitBounds(all, { padding: [40, 40], maxZoom: 17, animate: false });
    byZoom();
    map.on('zoomend', byZoom);
    return () => {
      map.off('zoomend', byZoom);
      for (const layer of [outlines, contourDots, points]) layer.remove();
      plots.clear();
    };
  }, [map, parcels]);

  useEffect(() => {
    const plot = selectedId ? drawn.current.get(selectedId) : undefined;
    if (!map || !plot) return;
    const color = colorOf(plot.parcel);
    plot.outline?.setStyle({ color: COLORS.selected, weight: 4, fillOpacity: 0.3 }).bringToFront();
    plot.dot.setStyle({ color: COLORS.selected, weight: 3, radius: 9 }).bringToFront();
    // The card of the plot covers the left of the map, except on a phone, where it sits below it.
    const card = window.matchMedia('(min-width: 601px)').matches ? 350 : 40;
    map.fitBounds(boundsOf([plot.parcel.geometry!])!, { paddingTopLeft: [card, 60], paddingBottomRight: [60, 60], maxZoom: 18, animate: !still() });
    return () => {
      plot.outline?.setStyle({ color, weight: 3, fillOpacity: 0.18 });
      plot.dot.setStyle({ color: '#1e2318', weight: 2, radius: 7 });
    };
  }, [map, parcels, selectedId]);

  const showAll = () => {
    onSelect(null);
    const all = boundsOf(parcels.flatMap((p) => (p.geometry ? [p.geometry] : [])));
    if (map && all) map.fitBounds(all, { padding: [40, 40], maxZoom: 17, animate: !still() });
  };

  return (
    <>
      <div ref={host} className="parcel-map-canvas" role="region" aria-label="Carte satellite des parcelles" />
      <button type="button" className="button ghost small map-reset" onClick={showAll}>
        Voir toutes les parcelles
      </button>
      {imageryDown && (
        <p className="map-alert" role="status">
          Le fond satellite ne se charge pas (connexion ou fournisseur d'images). Les contours restent visibles.
        </p>
      )}
    </>
  );
}
