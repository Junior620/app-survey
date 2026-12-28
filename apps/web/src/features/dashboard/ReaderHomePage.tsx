import { useMemo, type ComponentType } from 'react';
import { CircleCheck, Hourglass, MapPinned, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useScope } from '../../app/Shell';
import { plantersQuery, scopeQuery } from '../../app/urlState';
import { loadFieldPlanterRows, planterRowsKey } from '../../data/planterRows';
import { cached, useAsync, usePortal } from '../../data/portal';
import { summarizeParcels } from '../../domain/parcels';
import { progressBySite, summarizePlanters } from '../../domain/planters';
import { formatNumber, formatPercent } from '../../lib/format';
import { SiteBars } from './SiteBars';

/**
 * Home of the role « Utilisateur » (migration 031): where the campaign stands, from the planters and
 * the plots only. The administrator's home reads the surveys, which this role never does.
 */
export function ReaderHomePage() {
  const { source } = usePortal();
  const { scope, sites, campaigns } = useScope();
  const chosenSites = useMemo(() => (scope.siteId ? sites.filter((s) => s.id === scope.siteId) : sites), [sites, scope.siteId]);
  // Same rows, same cache as the Planteurs page: the two pages always show the same figures.
  const planters = useAsync(
    chosenSites.length > 0 ? () => cached(planterRowsKey(scope), () => loadFieldPlanterRows(source, scope)) : null,
    [source, scope.campaignId, chosenSites]
  );
  const plots = useAsync(() => source.parcelMap(scope.siteId, false), [source, scope.siteId]);

  const summary = planters.data ? summarizePlanters(planters.data) : null;
  const mapped = plots.data ? summarizeParcels(plots.data).mapped : null;
  const siteLabel = scope.siteId ? (chosenSites[0]?.name ?? '') : 'Tous les sites';
  const campaignName = campaigns.find((c) => c.id === scope.campaignId)?.name ?? '';
  const cards: Array<{ label: string; value: number | null; hint: string; icon: ComponentType<{ className?: string }>; tone?: string; to: string }> = [
    { label: 'Planteurs', value: summary?.total ?? null, hint: 'inscrits', icon: Users, to: `/planteurs${plantersQuery(scope)}` },
    {
      label: 'Enquêtes annuelles finalisées',
      value: summary?.finalized ?? null,
      hint: summary?.rate == null ? 'planteurs' : `${formatPercent(summary.rate)} des planteurs`,
      icon: CircleCheck,
      tone: 'ok',
      to: `/planteurs${plantersQuery(scope, { enquete: 'finalisee' })}`,
    },
    {
      label: 'Enquêtes annuelles restantes',
      value: summary?.remaining ?? null,
      hint: summary ? `planteurs, dont ${formatNumber(summary.inProgress)} en cours` : 'planteurs',
      icon: Hourglass,
      tone: 'wait',
      to: `/planteurs${plantersQuery(scope, { enquete: 'restants' })}`,
    },
    { label: 'Parcelles cartographiées', value: mapped, hint: plots.error ? 'chiffre indisponible pour le moment' : 'au dernier relevé GPS', icon: MapPinned, to: `/cartographie${scopeQuery(scope)}` },
  ];

  return (
    <div className="canvas">
      <div className="page">
        <div className="page-head">
          <div>
            <h1>Accueil</h1>
            <p className="sub">{campaignName ? `${siteLabel}, ${campaignName}.` : `${siteLabel}.`} Consultation seulement.</p>
          </div>
        </div>
        {planters.error ? (
          <div className="notice error" role="alert">
            {planters.error.message}
          </div>
        ) : (
          <>
            <nav className="kpis" aria-label="Chiffres clés">
              {cards.map((c) => (
                <Link key={c.label} className="kpi" to={c.to}>
                  <span className={`kpi-icon ${c.tone ?? ''}`}>
                    <c.icon className="icon" aria-hidden="true" />
                  </span>
                  <span className="kpi-label">{c.label}</span>
                  <span className="kpi-value">{c.value == null ? '—' : formatNumber(c.value)}</span>
                  <span className="kpi-hint">{c.hint}</span>
                </Link>
              ))}
            </nav>
            {planters.data && chosenSites.length > 0 && (
              <section className="panel reader-sites" aria-labelledby="sites">
                <h2 id="sites" className="section-title">
                  Planteurs enquêtés par site
                </h2>
                <SiteBars bars={progressBySite(chosenSites, planters.data)} scope={scope} />
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
