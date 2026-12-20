import { useMemo, type ComponentType } from 'react';
import { ClipboardList, Download, FileCheck2, MapPin, UserRound } from 'lucide-react';
import { useScope } from '../../app/Shell';
import { useAsync, usePortal } from '../../data/portal';
import { reportLines } from '../../domain/admin';
import { reportCsv } from '../../lib/csv';
import { formatNumber } from '../../lib/format';
import { questionnaireTitle } from '../../survey/versionRegistry';

/**
 * The mobile « Rapports » screen: the cooperative figures, then the responses of the chosen
 * site and campaign by questionnaire, with a CSV export of both.
 */
export function ReportsPage() {
  const { source } = usePortal();
  const { scope, sites, campaigns } = useScope();
  const report = useAsync(() => source.report(), [source]);
  const rows = useAsync(
    () =>
      scope.campaignId
        ? source.exportResponses(scope, {
            status: 'toutes',
            questionnaire: null,
            olderThanDays: null,
          })
        : Promise.resolve([]),
    [source, scope.siteId, scope.campaignId]
  );
  const lines = useMemo(() => reportLines(rows.data ?? []), [rows.data]);
  const totals = lines.reduce(
    (t, l) => ({
      finalized: t.finalized + l.finalized,
      inProgress: t.inProgress + l.inProgress,
      total: t.total + l.total,
    }),
    { finalized: 0, inProgress: 0, total: 0 }
  );

  const siteLabel = scope.siteId ? (sites.find((s) => s.id === scope.siteId)?.name ?? '') : 'Tous les sites';
  const campaignName = campaigns.find((c) => c.id === scope.campaignId)?.name ?? '';
  const scopeLabel = `${siteLabel}, ${campaignName}`;
  const many = !scope.siteId;

  const onExport = () => {
    if (!report.data) return;
    const blob = new Blob([reportCsv(report.data, lines, questionnaireTitle, scopeLabel)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rapport-scpb-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const cards: Array<{
    label: string;
    value: number | undefined;
    hint: string;
    icon: ComponentType<{ className?: string }>;
  }> = [
    {
      label: 'Sites actifs',
      value: report.data?.sitesActive,
      hint: 'dans la coopérative',
      icon: MapPin,
    },
    {
      label: 'Agents terrain',
      value: report.data?.agents,
      hint: 'comptes au rôle agent',
      icon: UserRound,
    },
    {
      label: 'Enquêtes reçues',
      value: report.data?.responses,
      hint: 'toutes campagnes, tous états',
      icon: ClipboardList,
    },
    {
      label: 'Questionnaires publiés',
      value: report.data?.questionnairesPublished,
      hint: 'utilisables sur les téléphones',
      icon: FileCheck2,
    },
  ];

  return (
    <div className="canvas">
      <div className="page">
        <div className="page-head">
          <div>
            <h1>Rapports</h1>
            <p className="sub">Les chiffres de la coopérative, puis les enquêtes reçues pour {scopeLabel}.</p>
          </div>
          <button type="button" className="button" onClick={onExport} disabled={!report.data || !rows.data}>
            <Download className="icon" aria-hidden="true" />
            Exporter le rapport (CSV)
          </button>
        </div>

        {report.error ? (
          <div className="notice error" role="alert">
            {report.error.message}
          </div>
        ) : (
          <ul className="kpis static" aria-label="Chiffres de la coopérative">
            {cards.map((c) => (
              <li key={c.label} className="kpi">
                <span className="kpi-icon">
                  <c.icon className="icon" aria-hidden="true" />
                </span>
                <span className="kpi-label">{c.label}</span>
                <span className="kpi-row">
                  <span className="kpi-value">{c.value == null ? '—' : formatNumber(c.value)}</span>
                </span>
                <span className="kpi-hint">{c.hint}</span>
              </li>
            ))}
          </ul>
        )}

        <section className="panel" aria-labelledby="rapport-questionnaires">
          <div className="panel-title">
            <h2 id="rapport-questionnaires">Enquêtes reçues par questionnaire</h2>
            <span className="muted">{scopeLabel}</span>
          </div>
          {rows.error ? (
            <div className="notice error" role="alert">
              {rows.error.message}
            </div>
          ) : (
            <div className="table-wrap panel-table">
              <table>
                <caption className="sr-only">
                  Enquêtes reçues par {many ? 'site et ' : ''}questionnaire, pour {scopeLabel}
                </caption>
                <thead>
                  <tr>
                    {many && <th scope="col">Site</th>}
                    <th scope="col">Questionnaire</th>
                    <th scope="col" className="num right">
                      Finalisées
                    </th>
                    <th scope="col" className="num right">
                      En cours
                    </th>
                    <th scope="col" className="num right">
                      Total
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {!rows.data && (
                    <tr>
                      <td colSpan={many ? 5 : 4} className="empty">
                        Chargement…
                      </td>
                    </tr>
                  )}
                  {lines.map((l) => (
                    <tr key={`${l.siteName}-${l.templateKey}`}>
                      {many && <td>{l.siteName}</td>}
                      <td>{questionnaireTitle(l.templateKey)}</td>
                      <td className="num right">{formatNumber(l.finalized)}</td>
                      <td className="num right">{formatNumber(l.inProgress)}</td>
                      <td className="num right">{formatNumber(l.total)}</td>
                    </tr>
                  ))}
                  {rows.data && lines.length === 0 && (
                    <tr>
                      <td colSpan={many ? 5 : 4} className="empty">
                        Aucune enquête reçue pour ce site et cette campagne.
                      </td>
                    </tr>
                  )}
                </tbody>
                {lines.length > 1 && (
                  <tfoot>
                    <tr>
                      <th scope="row" colSpan={many ? 2 : 1}>
                        Total
                      </th>
                      <td className="num right">{formatNumber(totals.finalized)}</td>
                      <td className="num right">{formatNumber(totals.inProgress)}</td>
                      <td className="num right">{formatNumber(totals.total)}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
