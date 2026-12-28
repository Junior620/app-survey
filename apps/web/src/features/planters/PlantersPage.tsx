import { useId, useMemo, useState, type ComponentType } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, CircleCheck, Download, Hourglass, MapPinOff, Search, Users, X } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { useScope } from '../../app/Shell';
import { plantersQuery, scopeQuery } from '../../app/urlState';
import { loadFieldPlanterRows, loadPlanterRows, planterRowsKey } from '../../data/planterRows';
import { cached, useAsync, usePortal } from '../../data/portal';
import { parcelsByPlanter } from '../../domain/parcels';
import { inView, matchesSearch, PLANTER_VIEWS, summarizePlanters, withParcels, type AnnualState, type PlanterRow, type PlanterView } from '../../domain/planters';
import { plantersCsv } from '../../lib/csv';
import { formatDateTime, formatNumber, formatPercent } from '../../lib/format';
import { mayAdminister, mayExport } from '../../security/sensitiveKeys';

const PAGE_SIZE = 20;
const VIEW_LABELS: Record<PlanterView, string> = {
  tous: 'Tous',
  finalisee: 'Finalisées',
  restants: 'Restantes',
  en_cours: 'En cours',
  aucune: 'Pas commencées',
};
const ANNUAL: Record<AnnualState, { label: string; tone: string }> = {
  finalisee: { label: 'Finalisée', tone: 'ok' },
  en_cours: { label: 'En cours', tone: 'wait' },
  aucune: { label: 'Pas commencée', tone: '' },
};
type SortKey = 'name' | 'code' | 'annual' | 'last' | 'parcels';
const ANNUAL_ORDER: Record<AnnualState, number> = { aucune: 0, en_cours: 1, finalisee: 2 };

const plural = (n: number, one: string, many: string) => `${formatNumber(n)} ${n > 1 ? many : one}`;

type Kpi = {
  label: string;
  /** Null: not known (yet). */
  value: number | null;
  hint: string;
  icon: ComponentType<{ className?: string }>;
  to: string;
  tone?: string;
  active: boolean;
};

/**
 * Every planter of the chosen sites and where it stands for the annual survey of the campaign.
 * Layout of a classic users screen (figures in cards, tabs, search, table), in SCPB colours.
 * The figures follow the site and the campaign of the header; the search and the tabs only
 * narrow the list. The search stays in the page state, never in the URL.
 */
