import { lazy, Suspense, useId, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, RotateCw, Search, X } from 'lucide-react';
import type { AsyncState } from '../../data/portal';
import { matchesParcel, summarizeParcels, verticesOf, type MappedParcel, type ParcelGeometry } from '../../domain/parcels';
import { formatDateTime, formatHa, formatNumber } from '../../lib/format';
import { coordinate, download, exportName, parcelPointsCsv, parcelsGeoJson } from '../../lib/parcelExport';

const ParcelMap = lazy(() => import('./ParcelMap'));

/** Lines shown beside the map; the search reaches the others. */
const LIST_LIMIT = 60;

const planterOf = (p: MappedParcel) => p.planterName ?? p.planterCode ?? 'Planteur non lié';

/** What was measured: an area for an outline, nothing for a point. */
function areaOf(p: MappedParcel): string {
  if (p.kind === 'point') return 'Point GPS, sans surface';
  if (p.kind === 'illisible') return 'Relevé illisible';
  if (!p.valid) return 'Contour à corriger, sans surface';
  return p.measuredHa == null ? 'Surface non calculée' : formatHa(p.measuredHa);
}

/** Files for a mapping software (GeoJSON) or a spreadsheet (one line per point). */
function ExportButtons({ parcels, label, small }: { parcels: MappedParcel[]; label: string | null; small?: boolean }) {
  const style = `button ghost${small ? ' small' : ''}`;
  const none = parcels.length === 0;
  return (
    <>
      <button type="button" className={style} disabled={none} onClick={() => download(parcelsGeoJson(parcels), 'application/geo+json', exportName(label, 'geojson'))}>
        <Download className="icon" aria-hidden="true" /> GeoJSON (SIG)
      </button>
      <button type="button" className={style} disabled={none} onClick={() => download(parcelPointsCsv(parcels), 'text/csv;charset=utf-8', exportName(label, 'csv'))}>
        <Download className="icon" aria-hidden="true" /> Coordonnées (CSV)
      </button>
    </>
  );
}

