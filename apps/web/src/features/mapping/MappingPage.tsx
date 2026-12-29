import { useEffect, useId, useState, type ComponentType, type FormEvent } from 'react';
import { CalendarClock, MapPinned, RotateCw, Ruler, Users } from 'lucide-react';
import { useScope } from '../../app/Shell';
import { useAsync, usePortal, type AsyncState } from '../../data/portal';
import {
  DEFAULT_MAPPING_SETTINGS,
  invalidReasonLabel,
  MAPPING_FIELDS,
  mappingSettingsError,
  resolveMappingSettings,
  type MappingQualityReport,
  type MappingSettings,
} from '../../domain/field';
import { summarizeParcels } from '../../domain/parcels';
import { formatDate, formatDateTime, formatNumber, formatTime } from '../../lib/format';
import { mayAdminister, mayExport } from '../../security/sensitiveKeys';
import { ParcelPanel } from './ParcelPanel';

const ha = (v: number) => `${formatNumber(v, 2)} ha`;

/**
 * GPS mapping: how many plots are mapped and where they are (satellite map, site of the header),
 * then, as on the phone, the server checks of the contours and the capture settings, which
 * concern the whole cooperative and are the administrator's only.
 */
export function MappingPage() {
  const { source, session } = usePortal();
  const admin = !!session && mayAdminister(session.profile);
  const { scope, sites } = useScope();
  const parcels = useAsync(() => source.parcelMap(scope.siteId, true), [source, scope.siteId]);
  const report = useAsync(admin ? () => source.mappingQualityReport() : null, [source, admin]);

  const summary = parcels.data ? summarizeParcels(parcels.data) : null;
  // Without the map function, the checks still give the number of plots, for the whole cooperative.
  const wholeCooperative = !scope.siteId || sites.length === 1;
  const mapped = summary?.mapped ?? (parcels.error && wholeCooperative ? report.data?.plotsMapped : undefined);
  const siteLabel = scope.siteId ? (sites.find((s) => s.id === scope.siteId)?.name ?? '') : 'Tous vos sites';

  const cards: Array<{ label: string; value: string; hint: string; icon: ComponentType<{ className?: string }> }> = [
    { label: 'Cartographies effectuées', value: mapped == null ? '—' : formatNumber(mapped), hint: 'parcelles, au dernier relevé', icon: MapPinned },
    { label: 'Surface mesurée', value: summary ? ha(summary.measuredHa) : '—', hint: 'total des contours valides', icon: Ruler },
    { label: 'Planteurs cartographiés', value: summary ? formatNumber(summary.planters) : '—', hint: 'avec au moins une parcelle', icon: Users },
    {
      label: 'Dernière cartographie',
      value: summary?.lastCapturedAt ? formatDate(summary.lastCapturedAt) : '—',
      hint: summary?.lastCapturedAt ? `à ${formatTime(summary.lastCapturedAt)}, heure du Cameroun` : 'date et heure du relevé',
      icon: CalendarClock,
    },
  ];

  return (
    <div className="canvas">
      <div className="page">
        <div className="page-head">
          <div>
            <h1>Cartographie GPS</h1>
            <p className="sub">
              {admin ? 'Les parcelles relevées par les agents, les contrôles des contours et les règles de capture des téléphones.' : 'Les parcelles relevées par les agents, avec leur planteur et leur surface mesurée.'}
            </p>
          </div>
        </div>
        <ul className="kpis static" aria-label={`Cartographie, ${siteLabel}`}>
          {cards.map((c) => (
            <li key={c.label} className="kpi">
              <span className="kpi-icon">
                <c.icon className="icon" aria-hidden="true" />
              </span>
              <span className="kpi-label">{c.label}</span>
              <span className="kpi-value">{c.value}</span>
              <span className="kpi-hint">{c.hint}</span>
            </li>
          ))}
        </ul>
        <ParcelPanel parcels={parcels} siteLabel={siteLabel} siteChosen={!!scope.siteId} many={!scope.siteId && sites.length > 1} canExport={!!session && mayExport(session.profile)} />
        {admin && (
          <div className="admin-cols wide-side">
            <QualityPanel report={report} />
            <SettingsPanel />
          </div>
        )}
      </div>
    </div>
  );
}

