import { useId, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, ListFilter, Search } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useScope } from '../../app/Shell';
import { loadCooperatives } from '../../data/cooperativeRows';
import { cached, useAsync, usePortal } from '../../data/portal';
import { listCooperatives, type CooperativeSort } from '../../domain/cooperatives';
import { formatNumber } from '../../lib/format';

const PAGE_SIZE = 10;
const COLUMNS: Array<{ key: CooperativeSort; label: string; number?: boolean }> = [
  { key: 'name', label: 'Coopérative' },
  { key: 'locality', label: 'Localité' },
  { key: 'siteName', label: 'Site / Station' },
  { key: 'planters', label: 'Planteurs', number: true },
  { key: 'agents', label: 'Agents du site', number: true },
  { key: 'trainings', label: 'Formations', number: true },
];

const plural = (n: number, one: string, many: string) => `${formatNumber(n)} ${n > 1 ? many : one}`;

/** Every active cooperative of the chosen sites, with its planters, agents and trainings. */
export function CooperativesPage() {
  const { source } = usePortal();
  const { scope, sites } = useScope();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<{ key: CooperativeSort; asc: boolean }>({ key: 'name', asc: true });
  const siteId = useId();
  const searchId = useId();
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);

  const data = useAsync(() => cached(`cooperatives:${scope.siteId ?? ''}`, () => loadCooperatives(source, scope.siteId)), [source, scope.siteId]);
  const shown = useMemo(() => listCooperatives(data.data?.rows ?? [], search, sort), [data.data, search, sort]);
  const pages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const rows = shown.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);

  const change = (key: 'site' | 'page', value: string) => {
    const next = new URLSearchParams(params);
    next.delete('page');
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next);
  };
  const setPage = (n: number) => change('page', n > 1 ? String(n) : '');
  const sortBy = (key: CooperativeSort) => {
    setSort((s) => ({ key, asc: s.key === key ? !s.asc : true }));
    if (page > 1) setPage(1);
  };

  const notes = data.data
    ? [
        data.data.plantersWithout > 0 && `${plural(data.data.plantersWithout, 'planteur', 'planteurs')} sans coopérative.`,
        data.data.siteWideTrainings > 0 &&
          `${plural(data.data.siteWideTrainings, 'formation ouverte', 'formations ouvertes')} à tout le site, hors de ce tableau.`,
      ].filter(Boolean)
    : [];

  return (
    <div className="canvas">
      <div className="page">
        <div className="page-head">
          <div>
            <h1>Coopératives</h1>
            <p className="sub">Planteurs, agents et formations de chaque coopérative. Les agents sont ceux du site ; les ADG, présents sur tous les sites, ne sont pas comptés.</p>
          </div>
        </div>

        {data.error ? (
          <div className="notice error" role="alert">
            {data.error.message}
          </div>
        ) : (
          <section className="panel" aria-label="Liste des coopératives">
            <div className="panel-tools">
              <div className="field site-filter">
                <label htmlFor={siteId}>
                  <ListFilter className="icon" aria-hidden="true" />
                  Filtrer par site
                </label>
                <select id={siteId} value={scope.siteId ?? ''} onChange={(e) => change('site', e.target.value)}>
                  {sites.length > 1 && <option value="">Tous les sites</option>}
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field search filled">
                <label htmlFor={searchId} className="sr-only">
                  Rechercher une coopérative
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
                  placeholder="Rechercher une coopérative"
                />
              </div>
            </div>

            <div className="table-wrap panel-table">
              <table className="stack">
                <caption className="sr-only">Coopératives, avec leurs planteurs, agents et formations</caption>
                <thead>
                  <tr>
                    {COLUMNS.map((c) => {
                      const active = sort.key === c.key;
                      const Icon = !active ? ArrowUpDown : sort.asc ? ArrowUp : ArrowDown;
                      return (
                        <th key={c.key} scope="col" className={c.number ? 'right' : undefined} aria-sort={active ? (sort.asc ? 'ascending' : 'descending') : undefined}>
                          <button type="button" className="sort" onClick={() => sortBy(c.key)}>
                            {c.label}
                            <Icon className="icon" aria-hidden="true" />
                          </button>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <th scope="row">{r.name}</th>
                      <td className="wrap" data-label="Localité">{r.locality || <span className="muted">Non renseignée</span>}</td>
                      <td className="wrap" data-label="Site / Station">{r.siteName}</td>
                      <td className="num right" data-label="Planteurs">{formatNumber(r.planters)}</td>
                      <td className="num right" data-label="Agents du site">{formatNumber(r.agents)}</td>
                      <td className="num right" data-label="Formations">{formatNumber(r.trainings)}</td>
                    </tr>
                  ))}
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={COLUMNS.length} className="empty">
                        {!data.data ? 'Chargement des coopératives…' : data.data.rows.length === 0 ? 'Aucune coopérative sur ce site. Ajoutez-la dans la page Sites.' : 'Aucune coopérative pour cette recherche.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="panel-foot">
              <span className="muted">
                {data.data ? `${plural(shown.length, 'coopérative', 'coopératives')}. ` : ''}
                {notes.join(' ')}
              </span>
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
        )}
      </div>
    </div>
  );
}
