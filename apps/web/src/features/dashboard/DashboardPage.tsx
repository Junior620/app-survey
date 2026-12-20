import { ArrowRight, ChevronRight, CircleCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useScope } from '../../app/Shell';
import { listQuery, scopeQuery } from '../../app/urlState';
import { cached, useAsync, usePortal } from '../../data/portal';
import { ANNUAL_TEMPLATE_KEY, STALE_DAYS } from '../../domain/indicators';
import { formatNumber, formatPercent } from '../../lib/format';
import { mayEditTargets } from '../../security/sensitiveKeys';
import { questionnaireTitle, snapshotFor } from '../../survey/versionRegistry';
import { CumulativeChart } from './CumulativeChart';
import { SiteBars } from './SiteBars';

const plural = (n: number, one: string, many: string) => (n > 1 ? many : one);

export function DashboardPage() {
  const { source, session } = usePortal();
  const { scope, sites, campaigns } = useScope();
  const dash = useAsync(
    () => (scope.campaignId ? cached(`dash:${scope.siteId}:${scope.campaignId}`, () => source.dashboard(scope)) : Promise.resolve(null)),
    [source, scope.siteId, scope.campaignId]
  );

  if (!scope.campaignId)
    return (
      <div className="page">
        <h1>Aucune campagne</h1>
        <p className="muted" style={{ marginTop: 8 }}>
          Créez une campagne depuis l'application mobile (Administration › Campagnes).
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
  if (!dash.data)
    return (
      <div className="page" role="status">
        Chargement des indicateurs…
      </div>
    );

  const d = dash.data;
  const c = d.coverage;
  const siteName = scope.siteId ? (sites.find((s) => s.id === scope.siteId)?.name ?? '') : 'Tous vos sites';
  const campaignName = campaigns.find((x) => x.id === scope.campaignId)?.name ?? '';
  const canTarget = !!session && mayEditTargets(session.profile);
  const annual = { questionnaire: ANNUAL_TEMPLATE_KEY };
  const unknown = d.versions.filter((v) => !snapshotFor(v.templateKey, v.templateVersion));
  // With one site chosen, its bar would only repeat the band above.
  const showSites = d.bySite.length > 1;
  const unknownCount = unknown.reduce((n, v) => n + v.count, 0);

  // The finding is the title (one sentence that says where the campaign stands).
  const finding =
    c.targetCount == null
      ? `${formatNumber(c.finalized)} ${plural(c.finalized, 'enquête annuelle finalisée', 'enquêtes annuelles finalisées')}, sans cible définie`
      : c.remaining === 0
        ? `Les ${c.targetCount} planteurs ciblés ont leur enquête annuelle`
        : `${c.covered} planteurs ciblés sur ${c.targetCount} ont leur enquête annuelle`;

  const todo = [
    {
      n: d.staleInProgress,
      title: `${plural(d.staleInProgress, 'Enquête en cours', 'Enquêtes en cours')} depuis plus de ${STALE_DAYS} jours`,
      hint: 'Brouillons reçus mais jamais finalisés : à relancer auprès des agents.',
      to: `/reponses${listQuery(scope, { status: 'en_cours', olderThanDays: STALE_DAYS })}`,
    },
    {
      n: unknownCount,
      title: `${plural(unknownCount, 'Réponse', 'Réponses')} d'une version que le portail ne sait pas relire`,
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
            <h1 id="constat">{finding}</h1>
            <div className="hero-figure">
              {c.targetCount == null ? (
                <>
                  <p className="missing">Cible non renseignée</p>
                  <p className="big-caption">La couverture se calcule sur la liste des planteurs à enquêter.</p>
                  {canTarget && scope.siteId && (
                    <Link className="button ghost" to={`/cibles${scopeQuery(scope)}`}>
                      Définir la cible <ArrowRight className="icon" aria-hidden="true" />
                    </Link>
                  )}
                </>
              ) : (
                <Link className="big-link" to={`/reponses${listQuery(scope, { ...annual, status: 'finalisee' })}`}>
                  <span className="big">{formatPercent(c.rate ?? 0)}</span>
                  <span className="big-caption">de la cible couverte</span>
                  <span className="meter" role="img" aria-label={`${formatPercent(c.rate ?? 0)} de la cible couverte`}>
                    <span style={{ width: `${Math.round((c.rate ?? 0) * 100)}%` }} />
                  </span>
                </Link>
              )}
            </div>
          </div>
          <CumulativeChart series={d.series} />
        </div>
      </section>

      <nav className="figures" aria-label="Chiffres clés">
        <Link className="figure" to={`/reponses${listQuery(scope, { ...annual, status: 'finalisee' })}`}>
          <span className="label">
            Enquêtes finalisées <ChevronRight className="icon" aria-hidden="true" />
          </span>
          <div className="value">{formatNumber(c.finalized)}</div>
          <span className="hint">
            {c.covered != null && c.covered !== c.finalized
              ? `enquêtes annuelles reçues, pour ${formatNumber(c.covered)} ${plural(c.covered, 'planteur ciblé', 'planteurs ciblés')}`
              : 'enquêtes annuelles reçues'}
          </span>
        </Link>
        <Link className="figure" to={`/reponses${listQuery(scope, { vue: 'restants' })}`}>
          <span className="label">
            Planteurs restants <ChevronRight className="icon" aria-hidden="true" />
          </span>
          {c.remaining == null ? <div className="value na">Cible non renseignée</div> : <div className="value">{formatNumber(c.remaining)}</div>}
          <span className="hint">ciblés, sans enquête finalisée</span>
        </Link>
        <Link className="figure" to={`/reponses${listQuery(scope, { ...annual, status: 'en_cours' })}`}>
          <span className="label">
            Enquêtes en cours <ChevronRight className="icon" aria-hidden="true" />
          </span>
          <div className="value">{formatNumber(c.inProgress)}</div>
          <span className="hint">brouillons d'enquête annuelle reçus</span>
        </Link>
      </nav>

      <div className={`home-cols${showSites ? '' : ' single'}`}>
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
        {showSites && (
          <section aria-labelledby="sites">
            <h2 id="sites" className="section-title">
              Couverture par site
            </h2>
            <SiteBars bars={d.bySite} scope={scope} />
          </section>
        )}
      </div>
    </>
  );
}
