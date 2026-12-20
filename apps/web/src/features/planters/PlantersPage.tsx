import { useEffect, useId, useMemo, useState, type ComponentType } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, CircleCheck, Download, Hourglass, Search, Target, Users } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { useScope } from '../../app/Shell';
import { scopeQuery } from '../../app/urlState';
import { clearCache, useAsync, usePortal } from '../../data/portal';
import { ANNUAL_TEMPLATE_KEY } from '../../domain/indicators';
import {
  buildPlanterRows,
  inTab,
  matchesSearch,
  PLANTER_TABS,
  summarizePlanters,
  targetChanges,
  type AnnualState,
  type PlanterRow,
  type PlanterTab,
} from '../../domain/planters';
import { plantersCsv } from '../../lib/csv';
import { formatDateTime, formatNumber } from '../../lib/format';

const PAGE_SIZE = 20;
const TAB_LABELS: Record<PlanterTab, string> = { tous: 'Tous', cibles: 'Ciblés', restants: 'Restants', 'hors-cible': 'Hors cible' };
const ANNUAL: Record<AnnualState, { label: string; tone: string }> = {
  finalisee: { label: 'Finalisée', tone: 'ok' },
  en_cours: { label: 'En cours', tone: 'wait' },
  aucune: { label: 'Pas commencée', tone: '' },
};
const ANNUAL_FILTERS = ['finalisee', 'en_cours', 'aucune'] as const;
type SortKey = 'name' | 'code' | 'annual' | 'last';
const ANNUAL_ORDER: Record<AnnualState, number> = { aucune: 0, en_cours: 1, finalisee: 2 };

const plural = (n: number, one: string, many: string) => `${formatNumber(n)} ${n > 1 ? many : one}`;

/**
 * Every planter of the chosen sites and where it stands for the annual survey of the campaign.
 * Layout of a classic users screen (figures in cards, tabs, search, filter, a selectable table),
 * in SCPB colours. The search stays in the page state, never in the URL.
 */
