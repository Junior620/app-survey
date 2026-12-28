import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download } from 'lucide-react';
import { useAsync, usePortal } from '../../data/portal';
import type { ShareTable } from '../../domain/protection';
import { protectionShareCsv } from '../../lib/csv';
import { formatDayKey, formatNumber } from '../../lib/format';
import { mayProtect } from '../../security/sensitiveKeys';

/**
 * Figures that may leave the protection team: by zone, with small numbers already hidden by the
 * server (never here). No filter on purpose: comparing two tables would give hidden numbers back.
 */
export function ProtectionSharePage() {
  const { source, session } = usePortal();
  const canDownload = !!session && mayProtect(session.profile);
  const [ref, setRef] = useState('');
  const table = useAsync(() => source.protectionShare(ref || null), [source, ref]);
  const id = useId();
  const t = table.data;
  const download = (d: ShareTable) => {
    const url = URL.createObjectURL(new Blob([protectionShareCsv(d)], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `travail-des-enfants-${d.referenceDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const cell = (n: number | null) => <td className="num right">{n === null ? <span className="muted">masqué</span> : formatNumber(n)}</td>;
  return (
    <div className="canvas">
      <div className="page">
        <p className="crumbs">
          <Link to="/protection">Protection de l'enfant</Link>
          <span aria-hidden="true">›</span>
          <span>Tableau à partager</span>
        </p>
        <div className="page-head">
          <div>
            <h1>Tableau à partager</h1>
            <p className="sub">
              Nombre d’enfants par zone, sans nom ni dossier. {t && `Les nombres de 1 à ${t.threshold - 1} sont masqués, ainsi que ceux qui permettraient de les retrouver.`}
            </p>
          </div>
          <div className="head-tools">
            <div className="field inline">
              <label htmlFor={id}>Situation au</label>
              <input id={id} type="date" value={ref || (t?.referenceDate ?? '')} onChange={(e) => setRef(e.target.value)} />
            </div>
            {canDownload && (
              <button type="button" className="button" disabled={!t} onClick={() => t && download(t)}>
                <Download className="icon" aria-hidden="true" />
                Télécharger (CSV)
              </button>
            )}
          </div>
        </div>
        {table.error ? (
          <div className="notice error" role="alert">
            {table.error.message}
          </div>
        ) : !t ? (
          <p className="empty" role="status">
            Chargement…
          </p>
        ) : (
          <section className="panel">
            <div className="table-wrap panel-table">
              <table>
                <caption className="sr-only">Travail des enfants par zone au {formatDayKey(t.referenceDate)}</caption>
                <thead>
                  <tr>
                    <th scope="col">Zone des faits</th>
                    <th scope="col" className="right">À confirmer</th>
                    <th scope="col" className="right">Confirmés ouverts</th>
                    <th scope="col" className="right">Résolus vérifiés</th>
                  </tr>
                </thead>
                <tbody>
                  {t.zones.map((z) => (
                    <tr key={z.name}>
                      <th scope="row">{z.name}</th>
                      {cell(z.toConfirm)}
                      {cell(z.open)}
                      {cell(z.resolved)}
                    </tr>
                  ))}
                  {t.zones.length === 0 && (
                    <tr>
                      <td colSpan={4} className="empty">
                        Aucun cas enregistré.
                      </td>
                    </tr>
                  )}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row">Total</th>
                    {cell(t.total.toConfirm)}
                    {cell(t.total.open)}
                    {cell(t.total.resolved)}
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
