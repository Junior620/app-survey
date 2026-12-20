import { useEffect, useId, useState, type FormEvent } from 'react';
import { RotateCw } from 'lucide-react';
import { useAsync, usePortal } from '../../data/portal';
import {
  DEFAULT_MAPPING_SETTINGS,
  invalidReasonLabel,
  MAPPING_FIELDS,
  mappingSettingsError,
  resolveMappingSettings,
  type MappingSettings,
} from '../../domain/field';
import { formatDateTime, formatNumber } from '../../lib/format';

const ha = (v: number) => `${formatNumber(v, 2)} ha`;

/**
 * GPS mapping, as on the phone (« Réglages de cartographie », « Contrôles cartographie »):
 * the capture settings of the cooperative, and the server checks of the plot contours.
 */
export function MappingPage() {
  return (
    <div className="canvas">
      <div className="page">
        <div className="page-head">
          <div>
            <h1>Cartographie GPS</h1>
            <p className="sub">Les règles de capture des parcelles sur les téléphones, et les contrôles des contours reçus.</p>
          </div>
        </div>
        <div className="admin-cols wide-side">
          <QualityPanel />
          <SettingsPanel />
        </div>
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
                setForm({ ...DEFAULT_MAPPING_SETTINGS });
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

function QualityPanel() {
  const { source } = usePortal();
  const report = useAsync(() => source.mappingQualityReport(), [source]);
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
            <li className={r.areaGaps.length ? 'bad' : 'good'}>
              <b>{formatNumber(r.areaGaps.length)}</b> écart
              {r.areaGaps.length > 1 ? 's' : ''} de surface au-delà de {formatNumber(r.areaGapPct)} %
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
          <QualityTable
            title="Surface mesurée et surface déclarée"
            empty="Aucun écart important."
            head={['Parcelle', 'Planteur', 'Déclarée', 'Mesurée', 'Écart']}
            numeric={[2, 3, 4]}
            rows={r.areaGaps.map((x) => [
              x.code ?? x.parcelleId,
              x.name ?? '—',
              ha(x.declaredHa),
              ha(x.measuredHa),
              `${x.gapPct > 0 ? '+' : ''}${formatNumber(x.gapPct, 1)} %`,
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
