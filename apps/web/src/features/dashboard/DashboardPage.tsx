import { useMemo } from 'react';
import { ChevronRight, CircleCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useScope } from '../../app/Shell';
import { listQuery, plantersQuery } from '../../app/urlState';
import { loadPlanterRows, planterRowsKey } from '../../data/planterRows';
import { cached, useAsync, usePortal } from '../../data/portal';
import { ANNUAL_TEMPLATE_KEY, STALE_DAYS } from '../../domain/indicators';
import { progressBySite, summarizePlanters, type PlanterSummary } from '../../domain/planters';
import { formatDate, formatNumber, formatPercent, formatTime } from '../../lib/format';
import { questionnaireTitle, snapshotFor } from '../../survey/versionRegistry';
import { CumulativeChart } from './CumulativeChart';
import { SiteBars } from './SiteBars';

const plural = (n: number, one: string, many: string) => (n > 1 ? many : one);

/** The finding is the title: one sentence that says where the campaign stands. */
function findingOf(p: PlanterSummary | null, finalizedSurveys: number): string {
  if (!p) return `${formatNumber(finalizedSurveys)} ${plural(finalizedSurveys, 'enquête annuelle finalisée', 'enquêtes annuelles finalisées')}`;
  if (p.total === 0) return 'Aucun planteur inscrit pour l’instant';
  if (p.remaining === 0) return `Les ${formatNumber(p.total)} planteurs ont leur enquête annuelle`;
  return `${formatNumber(p.finalized)} ${plural(p.finalized, 'planteur', 'planteurs')} sur ${formatNumber(p.total)} ${plural(p.finalized, 'a son', 'ont leur')} enquête annuelle`;
}