export function PlantersPage() {
  const { source, session } = usePortal();
  // « Durabilité et traçabilité » and « Utilisateur » read the same list without opening the surveys.
  const admin = !!session && mayAdminister(session.profile);
  const canExport = !!session && mayExport(session.profile);
  const { scope, sites, campaigns } = useScope();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({ key: 'code', asc: true });
  const searchId = useId();

  const view = (PLANTER_VIEWS as string[]).includes(params.get('enquete') ?? '') ? (params.get('enquete') as PlanterView) : 'tous';
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);

  const chosenSites = useMemo(() => (scope.siteId ? sites.filter((s) => s.id === scope.siteId) : sites), [sites, scope.siteId]);
  const data = useAsync(
    chosenSites.length > 0 ? () => cached(planterRowsKey(scope), () => (admin ? loadPlanterRows(source, chosenSites, scope) : loadFieldPlanterRows(source, scope))) : null,
    [source, admin, scope.campaignId, chosenSites]
  );
  // Plots of every site: a planter may have a plot on another one. Without the server function
  // (migration 027) the page works the same, only this figure is missing.
  const plots = useAsync(() => cached('parcels-light', () => source.parcelMap(null, false)), [source]);

  const all = useMemo(() => withParcels(data.data ?? [], plots.data ? parcelsByPlanter(plots.data) : null), [data.data, plots.data]);
  const summary = summarizePlanters(all);
  const knowsPlots = plots.data != null;
  const noPlotOnly = knowsPlots && params.get('parcelle') === 'aucune';
  const base = useMemo(() => (noPlotOnly ? all.filter((r) => r.parcels === 0) : all), [all, noPlotOnly]);
  const shown = useMemo(() => {
    const list = base.filter((r) => inView(r, view) && matchesSearch(r, search));
    const dir = sort.asc ? 1 : -1;
    const by = (r: PlanterRow): string | number => {
      if (sort.key === 'name') return (r.name ?? '').toLocaleLowerCase('fr');
      if (sort.key === 'annual') return ANNUAL_ORDER[r.annual];
      if (sort.key === 'last') return r.lastReceivedAt ?? '';
      if (sort.key === 'parcels') return r.parcels ?? -1;
      return r.code;
    };
    return list.sort((a, b) => {
      const x = by(a);
      const y = by(b);
      return (x < y ? -1 : x > y ? 1 : a.code.localeCompare(b.code)) * dir;
    });
  }, [base, view, search, sort]);

  const pages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const rows = shown.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);

  const setPage = (n: number) => {
    const next = new URLSearchParams(params);
    if (n > 1) next.set('page', String(n));
    else next.delete('page');
    setParams(next);
  };
  const link = (enquete: PlanterView, sansParcelle = false) => `/planteurs${plantersQuery(scope, { enquete, sansParcelle })}`;
  const sortBy = (key: SortKey) => setSort((s) => ({ key, asc: s.key === key ? !s.asc : true }));

  const onExport = () => {
    const blob = new Blob([plantersCsv(shown)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `planteurs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const siteLabel = scope.siteId ? (chosenSites[0]?.name ?? '') : 'Tous vos sites';
  const campaignName = campaigns.find((c) => c.id === scope.campaignId)?.name ?? '';
  const many = !scope.siteId && chosenSites.length > 1;
  const columns = 5 + (many ? 1 : 0) + (knowsPlots ? 1 : 0);
  const ready = data.data != null;

  const kpis: Kpi[] = [
    { label: 'Planteurs', value: ready ? summary.total : null, hint: many ? 'sur vos sites' : 'inscrits sur le site', icon: Users, to: link('tous'), active: view === 'tous' && !noPlotOnly },
    {
      label: 'Enquêtes annuelles finalisées',
      value: ready ? summary.finalized : null,
      hint: summary.rate == null ? 'planteurs' : `${formatPercent(summary.rate)} des planteurs`,
      icon: CircleCheck,
      tone: 'ok',
      to: link('finalisee'),
      active: view === 'finalisee' && !noPlotOnly,
    },
    {
      label: 'Enquêtes annuelles restantes',
      value: ready ? summary.remaining : null,
      hint: `planteurs, dont ${formatNumber(summary.inProgress)} en cours`,
      icon: Hourglass,
      tone: 'wait',
      to: link('restants'),
      active: view === 'restants' && !noPlotOnly,
    },
    {
      label: 'Sans parcelle cartographiée',
      value: ready ? summary.withoutParcel : null,
      hint: plots.error ? 'chiffre indisponible pour le moment' : 'planteurs sans relevé GPS',
      icon: MapPinOff,
      tone: 'wait',
      to: link('tous', knowsPlots),
      active: noPlotOnly && view === 'tous',
    },
  ];

  return (
    <div className="canvas">
      <div className="page">
        <div className="page-head">
          <div>
            <h1>Planteurs</h1>
            <p className="sub">
              {campaignName ? `${siteLabel}, ${campaignName}.` : `${siteLabel}.`} Où en est l'enquête annuelle de chaque planteur.
            </p>
            {!scope.campaignId ? (
              <p className="sub">
                Aucune campagne pour l'instant : les enquêtes de toutes les campagnes sont comptées.{' '}
                {admin && <Link to={`/campagnes${scopeQuery(scope)}`}>Créer une campagne</Link>}
              </p>
            ) : null}
          </div>
        </div>

        {data.error ? (
          <div className="notice error" role="alert">
            {data.error.message}
          </div>
        ) : (
          <>
            <nav className="kpis" aria-label="Chiffres clés">
              {kpis.map((k) => (
                <Link key={k.label} className="kpi" to={k.to} aria-current={k.active ? 'true' : undefined}>
                  <span className={`kpi-icon ${k.tone ?? ''}`}>
                    <k.icon className="icon" aria-hidden="true" />
                  </span>
                  <span className="kpi-label">{k.label}</span>
                  <span className="kpi-value">{k.value == null ? '—' : formatNumber(k.value)}</span>
                  <span className="kpi-hint">{k.hint}</span>
                </Link>
              ))}
            </nav>

            <section className="panel" aria-labelledby="liste-planteurs">
              <h2 id="liste-planteurs" className="sr-only">
                Liste des planteurs
              </h2>
              <nav className="tabs panel-tabs" aria-label="État de l'enquête annuelle">
                {PLANTER_VIEWS.map((v) => (
                  <Link key={v} to={link(v, noPlotOnly)} aria-current={view === v ? 'page' : undefined}>
                    {VIEW_LABELS[v]} <span className="count">{formatNumber(base.filter((r) => inView(r, v)).length)}</span>
                  </Link>
                ))}
              </nav>

              <div className="panel-tools">
                <div className="field search filled">
                  <label htmlFor={searchId} className="sr-only">
                    Rechercher un planteur
                  </label>
                  <Search className="icon" aria-hidden="true" />
                  <input
                    id={searchId}
                    type="search"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      if (page > 1) setPage(1);
                    }}
                    autoComplete="off"
                    placeholder="Rechercher par code ou nom"
                  />
                </div>
                {noPlotOnly && (
                  <Link className="chip wait filter-chip" to={link(view)} aria-label="Retirer le filtre « sans parcelle cartographiée »">
                    Sans parcelle cartographiée <X className="icon" aria-hidden="true" />
                  </Link>
                )}
                <span className="spacer" />
                {canExport && (
                  <button type="button" className="button ghost" onClick={onExport} disabled={shown.length === 0}>
                    <Download className="icon" aria-hidden="true" />
                    Exporter (CSV)
                  </button>
                )}
              </div>

              <div className="table-wrap panel-table">
                <table>
                  <caption className="sr-only">Planteurs et état de leur enquête annuelle</caption>
                  <thead>
                    <tr>
                      <SortHeader label="Planteur" k="name" sort={sort} onSort={sortBy} />
                      <SortHeader label="Code" k="code" sort={sort} onSort={sortBy} />
                      {many && <th scope="col">Site</th>}
                      <SortHeader label="Enquête annuelle" k="annual" sort={sort} onSort={sortBy} />
                      <SortHeader label="Dernière réception (date et heure)" k="last" sort={sort} onSort={sortBy} />
                      <th scope="col">Agent</th>
                      {knowsPlots && <SortHeader label="Parcelles GPS" k="parcels" sort={sort} onSort={sortBy} />}
                    </tr>
                  </thead>
                  <tbody>
                    {!ready && (
                      <tr>
                        <td colSpan={columns} className="empty">
                          {data.loading ? 'Chargement des planteurs…' : 'Aucun site dans ce périmètre.'}
                        </td>
                      </tr>
                    )}
                    {rows.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <span className="person">
                            <span className="initials" aria-hidden="true">
                              {initials(r.name, r.code)}
                            </span>
                            <span className="who">{r.name ?? <span className="muted">Nom masqué</span>}</span>
                            {r.openResponseId && (
                              <Link className="open-button" to={`/reponses/${encodeURIComponent(r.openResponseId)}${scopeQuery(scope)}`} aria-label={`Ouvrir l'enquête annuelle de ${r.name ?? r.code}`}>
                                Ouvrir
                              </Link>
                            )}
                          </span>
                        </td>
                        <td className="num">{r.code}</td>
                        {many && <td>{r.siteName}</td>}
                        <td>
                          <span className={`badge ${ANNUAL[r.annual].tone}`}>
                            {r.annual === 'finalisee' && <CircleCheck className="icon" aria-hidden="true" />}
                            {ANNUAL[r.annual].label}
                          </span>
                        </td>
                        <td className="num">{r.lastReceivedAt ? formatDateTime(r.lastReceivedAt) : <span className="muted">Rien reçu</span>}</td>
                        <td>{r.agentName ?? <span className="muted">—</span>}</td>
                        {knowsPlots && <td className="num">{r.parcels ? formatNumber(r.parcels) : <span className="muted">Aucune</span>}</td>}
                      </tr>
                    ))}
                    {ready && rows.length === 0 && (
                      <tr>
                        <td colSpan={columns} className="empty">
                          {all.length === 0 ? 'Aucun planteur inscrit sur ce périmètre.' : 'Aucun planteur pour cette recherche ou ce filtre.'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div className="panel-foot">
                <span className="muted">{plural(shown.length, 'planteur', 'planteurs')}. Heures du Cameroun.</span>
                <nav className="pager" aria-label="Pages">
                  <button type="button" className="icon-button" onClick={() => setPage(current - 1)} disabled={current <= 1} aria-label="Page précédente">
                    <ChevronLeft className="icon" aria-hidden="true" />
                  </button>
                  <span>
                    <span className="page-box">{current}</span> sur {pages}
                  </span>
                  <button type="button" className="icon-button" onClick={() => setPage(current + 1)} disabled={current >= pages} aria-label="Page suivante">
                    <ChevronRight className="icon" aria-hidden="true" />
                  </button>
                </nav>
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}

function SortHeader({ label, k, sort, onSort }: { label: string; k: SortKey; sort: { key: SortKey; asc: boolean }; onSort: (k: SortKey) => void }) {
  const active = sort.key === k;
  const Icon = !active ? ArrowUpDown : sort.asc ? ArrowUp : ArrowDown;
  return (
    <th scope="col" aria-sort={active ? (sort.asc ? 'ascending' : 'descending') : undefined}>
      <button type="button" className="sort" onClick={() => onSort(k)}>
        {label}
        <Icon className="icon" aria-hidden="true" />
      </button>
    </th>
  );
}

function initials(name: string | null, code: string): string {
  if (!name) return code.slice(0, 2).toUpperCase();
  const words = name.split(/\s+/).filter(Boolean);
  return words
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
}