export function PlantersPage() {
  const { source } = usePortal();
  const { scope, sites, campaigns } = useScope();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({ key: 'code', asc: true });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const searchId = useId();
  const filterId = useId();

  const tab = (PLANTER_TABS as string[]).includes(params.get('onglet') ?? '') ? (params.get('onglet') as PlanterTab) : 'tous';
  const annualFilter = (ANNUAL_FILTERS as readonly string[]).includes(params.get('enquete') ?? '') ? (params.get('enquete') as AnnualState) : null;
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);

  const chosenSites = useMemo(() => (scope.siteId ? sites.filter((s) => s.id === scope.siteId) : sites), [sites, scope.siteId]);
  const data = useAsync(async () => {
    if (chosenSites.length === 0) return [];
    // Without a campaign every planter is still listed, none of them targeted (the server
    // finds no target for an empty campaign id), with its annual surveys of every campaign.
    const campaignId = scope.campaignId ?? '';
    const [lists, responses] = await Promise.all([
      Promise.all(chosenSites.map(async (s) => ({ siteId: s.id, siteName: s.name, candidates: await source.targetCandidates(campaignId, s.id) }))),
      source.exportResponses(scope, { status: 'toutes', questionnaire: ANNUAL_TEMPLATE_KEY, olderThanDays: null }),
    ]);
    return buildPlanterRows(lists, responses);
  }, [source, scope.campaignId, chosenSites]);

  useEffect(() => setSelected(new Set()), [scope.siteId, scope.campaignId]);
  useEffect(() => setMessage(null), [scope.siteId, scope.campaignId]);

  const all = useMemo(() => data.data ?? [], [data.data]);
  const summary = summarizePlanters(all);
  const shown = useMemo(() => {
    const list = all.filter((r) => inTab(r, tab) && (!annualFilter || r.annual === annualFilter) && matchesSearch(r, search));
    const dir = sort.asc ? 1 : -1;
    const by = (r: PlanterRow): string | number =>
      sort.key === 'name' ? (r.name ?? '').toLocaleLowerCase('fr') : sort.key === 'code' ? r.code : sort.key === 'annual' ? ANNUAL_ORDER[r.annual] : (r.lastReceivedAt ?? '');
    return list.sort((a, b) => {
      const x = by(a);
      const y = by(b);
      return (x < y ? -1 : x > y ? 1 : a.code.localeCompare(b.code)) * dir;
    });
  }, [all, tab, annualFilter, search, sort]);

  const pages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const rows = shown.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const allOnPage = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const someOnPage = rows.some((r) => selected.has(r.id));

  const setParam = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!('page' in patch)) next.delete('page');
    setParams(next);
  };
  const tabQuery = (t: PlanterTab, enquete: AnnualState | null = null) => {
    const next = new URLSearchParams(scopeQuery(scope).slice(1));
    if (t !== 'tous') next.set('onglet', t);
    if (enquete) next.set('enquete', enquete);
    const s = next.toString();
    return `/planteurs${s ? `?${s}` : ''}`;
  };
  const toggle = (id: string, on: boolean) => {
    setMessage(null);
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  };
  const sortBy = (key: SortKey) => setSort((s) => ({ key, asc: s.key === key ? !s.asc : true }));

  const applyTarget = async (add: boolean) => {
    if (!scope.campaignId) return;
    const changes = targetChanges(all, selected, add);
    setBusy(true);
    setMessage(null);
    try {
      for (const [siteId, ids] of changes) await source.setTargets(scope.campaignId, siteId, ids);
      clearCache();
      const n = [...selected].filter((id) => all.find((r) => r.id === id)?.targeted !== add).length;
      setMessage({ kind: 'ok', text: `${plural(n, 'planteur', 'planteurs')} ${add ? 'ajouté' : 'retiré'}${n > 1 ? 's' : ''} ${add ? 'à' : 'de'} la cible.` });
      setSelected(new Set());
      data.reload();
    } catch (error) {
      setMessage({ kind: 'error', text: (error as Error).message });
    } finally {
      setBusy(false);
    }
  };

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
  const selectedRows = all.filter((r) => selected.has(r.id));
  const canAdd = scope.campaignId != null && selectedRows.some((r) => !r.targeted);
  const canRemove = scope.campaignId != null && selectedRows.some((r) => r.targeted);

  const kpis: Array<{ label: string; value: number; hint: string; icon: ComponentType<{ className?: string }>; to: string; tone?: string; faces: PlanterRow[]; active: boolean }> = [
    { label: 'Planteurs', value: summary.total, hint: many ? 'sur vos sites' : 'inscrits sur le site', icon: Users, to: tabQuery('tous'), faces: all, active: tab === 'tous' && !annualFilter },
    {
      label: 'Ciblés',
      value: summary.targeted,
      hint: `sur ${plural(summary.total, 'planteur', 'planteurs')}`,
      icon: Target,
      to: tabQuery('cibles'),
      faces: all.filter((r) => r.targeted),
      active: tab === 'cibles' && !annualFilter,
    },
    {
      label: 'Enquête annuelle finalisée',
      value: summary.finalized,
      hint: 'planteurs, ciblés ou non',
      icon: CircleCheck,
      tone: 'ok',
      to: tabQuery('tous', 'finalisee'),
      faces: all.filter((r) => r.annual === 'finalisee'),
      active: tab === 'tous' && annualFilter === 'finalisee',
    },
    {
      label: 'Restants',
      value: summary.remaining,
      hint: 'ciblés, sans enquête finalisée',
      icon: Hourglass,
      tone: 'wait',
      to: tabQuery('restants'),
      faces: all.filter((r) => inTab(r, 'restants')),
      active: tab === 'restants' && !annualFilter,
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
                Aucune campagne pour l'instant : la liste est complète, mais personne n'est ciblé.{' '}
                <Link to={`/campagnes${scopeQuery(scope)}`}>Créer une campagne</Link> pour choisir la cible.
              </p>
            ) : null}
          </div>
          <Link className="button" to={`/cibles${scopeQuery(scope)}`}>
            <Target className="icon" aria-hidden="true" />
            Gérer la cible
          </Link>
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
                  <span className="kpi-row">
                    <span className="kpi-value">{data.data ? formatNumber(k.value) : '—'}</span>
                    <Faces rows={k.faces} />
                  </span>
                  <span className="kpi-hint">{k.hint}</span>
                </Link>
              ))}
            </nav>

            <section className="panel" aria-labelledby="liste-planteurs">
              <h2 id="liste-planteurs" className="sr-only">
                Liste des planteurs
              </h2>
              <nav className="tabs panel-tabs" aria-label="Vues">
                {PLANTER_TABS.map((t) => (
                  <Link key={t} to={tabQuery(t, annualFilter)} aria-current={tab === t ? 'page' : undefined}>
                    {TAB_LABELS[t]} <span className="count">{all.filter((r) => inTab(r, t)).length}</span>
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
                      if (page > 1) setParam({ page: null });
                    }}
                    autoComplete="off"
                    placeholder="Rechercher par code ou nom"
                  />
                </div>
                <span className="spacer" />
                <div className="field inline">
                  <label htmlFor={filterId}>Enquête annuelle</label>
                  <select id={filterId} value={annualFilter ?? ''} onChange={(e) => setParam({ enquete: e.target.value || null })}>
                    <option value="">Tous les états</option>
                    {ANNUAL_FILTERS.map((a) => (
                      <option key={a} value={a}>
                        {ANNUAL[a].label}
                      </option>
                    ))}
                  </select>
                </div>
                <button type="button" className="button ghost" onClick={onExport} disabled={shown.length === 0}>
                  <Download className="icon" aria-hidden="true" />
                  Exporter (CSV)
                </button>
              </div>

              {(selected.size > 0 || message) && (
                <div className="bulkbar" role="status" aria-live="polite">
                  {message ? (
                    <span className={message.kind === 'error' ? 'bulk-error' : 'status ok'}>{message.text}</span>
                  ) : (
                    <>
                      <b>{plural(selected.size, 'planteur sélectionné', 'planteurs sélectionnés')}</b>
                      <span className="bulk-actions">
                        <button type="button" className="button small" onClick={() => applyTarget(true)} disabled={busy || !canAdd}>
                          Ajouter à la cible
                        </button>
                        <button type="button" className="button ghost small" onClick={() => applyTarget(false)} disabled={busy || !canRemove}>
                          Retirer de la cible
                        </button>
                        <button type="button" className="link-button" onClick={() => setSelected(new Set())}>
                          Tout désélectionner
                        </button>
                      </span>
                    </>
                  )}
                  {message && (
                    <button type="button" className="link-button" onClick={() => setMessage(null)}>
                      Fermer
                    </button>
                  )}
                </div>
              )}

              <div className="table-wrap panel-table">
                <table>
                  <caption className="sr-only">Planteurs et état de leur enquête annuelle</caption>
                  <thead>
                    <tr>
                      <th scope="col" className="pick">
                        <input
                          type="checkbox"
                          checked={allOnPage}
                          ref={(el) => {
                            if (el) el.indeterminate = someOnPage && !allOnPage;
                          }}
                          onChange={(e) => rows.forEach((r) => toggle(r.id, e.target.checked))}
                          aria-label={`Sélectionner les ${rows.length} planteurs de cette page`}
                          disabled={rows.length === 0}
                        />
                      </th>
                      <SortHeader label="Planteur" k="name" sort={sort} onSort={sortBy} />
                      <SortHeader label="Code" k="code" sort={sort} onSort={sortBy} />
                      {many && <th scope="col">Site</th>}
                      <th scope="col">Cible</th>
                      <SortHeader label="Enquête annuelle" k="annual" sort={sort} onSort={sortBy} />
                      <SortHeader label="Dernière réception" k="last" sort={sort} onSort={sortBy} />
                      <th scope="col">Agent</th>
                    </tr>
                  </thead>
                  <tbody>
                    {!data.data && (
                      <tr>
                        <td colSpan={many ? 8 : 7} className="empty">
                          Chargement des planteurs…
                        </td>
                      </tr>
                    )}
                    {rows.map((r) => (
                      <tr key={r.id} className={selected.has(r.id) ? 'picked' : undefined}>
                        <td className="pick">
                          <input type="checkbox" checked={selected.has(r.id)} onChange={(e) => toggle(r.id, e.target.checked)} aria-label={`Sélectionner ${r.name ?? r.code}`} />
                        </td>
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
                          <span className={`badge${r.targeted ? ' olive' : ''}`}>{r.targeted ? 'Ciblé' : 'Hors cible'}</span>
                        </td>
                        <td>
                          <span className={`badge ${ANNUAL[r.annual].tone}`}>
                            {r.annual === 'finalisee' && <CircleCheck className="icon" aria-hidden="true" />}
                            {ANNUAL[r.annual].label}
                          </span>
                        </td>
                        <td className="num">{r.lastReceivedAt ? formatDateTime(r.lastReceivedAt) : <span className="muted">—</span>}</td>
                        <td>{r.agentName ?? <span className="muted">—</span>}</td>
                      </tr>
                    ))}
                    {data.data && rows.length === 0 && (
                      <tr>
                        <td colSpan={many ? 8 : 7} className="empty">
                          {all.length === 0 ? 'Aucun planteur inscrit sur ce périmètre.' : 'Aucun planteur pour cette recherche ou ce filtre.'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div className="panel-foot">
                <span className="muted">{plural(shown.length, 'résultat', 'résultats')}</span>
                <nav className="pager" aria-label="Pages">
                  <button type="button" className="icon-button" onClick={() => setParam({ page: current > 2 ? String(current - 1) : null })} disabled={current <= 1} aria-label="Page précédente">
                    <ChevronLeft className="icon" aria-hidden="true" />
                  </button>
                  <span>
                    <span className="page-box">{current}</span> sur {pages}
                  </span>
                  <button type="button" className="icon-button" onClick={() => setParam({ page: String(current + 1) })} disabled={current >= pages} aria-label="Page suivante">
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

/** Up to three initials of the group, then « +n ». Decorative: the number beside it says the same. */
function Faces({ rows }: { rows: PlanterRow[] }) {
  if (rows.length === 0) return null;
  const rest = rows.length - 3;
  return (
    <span className="faces" aria-hidden="true">
      {rows.slice(0, 3).map((r) => (
        <span key={r.id} className="initials">
          {initials(r.name, r.code)}
        </span>
      ))}
      {rest > 0 && <span className="initials more">+{rest}</span>}
    </span>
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