export function DashboardPage() {
  const { source } = usePortal();
  const { scope, sites, campaigns } = useScope();
  const chosenSites = useMemo(() => (scope.siteId ? sites.filter((s) => s.id === scope.siteId) : sites), [sites, scope.siteId]);
  const dash = useAsync(
    () => (scope.campaignId ? cached(`dash:${scope.siteId}:${scope.campaignId}`, () => source.dashboard(scope)) : Promise.resolve(null)),
    [source, scope.siteId, scope.campaignId]
  );
  // Same rows as the Planteurs page, so the two pages always show the same figures.
  const planters = useAsync(
    scope.campaignId && chosenSites.length > 0 ? () => cached(planterRowsKey(scope), () => loadPlanterRows(source, chosenSites, scope)) : null,
    [source, scope.campaignId, chosenSites]
  );

  if (!scope.campaignId)
    return (
      <div className="page">
        <h1>Aucune campagne</h1>
        <p className="muted" style={{ marginTop: 8 }}>
          Créez une campagne depuis la page Campagnes ou depuis l'application mobile.
        </p>
      </div>
    );
  if (dash.error)
    return (
      <div className="page">
        <div className="notice error" role="alert">
          {dash.error.message}
        </div>
      </div>
    );
  if (!dash.data || (planters.loading && !planters.data))
    return (
      <div className="page" role="status">
        Chargement des indicateurs…
      </div>
    );

  const d = dash.data;
  const c = d.coverage;
  const progress = planters.data ? summarizePlanters(planters.data) : null;
  const siteName = scope.siteId ? (chosenSites[0]?.name ?? '') : 'Tous vos sites';
  const campaignName = campaigns.find((x) => x.id === scope.campaignId)?.name ?? '';
  const annual = { questionnaire: ANNUAL_TEMPLATE_KEY };
  // One line per questionnaire and version: their sum is every survey received, like the list.
  const received = d.versions.reduce((n, v) => n + v.count, 0);
  const unknown = d.versions.filter((v) => !snapshotFor(v.templateKey, v.templateVersion));
  const unknownCount = unknown.reduce((n, v) => n + v.count, 0);
  // With one site chosen, its bar would only repeat the band above.
  const bars = planters.data && chosenSites.length > 1 ? progressBySite(chosenSites, planters.data) : [];

  const todo = [
    {
      n: d.staleInProgress,
      title: `${plural(d.staleInProgress, 'Enquête en cours', 'Enquêtes en cours')} depuis plus de ${STALE_DAYS} jours`,
      hint: 'Brouillons reçus mais jamais finalisés : à relancer auprès des agents.',
      to: `/reponses${listQuery(scope, { status: 'en_cours', olderThanDays: STALE_DAYS })}`,
    },
    {
      n: unknownCount,
      title: `${plural(unknownCount, 'Enquête', 'Enquêtes')} d'une version que le portail ne sait pas relire`,
      hint: unknown.length ? unknown.map((v) => `${questionnaireTitle(v.templateKey)} v${v.templateVersion}`).join(', ') : 'Affichées par clé, sans libellés.',
      to: unknown[0] ? `/reponses${listQuery(scope, { questionnaire: unknown[0].templateKey })}` : '',
    },
  ].filter((t) => t.n > 0);

  return (
    <>
      <section className="hero" aria-labelledby="constat">
        <div className="hero-inner">
          <div className="hero-lead">
            <p className="where">
              {siteName}, {campaignName}
            </p>
            <h1 id="constat">{findingOf(progress, c.finalized)}</h1>
            {progress?.rate != null && (
              <div className="hero-figure">
                <Link className="big-link" to={`/planteurs${plantersQuery(scope, { enquete: 'finalisee' })}`}>
                  <span className="big">{formatPercent(progress.rate)}</span>
                  <span className="big-caption">des planteurs ont une enquête annuelle finalisée</span>
                  <span className="meter" aria-hidden="true">
                    <span style={{ width: `${Math.round(progress.rate * 100)}%` }} />
                  </span>
                </Link>
              </div>
            )}
          </div>
          <CumulativeChart series={d.series} />
        </div>
      </section>

      {planters.error && (
        <div className="notice error home-notice" role="alert">
          L'avancement par planteur n'a pas pu être calculé : {planters.error.message}
        </div>
      )}

      <nav className="figures four" aria-label="Chiffres clés">
        <Link className="figure" to={`/reponses${listQuery(scope)}`}>
          <span className="label">
            Enquêtes reçues <ChevronRight className="icon" aria-hidden="true" />
          </span>
          <div className="value">{formatNumber(received)}</div>
          <span className="hint">tous questionnaires, finalisées ou en cours</span>
        </Link>
        <Link className="figure" to={`/reponses${listQuery(scope, { ...annual, status: 'finalisee' })}`}>
          <span className="label">
            Enquêtes annuelles finalisées <ChevronRight className="icon" aria-hidden="true" />
          </span>
          <div className="value">{formatNumber(c.finalized)}</div>
          <span className="hint">
            {progress && progress.finalized !== c.finalized
              ? `pour ${formatNumber(progress.finalized)} ${plural(progress.finalized, 'planteur', 'planteurs')}`
              : 'dans la campagne choisie'}
          </span>
        </Link>
        <Link className="figure" to={`/planteurs${plantersQuery(scope, { enquete: 'restants' })}`}>
          <span className="label">
            Enquêtes annuelles restantes <ChevronRight className="icon" aria-hidden="true" />
          </span>
          <div className={`value${progress ? '' : ' na'}`}>{progress ? formatNumber(progress.remaining) : 'Indisponible'}</div>
          <span className="hint">{progress ? `planteurs, dont ${formatNumber(progress.inProgress)} en cours` : 'planteurs sans enquête finalisée'}</span>
        </Link>
        <div className="figure still">
          <span className="label">Dernière réception</span>
          {d.lastReceivedAt ? (
            <>
              <div className="value">
                <time dateTime={d.lastReceivedAt}>{formatDate(d.lastReceivedAt)}</time>
              </div>
              <span className="hint">
                à <b>{formatTime(d.lastReceivedAt)}</b>, heure du Cameroun
              </span>
            </>
          ) : (
            <>
              <div className="value na">Aucune</div>
              <span className="hint">pas encore d'enquête reçue</span>
            </>
          )}
        </div>
      </nav>

      <div className={`home-cols${bars.length > 0 ? '' : ' single'}`}>
        <section aria-labelledby="a-traiter">
          <h2 id="a-traiter" className="section-title">
            À traiter
          </h2>
          {todo.length === 0 ? (
            <p className="calm">
              <CircleCheck className="icon" aria-hidden="true" /> Rien en attente pour ce périmètre.
            </p>
          ) : (
            <ul className="todo">
              {todo.map((t) => (
                <li key={t.title}>
                  <Link to={t.to}>
                    <span className="n">{t.n}</span>
                    <span className="what">
                      <b>{t.title}</b>
                      <span>{t.hint}</span>
                    </span>
                    <ChevronRight className="icon" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        {bars.length > 0 && (
          <section aria-labelledby="sites">
            <h2 id="sites" className="section-title">
              Planteurs enquêtés par site
            </h2>
            <SiteBars bars={bars} scope={scope} />
          </section>
        )}
      </div>
    </>
  );
}
