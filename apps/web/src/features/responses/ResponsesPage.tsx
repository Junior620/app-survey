import { useState } from 'react';
import { ChevronLeft, ChevronRight, Download, X } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { useScope } from '../../app/Shell';
import { listQuery, readFilters, scopeQuery } from '../../app/urlState';
import { useAsync, usePortal } from '../../data/portal';
import type { ResponseFilters, StatusFilter } from '../../domain/types';
import { STATUS_LABELS } from '../../domain/types';
import { responsesCsv } from '../../lib/csv';
import { formatDateTime, formatNumber } from '../../lib/format';
import { mayExport } from '../../security/sensitiveKeys';
import { questionnaireIds, questionnaireTitle, snapshotFor } from '../../survey/versionRegistry';

const PAGE_SIZE = 25;

export function ResponsesPage() {
  return (
    <div className="page">
      <div className="page-head">
        <h1>Enquêtes reçues</h1>
      </div>
      <ResponsesView />
    </div>
  );
}

function statusChip(status: string) {
  const cls = status === 'submitted' ? 'ok' : status === 'in_progress' ? 'wait' : '';
  return <span className={`status ${cls}`}>{STATUS_LABELS[status] ?? status}</span>;
}

function ResponsesView() {
  const { source, session } = usePortal();
  const { scope } = useScope();
  const [params, setParams] = useSearchParams();
  const filters = readFilters(params);
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const result = useAsync(
    () => (scope.campaignId ? source.responses(scope, filters, page - 1, PAGE_SIZE) : Promise.resolve({ rows: [], total: 0 })),
    [source, scope.siteId, scope.campaignId, filters.status, filters.questionnaire, filters.olderThanDays, page]
  );

  const setFilter = (patch: Partial<ResponseFilters>) => {
    const next = new URLSearchParams(listQuery(scope, { ...filters, ...patch }));
    setParams(next);
  };
  const goPage = (n: number) => {
    const next = new URLSearchParams(params);
    if (n > 1) next.set('page', String(n));
    else next.delete('page');
    setParams(next);
  };

  const onExport = async () => {
    setExporting(true);
    setExportError(null);
    try {
      const rows = await source.exportResponses(scope, filters);
      const blob = new Blob([responsesCsv(rows, questionnaireTitle)], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `enquetes-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      setExportError((error as Error).message);
    } finally {
      setExporting(false);
    }
  };

  const total = result.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const canExport = session ? mayExport(session.profile) : false;
  const filtered = filters.status !== 'toutes' || !!filters.questionnaire || !!filters.olderThanDays;

  return (
    <>
      <form className="filters" onSubmit={(e) => e.preventDefault()} aria-label="Filtres">
        <div className="field">
          <label htmlFor="f-statut">Statut</label>
          <select id="f-statut" value={filters.status} onChange={(e) => setFilter({ status: e.target.value as StatusFilter, olderThanDays: null })}>
            <option value="toutes">Tous les statuts</option>
            <option value="finalisee">Finalisées</option>
            <option value="en_cours">En cours ou brouillon</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="f-questionnaire">Questionnaire</label>
          <select id="f-questionnaire" value={filters.questionnaire ?? ''} onChange={(e) => setFilter({ questionnaire: e.target.value || null })}>
            <option value="">Tous les questionnaires</option>
            {questionnaireIds().map((id) => (
              <option key={id} value={id}>
                {questionnaireTitle(id)}
              </option>
            ))}
          </select>
        </div>
        {filters.olderThanDays && (
          <span className="chip wait" style={{ alignSelf: 'center', minHeight: 32 }}>
            Reçues il y a plus de {filters.olderThanDays} jours
            <button type="button" onClick={() => setFilter({ olderThanDays: null })} aria-label="Retirer ce filtre">
              <X className="icon" style={{ width: 16, height: 16 }} aria-hidden="true" />
            </button>
          </span>
        )}
        {filtered && (
          <button type="button" className="link-button" onClick={() => setFilter({ status: 'toutes', questionnaire: null, olderThanDays: null })}>
            Effacer les filtres
          </button>
        )}
        <span className="spacer" />
        {canExport && (
          <button type="button" className="button ghost" onClick={onExport} disabled={exporting || total === 0}>
            <Download className="icon" aria-hidden="true" />
            {exporting ? 'Export…' : `Exporter ${formatNumber(total)} ligne${total > 1 ? 's' : ''} (CSV)`}
          </button>
        )}
      </form>
      {exportError && (
        <div className="notice error" role="alert">
          {exportError}
        </div>
      )}

      <p role="status" aria-live="polite" className="muted" style={{ marginBottom: 12 }}>
        {result.loading
          ? 'Chargement…'
          : `${formatNumber(total)} enquête${total > 1 ? 's' : ''}${filtered ? ' pour ces filtres' : ''}, de la plus récente à la plus ancienne`}
      </p>
      {result.error ? (
        <div className="notice error" role="alert">
          {result.error.message}
        </div>
      ) : (
        <div className="table-wrap">
          <table className="stack">
            <caption className="sr-only">Enquêtes reçues, de la plus récente à la plus ancienne</caption>
            <thead>
              <tr>
                <th scope="col">Planteur</th>
                <th scope="col">Questionnaire</th>
                <th scope="col">Statut</th>
                <th scope="col">Reçue le</th>
                <th scope="col">{scope.siteId ? 'Agent' : 'Agent et site'}</th>
                <th scope="col">
                  <span className="sr-only">Ouvrir</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {result.data?.rows.map((r) => {
                const href = `/reponses/${encodeURIComponent(r.id)}${scopeQuery(scope)}`;
                return (
                  <tr key={r.id}>
                    <td>
                      <div className="who">
                        <Link to={href}>{r.planterName ?? r.planterCode ?? 'Planteur non lié'}</Link>
                      </div>
                      <div className="sub">
                        {r.planterName ? r.planterCode : r.planterCode ? 'Nom masqué' : ''}
                      </div>
                    </td>
                    <td>
                      {questionnaireTitle(r.templateKey)} <span className="tag">v{r.templateVersion}</span>
                      {!snapshotFor(r.templateKey, r.templateVersion) && <div className="sub" style={{ color: 'var(--wait)' }}>Version non disponible</div>}
                    </td>
                    <td className="st">{statusChip(r.status)}</td>
                    <td className="num when">{formatDateTime(r.receivedAt)}</td>
                    <td data-hide-sm>
                      {r.agentName ?? '—'}
                      {!scope.siteId && <div className="sub">{r.siteName}</div>}
                    </td>
                    <td className="go">
                      <Link to={href} aria-label={`Ouvrir l'enquête ${r.planterCode ?? ''} reçue le ${formatDateTime(r.receivedAt)}`}>
                        <ChevronRight className="icon" aria-hidden="true" />
                      </Link>
                    </td>
                  </tr>
                );
              })}
              {result.data && result.data.rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="empty">
                    {filtered ? 'Aucune enquête pour ces filtres. Effacez-les pour tout revoir.' : 'Aucune enquête reçue pour ce périmètre.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <nav className="pager" aria-label="Pages">
          <button type="button" className="button ghost" onClick={() => goPage(page - 1)} disabled={page <= 1}>
            <ChevronLeft className="icon" aria-hidden="true" />
            Précédente
          </button>
          <span>
            Page {page} sur {pages}
          </span>
          <button type="button" className="button ghost" onClick={() => goPage(page + 1)} disabled={page >= pages}>
            Suivante
            <ChevronRight className="icon" aria-hidden="true" />
          </button>
        </nav>
      )}
    </>
  );
}