function SettingsPanel() {
  const { source } = usePortal();
  const stored = useAsync(() => source.mappingSettings(), [source]);
  const [form, setForm] = useState<MappingSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{
    kind: 'ok' | 'error';
    text: string;
  } | null>(null);
  const ids = { kind: useId(), gnss: useId() };
  const fieldIds = useId();

  useEffect(() => {
    if (stored.data) setForm(resolveMappingSettings(stored.data));
  }, [stored.data]);

  const set = <K extends keyof MappingSettings>(key: K, value: MappingSettings[K]) => {
    setMessage(null);
    setForm((f) => (f ? { ...f, [key]: value } : f));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!form) return;
    const clean = resolveMappingSettings(form);
    const problem = mappingSettingsError(form);
    if (problem) {
      setMessage({ kind: 'error', text: problem });
      return;
    }
    setBusy(true);
    try {
      await source.saveMappingSettings(clean);
      setForm(clean);
      setMessage({
        kind: 'ok',
        text: 'Réglages enregistrés. Les téléphones les appliqueront après leur prochaine synchronisation.',
      });
    } catch (e) {
      setMessage({ kind: 'error', text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel form-panel" aria-labelledby="reglages-gps">
      <div className="panel-title">
        <h2 id="reglages-gps">Réglages de capture</h2>
      </div>
      {stored.error ? (
        <div className="notice error" role="alert">
          {stored.error.message}
        </div>
      ) : !form ? (
        <p className="empty" role="status">
          Chargement…
        </p>
      ) : (
        <form className="dialog-form" onSubmit={submit} noValidate>
          {MAPPING_FIELDS.map((f) => {
            const id = `${fieldIds}-${f.key}`;
            const hidden = (f.key === 'autoDistanceM' && form.autoKind !== 'distance') || (f.key === 'autoIntervalS' && form.autoKind !== 'time');
            return (
              <div key={f.key} className="field" hidden={hidden}>
                <label htmlFor={id}>{f.label}</label>
                <span className="unit-input">
                  <input
                    id={id}
                    type="number"
                    inputMode="decimal"
                    min={f.min}
                    max={f.max}
                    step="1"
                    value={form[f.key]}
                    onChange={(e) => set(f.key, Number(e.target.value))}
                    aria-describedby={`${id}-help`}
                  />
                  <span aria-hidden="true">{f.unit}</span>
                </span>
                <small id={`${id}-help`} className="help">
                  {f.help} Entre {f.min} et {f.max} {f.unit}.
                </small>
              </div>
            );
          })}
          <fieldset className="field checks">
            <legend>Points automatiques du contour marché</legend>
            <label className="check">
              <input type="radio" name={ids.kind} checked={form.autoKind === 'distance'} onChange={() => set('autoKind', 'distance')} />
              Selon la distance parcourue
            </label>
            <label className="check">
              <input type="radio" name={ids.kind} checked={form.autoKind === 'time'} onChange={() => set('autoKind', 'time')} />
              Selon le temps écoulé
            </label>
          </fieldset>
          <label className="check">
            <input id={ids.gnss} type="checkbox" checked={form.allowExternalGnss} onChange={(e) => set('allowExternalGnss', e.target.checked)} />
            Accepter un récepteur GNSS externe (Bluetooth)
          </label>
          {message && (
            <p className={message.kind === 'error' ? 'form-error' : 'form-ok'} role={message.kind === 'error' ? 'alert' : 'status'}>
              {message.text}
            </p>
          )}
          <div className="dialog-actions">
            <button
              type="button"
              className="button ghost"
              onClick={() => {
                // The declared-area threshold is not on this form: the phones keep the one they have.
                setForm({ ...DEFAULT_MAPPING_SETTINGS, areaGapPct: form.areaGapPct });
                setMessage({
                  kind: 'ok',
                  text: 'Valeurs par défaut remises dans le formulaire : enregistrez pour les appliquer.',
                });
              }}
            >
              Valeurs par défaut
            </button>
            <button type="submit" className="button" disabled={busy}>
              Enregistrer
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

function QualityPanel({ report }: { report: AsyncState<MappingQualityReport> }) {
  const r = report.data;

  return (
    <section className="panel" aria-labelledby="controles-gps">
      <div className="panel-title">
        <h2 id="controles-gps">Contrôles des parcelles</h2>
        <button type="button" className="button ghost small" onClick={() => report.reload()} disabled={report.loading}>
          <RotateCw className="icon" aria-hidden="true" /> Relancer
        </button>
      </div>
      {report.error ? (
        <div className="notice error" role="alert">
          {report.error.message}
        </div>
      ) : !r ? (
        <p className="empty" role="status">
          Contrôle en cours sur le serveur…
        </p>
      ) : (
        <>
          <p className="help detail-note">
            Calculé le {formatDateTime(r.generatedAt)} sur le dernier contour de chaque parcelle. {formatNumber(r.plotsMapped)} parcelles cartographiées,{' '}
            {formatNumber(r.polygons)} contours lisibles.
          </p>
          <ul className="checks-summary" aria-label="Résumé des contrôles">
            <li className={r.invalid.length ? 'bad' : 'good'}>
              <b>{formatNumber(r.invalid.length)}</b> contour
              {r.invalid.length > 1 ? 's' : ''} invalide
              {r.invalid.length > 1 ? 's' : ''}
            </li>
            <li className={r.overlaps.length ? 'bad' : 'good'}>
              <b>{formatNumber(r.overlaps.length)}</b> chevauchement
              {r.overlaps.length > 1 ? 's' : ''}
            </li>
          </ul>

          <QualityTable
            title="Contours invalides"
            empty="Aucun contour invalide."
            head={['Parcelle', 'Planteur', 'Problème']}
            rows={r.invalid.map((x) => [x.code ?? x.parcelleId, x.name ?? '—', invalidReasonLabel(x.reason)])}
          />
          <QualityTable
            title="Parcelles qui se chevauchent"
            empty="Aucun chevauchement au-delà de la tolérance."
            head={['Parcelle', 'Avec', 'Surface commune', 'Part de la plus petite']}
            numeric={[2, 3]}
            rows={r.overlaps.map((x) => [
              x.aCode ?? x.aId,
              x.bCode ?? x.bId,
              ha(x.overlapHa),
              x.overlapPct == null ? '—' : `${formatNumber(x.overlapPct, 1)} %`,
            ])}
          />
        </>
      )}
    </section>
  );
}

function QualityTable({ title, empty, head, rows, numeric = [] }: { title: string; empty: string; head: string[]; rows: string[][]; numeric?: number[] }) {
  const id = useId();
  return (
    <div className="quality-block">
      <h3 id={id}>{title}</h3>
      {rows.length === 0 ? (
        <p className="muted">{empty}</p>
      ) : (
        <div className="table-wrap panel-table">
          <table aria-labelledby={id}>
            <thead>
              <tr>
                {head.map((h, i) => (
                  <th key={h} scope="col" className={numeric.includes(i) ? 'right' : undefined}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, i) => (
                    <td key={i} className={numeric.includes(i) ? 'num right' : undefined}>
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