/** Every point of the outline, in the order it was walked. */
function Coordinates({ geometry }: { geometry: ParcelGeometry }) {
  const [copied, setCopied] = useState<'ok' | 'error' | null>(null);
  const traces = verticesOf(geometry);
  const count = traces.reduce((n, t) => n + t.points.length, 0);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(traces.map((t) => t.points.map(([lat, lng]) => `${coordinate(lat)}, ${coordinate(lng)}`).join('\n')).join('\n\n'));
      setCopied('ok');
    } catch {
      setCopied('error');
    }
  };
  return (
    <details className="parcel-coords">
      <summary>{geometry.type === 'Point' ? 'Coordonnées du point GPS' : `Coordonnées du contour (${formatNumber(count)} points)`}</summary>
      <div className="parcel-coords-table">
        <table aria-label="Coordonnées de la parcelle">
          <thead>
            <tr>
              <th scope="col">Point</th>
              <th scope="col" className="right">
                Latitude
              </th>
              <th scope="col" className="right">
                Longitude
              </th>
            </tr>
          </thead>
          {traces.map((t, i) => (
            <tbody key={i}>
              {traces.length > 1 && (
                <tr>
                  <th scope="rowgroup" colSpan={3}>
                    {t.hole ? 'Trou' : 'Contour'} {i + 1}
                  </th>
                </tr>
              )}
              {t.points.map(([lat, lng], n) => (
                <tr key={n}>
                  <td className="num">{n + 1}</td>
                  <td className="num right">{coordinate(lat)}</td>
                  <td className="num right">{coordinate(lng)}</td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
      <p className="parcel-coords-foot">
        <span className="muted">Degrés décimaux, WGS 84</span>
        <button type="button" className="button ghost small" onClick={() => void copy()}>
          {copied === 'ok' ? <Check className="icon" aria-hidden="true" /> : <Copy className="icon" aria-hidden="true" />}
          <span role="status">{copied === 'ok' ? 'Copié' : copied === 'error' ? 'Copie refusée' : 'Copier'}</span>
        </button>
      </p>
    </details>
  );
}

export function ParcelPanel({
  parcels,
  siteLabel,
  siteChosen,
  many,
  canExport,
}: {
  parcels: AsyncState<MappedParcel[]>;
  siteLabel: string;
  siteChosen: boolean;
  many: boolean;
  canExport: boolean;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const searchId = useId();
  const frame = useRef<HTMLDivElement>(null);
  const all = useMemo(() => parcels.data ?? [], [parcels.data]);
  const onMap = useMemo(() => all.filter((p) => p.geometry), [all]);
  const summary = summarizeParcels(all);
  const missing = all.length - onMap.length;
  const found = useMemo(() => all.filter((p) => matchesParcel(p, search)), [all, search]);
  const toCorrect = onMap.filter((p) => p.kind === 'contour' && !p.valid).length;
  const exportable = useMemo(() => found.filter((p) => p.geometry), [found]);
  const selected = all.find((p) => p.id === selectedId) ?? null;

  const pickInList = (id: string) => {
    setSelectedId(id === selectedId ? null : id);
    // On a narrow screen the list is under the map: bring the map back into view.
    if (id !== selectedId) frame.current?.scrollIntoView({ block: 'nearest' });
  };

  return (
    <section className="panel parcel-panel" aria-labelledby="carte-parcelles">
      <div className="panel-title">
        <h2 id="carte-parcelles">Parcelles sur la carte satellite</h2>
        <span className="muted">{siteLabel}</span>
      </div>
      {parcels.error ? (
        <div className="notice error in-panel" role="alert">
          <span>La carte n'a pas pu être chargée : {parcels.error.message}</span>
          <button type="button" className="button ghost small push" onClick={parcels.reload}>
            <RotateCw className="icon" aria-hidden="true" /> Réessayer
          </button>
        </div>
      ) : !parcels.data ? (
        <p className="empty" role="status">
          Chargement des parcelles…
        </p>
      ) : all.length === 0 ? (
        <p className="empty">Aucune parcelle cartographiée pour l'instant. Les contours marchés par les agents apparaîtront ici après leur synchronisation.</p>
      ) : (
        <>
          <ul className="map-legend" aria-label="Légende">
            <li>
              <span className="swatch contour" aria-hidden="true" /> {formatNumber(summary.contours)} {summary.contours > 1 ? 'contours' : 'contour'}
            </li>
            {toCorrect > 0 && (
              <li>
                <span className="swatch invalid" aria-hidden="true" /> dont {formatNumber(toCorrect)} à corriger
              </li>
            )}
            {summary.points > 0 && (
              <li>
                <span className="swatch point" aria-hidden="true" /> {formatNumber(summary.points)} {summary.points > 1 ? 'points GPS' : 'point GPS'}, sans contour
              </li>
            )}
            {missing > 0 && (
              <li className="muted">
                {formatNumber(missing)} {missing > 1 ? 'relevés illisibles, absents' : 'relevé illisible, absent'} de la carte
              </li>
            )}
          </ul>
          {canExport && (
            <div className="parcel-export" role="group" aria-label="Exporter les parcelles">
              <ExportButtons parcels={exportable} label={siteChosen ? siteLabel : null} />
              <span className="muted">
                {formatNumber(exportable.length)} {exportable.length > 1 ? 'parcelles' : 'parcelle'}
                {search.trim() ? ', selon la recherche' : ''}
              </span>
            </div>
          )}
          <div className="parcel-map">
            <div className="parcel-map-main">
              <div ref={frame} className="parcel-map-frame">
                <Suspense
                  fallback={
                    <p className="empty" role="status">
                      Chargement de la carte…
                    </p>
                  }
                >
                  <ParcelMap parcels={onMap} selectedId={selected?.id ?? null} onSelect={setSelectedId} />
                </Suspense>
              </div>
              <div aria-live="polite">
                {selected && (
                  <div className="parcel-card">
                    <div className="parcel-card-head">
                      <h3>{planterOf(selected)}</h3>
                      <button type="button" className="icon-button" onClick={() => setSelectedId(null)} aria-label="Fermer la fiche de la parcelle">
                        <X className="icon" aria-hidden="true" />
                      </button>
                    </div>
                    <dl>
                      <dt>Surface mesurée</dt>
                      <dd>{areaOf(selected)}</dd>
                      <dt>Parcelle</dt>
                      <dd>{[selected.code, selected.name].filter(Boolean).join(', ') || '—'}</dd>
                      <dt>Code planteur</dt>
                      <dd>{selected.planterCode ?? '—'}</dd>
                      {many && (
                        <>
                          <dt>Site</dt>
                          <dd>{selected.siteName || '—'}</dd>
                        </>
                      )}
                      <dt>Relevé le</dt>
                      <dd>{formatDateTime(selected.capturedAt)}</dd>
                    </dl>
                    {selected.geometry && <Coordinates key={selected.id} geometry={selected.geometry} />}
                    {canExport && selected.geometry && (
                      <div className="parcel-card-export" role="group" aria-label="Exporter cette parcelle">
                        <ExportButtons parcels={[selected]} label={selected.code ?? selected.planterCode} small />
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
            <div className="parcel-list">
              <div className="field search filled">
                <label htmlFor={searchId} className="sr-only">
                  Rechercher une parcelle ou un planteur
                </label>
                <Search className="icon" aria-hidden="true" />
                <input id={searchId} type="search" value={search} onChange={(e) => setSearch(e.target.value)} autoComplete="off" placeholder="Planteur ou parcelle" />
              </div>
              <ul>
                {found.slice(0, LIST_LIMIT).map((p) => (
                  <li key={p.id}>
                    <button type="button" aria-pressed={p.id === selectedId} onClick={() => pickInList(p.id)}>
                      <b>{planterOf(p)}</b>
                      <span>
                        {p.code ? `${p.code} · ` : ''}
                        {areaOf(p)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              <p className="muted" role="status">
                {found.length === 0
                  ? 'Aucune parcelle pour cette recherche.'
                  : found.length > LIST_LIMIT
                    ? `${formatNumber(LIST_LIMIT)} parcelles affichées sur ${formatNumber(found.length)} : précisez la recherche.`
                    : `${formatNumber(found.length)} ${found.length > 1 ? 'parcelles' : 'parcelle'}`}
              </p>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
