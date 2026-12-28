import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowRight, RotateCw } from 'lucide-react';
import { useAsync, usePortal } from '../../data/portal';
import {
  boardSearch,
  FILTER_KEYS,
  isOpenConfirmed,
  readBoardQuery,
  RULE_TITLES,
  share,
  STATUS_LABELS,
  viewCount,
  VIEWS,
  zoneText,
  type BoardRow,
  type BoardView,
  type CaseStatus,
  type ProtectionBoard,
} from '../../domain/protection';
import { formatDate, formatDateTime, formatDayKey, formatNumber, formatPercent } from '../../lib/format';
import { StatusChip } from './ProtectionBits';

const MAIN: BoardView[] = ['A_CONFIRMER', 'OUVERTS', 'RESOLUS'];
const TABS: BoardView[] = [...MAIN, 'TOUS_CONFIRMES'];
const APART: BoardView[] = ['URGENCES', 'SANS_PLAN', 'RETARD', 'PROTECTION', 'SOCIAL', 'A_REVOIR', 'REPRISE', 'NON_CONFIRMES'];

/**
 * « Protection de l'enfant »: how many cases are to confirm, open and resolved on a given day, where
 * the facts happened, then the list behind each number. One server query feeds the figures, the zones
 * and the list with the same filters, so a figure and its list always agree. The whole state is in the
 * address: coming back from a case shows the same list. Nothing here is a verdict.
 */
export function ProtectionPage() {
  const { source } = usePortal();
  const [params, setParams] = useSearchParams();
  const search = params.toString();
  const query = readBoardQuery(params);
  const board = useAsync(() => source.protectionBoard(readBoardQuery(new URLSearchParams(search))), [source, search]);
  const list = useRef<HTMLHeadingElement>(null);
  const b = board.data;
  const change = (c: Record<string, string | null>) => setParams(boardSearch(params, c), { replace: true });
  const show = (view: BoardView, more: Record<string, string | null> = {}) => {
    change({ vue: view, ...more });
    list.current?.scrollIntoView({ block: 'start' });
    list.current?.focus({ preventScroll: true });
  };
  const filtered = FILTER_KEYS.some((k) => params.get(k));
  const refId = useId();

  return (
    <div className="canvas">
      <div className="page">
        <div className="page-head">
          <div>
            <h1>Protection de l'enfant</h1>
            <p className="sub">Travail des enfants : cas à confirmer, cas ouverts et cas résolus. Chaque décision est prise par une personne.</p>
          </div>
          <div className="head-tools">
            <div className="field inline">
              <label htmlFor={refId}>Situation au</label>
              <input id={refId} type="date" value={query.ref ?? b?.today ?? ''} max={b?.today} onChange={(e) => change({ date: e.target.value && e.target.value !== b?.today ? e.target.value : null })} />
            </div>
            <button type="button" className="button ghost" onClick={board.reload} disabled={board.loading}>
              <RotateCw className="icon" aria-hidden="true" />
              Actualiser
            </button>
          </div>
        </div>

        {board.error ? (
          <div className="notice error" role="alert">
            {board.error.message}
          </div>
        ) : !b ? (
          <p className="empty" role="status">
            Chargement…
          </p>
        ) : (
          <div aria-busy={board.loading}>
            {!b.available && (
              <div className="notice warning" role="note">
                <AlertTriangle className="icon" aria-hidden="true" />
                Données indisponibles : aucune enquête sur les enfants n’a encore été reçue. Les nombres sont donc inconnus, ce ne sont pas des zéros.
              </div>
            )}
            {b.referenceDate !== b.today && (
              <div className="notice" role="note">
                Statuts et zones tels qu’ils étaient le {formatDayKey(b.referenceDate)} au soir. Le responsable et l’avancement du plan sont ceux d’aujourd’hui.
              </div>
            )}

            <div className="stocks">
              {MAIN.map((v) => (
                <Stock key={v} b={b} view={v} current={query.view === v} filtered={filtered} onShow={() => show(v)} />
              ))}
            </div>
            {b.available && (
              <p className="stock-base">
                {filtered && !onlySite(params)
                  ? 'Les pourcentages s’affichent sans filtre, ou avec le filtre « Site de l’enquête » seul.'
                  : `Pourcentages calculés sur ${plural(b.children.evaluated, 'enfant évalué', 'enfants évalués')}.`}
                {b.children.notEvaluable > 0 && ` ${plural(b.children.notEvaluable, 'autre enfant n’a pas pu être évalué', 'autres enfants n’ont pas pu être évalués')}.`}
                {b.stock.confirmedChildren !== b.stock.open + b.stock.resolved && ` Les cas confirmés concernent ${plural(b.stock.confirmedChildren, 'enfant', 'enfants')}.`}
                {b.lastReceivedAt && ` Dernière enquête reçue le ${formatDateTime(b.lastReceivedAt)}.`}
              </p>
            )}

            <div className="apart">
              <h2 className="section-title">À surveiller</h2>
              <ul className="flags">
                {APART.map((v) => (
                  <li key={v}>
                    <button type="button" className={`flag${v === 'URGENCES' && b.stock.urgent ? ' danger' : ''}`} aria-pressed={query.view === v} disabled={!viewCount(b.stock, v)} onClick={() => show(v)} title={VIEWS[v].help}>
                      <b className="num">{b.available ? formatNumber(viewCount(b.stock, v)) : '—'}</b> {VIEWS[v].label}
                    </button>
                  </li>
                ))}
                {b.pending.identities > 0 && (
                  <li>
                    <Link className="flag" to="/identites-a-verifier">
                      <b className="num">{formatNumber(b.pending.identities)}</b> Identités à vérifier
                    </Link>
                  </li>
                )}
              </ul>
              {(b.pending.links > 0 || b.pending.divergences > 0) && (
                <p className="help">
                  {[
                    b.pending.links > 0 && `${plural(b.pending.links, 'rapprochement possible', 'rapprochements possibles')} entre deux dossiers, à décider dans les dossiers concernés`,
                    b.pending.divergences > 0 && `${plural(b.pending.divergences, 'écart', 'écarts')} entre le téléphone et le serveur`,
                  ]
                    .filter(Boolean)
                    .join(' ; ')}
                  .
                </p>
              )}
            </div>

            <Period b={b} onChange={change} />
            <Zones b={b} current={query.filters.zone} view={query.view} onPick={(zone) => show(query.view, { zone })} />

            <section className="panel" aria-labelledby="liste">
              <div className="panel-title">
                <h2 id="liste" ref={list} tabIndex={-1}>
                  {VIEWS[query.view].label} <span className="count">{formatNumber(b.total)}</span>
                </h2>
                <p className="help">{VIEWS[query.view].help}</p>
              </div>
              <div className="tabs panel-tabs" role="group" aria-label="Quelle liste">
                {TABS.map((v) => (
                  <button key={v} type="button" aria-pressed={query.view === v} onClick={() => change({ vue: v })}>
                    {VIEWS[v].label} <span className="count">{formatNumber(viewCount(b.stock, v))}</span>
                  </button>
                ))}
              </div>
              <Filters b={b} params={params} filtered={filtered} onChange={change} />
              <List b={b} view={query.view} from={search} filtered={filtered} />
              {b.total > b.pageSize && (
                <div className="panel-foot">
                  <span className="muted">
                    Page {b.page} sur {Math.ceil(b.total / b.pageSize)}
                  </span>
                  <div className="pager">
                    <button type="button" className="button ghost small" disabled={b.page <= 1} onClick={() => change({ page: String(b.page - 1) })}>
                      Précédent
                    </button>
                    <button type="button" className="button ghost small" disabled={b.page * b.pageSize >= b.total} onClick={() => change({ page: String(b.page + 1) })}>
                      Suivant
                    </button>
                  </div>
                </div>
              )}
            </section>

            <p className="after-list">
              <Link to="/protection/partage">Tableau à partager, avec les petits nombres masqués</Link>
              <Link to="/protection/services">Annuaire des services vérifiés</Link>
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

export const plural = (n: number, one: string, many: string) => `${formatNumber(n)} ${n > 1 ? many : one}`;
const onlySite = (p: URLSearchParams) => FILTER_KEYS.every((k) => k === 'site-enquete' || !p.get(k));

function Stock({ b, view, current, filtered, onShow }: { b: ProtectionBoard; view: BoardView; current: boolean; filtered: boolean; onShow: () => void }) {
  const [params] = useSearchParams();
  const n = viewCount(b.stock, view);
  // Every child with a sign of work or a confirmed case is among the evaluated children.
  const ratio = !filtered || onlySite(params) ? share(n, b.children.evaluated) : null;
  const more: Partial<Record<BoardView, ReactNode>> = {
    A_CONFIRMER: b.stock.unassigned > 0 ? `${formatNumber(b.stock.unassigned)} sans responsable` : n > 0 ? 'Tous ont un responsable' : null,
    OUVERTS: b.stock.noPlan > 0 ? `${formatNumber(b.stock.noPlan)} sans plan` : n > 0 ? 'Tous ont un plan' : null,
    RESOLUS: b.stock.review > 0 ? 'Un nouveau signal est à revoir' : null,
  };
  return (
    <button type="button" className={`stock ${view.toLowerCase()}`} aria-pressed={current} onClick={onShow}>
      <span className="stock-label">{VIEWS[view].label}</span>
      <span className="stock-value num">
        {b.available ? formatNumber(n) : '—'}
        {b.available && ratio != null && <span className="ratio">{formatPercent(ratio)}</span>}
      </span>
      <span className="stock-help">{VIEWS[view].help}</span>
      <span className="stock-more">
        {more[view]}
        <span className="go">
          Voir la liste <ArrowRight className="icon" aria-hidden="true" />
        </span>
      </span>
    </button>
  );
}

/** Flows of a period, never added to the figures above. */
function Period({ b, onChange }: { b: ProtectionBoard; onChange: (c: Record<string, string | null>) => void }) {
  const ids = { from: useId(), to: useId() };
  const flow = (n: number) => (b.available ? formatNumber(n) : '—');
  return (
    <section className="panel period" aria-labelledby="periode">
      <div className="panel-title">
        <h2 id="periode">Pendant la période</h2>
        <div className="head-tools">
          <div className="field inline">
            <label htmlFor={ids.from}>Du</label>
            <input id={ids.from} type="date" value={b.periodFrom} max={b.periodTo} onChange={(e) => onChange({ du: e.target.value || null })} />
          </div>
          <div className="field inline">
            <label htmlFor={ids.to}>au</label>
            <input id={ids.to} type="date" value={b.periodTo} min={b.periodFrom} max={b.referenceDate} onChange={(e) => onChange({ au: e.target.value || null })} />
          </div>
        </div>
      </div>
      <dl className="flows">
        <div>
          <dt>Nouvellement confirmés</dt>
          <dd className="num">{flow(b.flows.confirmed)}</dd>
        </div>
        <div>
          <dt>Résolus pendant la période</dt>
          <dd className="num">{flow(b.flows.resolved)}</dd>
        </div>
        <div>
          <dt>Rouverts</dt>
          <dd className="num">{flow(b.flows.reopened)}</dd>
        </div>
      </dl>
      <p className="help flows-note">Ces mouvements ne s’ajoutent pas aux compteurs du haut. Un cas résolu puis rouvert reste compté ici.</p>
    </section>
  );
}

function Zones({ b, current, view, onPick }: { b: ProtectionBoard; current: string | null; view: BoardView; onPick: (zone: string | null) => void }) {
  const place = (z: ProtectionBoard['zones'][number]) => [z.region, z.department, z.district].filter(Boolean).join(' › ') || z.siteName;
  const quiet = b.coverage.filter((c) => c.cases === 0);
  return (
    <section className="panel zones" aria-labelledby="zones">
      <div className="panel-title">
        <h2 id="zones">Zones où les faits ont eu lieu</h2>
        {current && (
          <button type="button" className="link-button" onClick={() => onPick(null)}>
            Toutes les zones
          </button>
        )}
      </div>
      {b.zones.length === 0 ? (
        <p className="detail-note">{b.available ? 'Aucun cas enregistré avec ces filtres.' : 'Aucune enquête disponible.'}</p>
      ) : (
        <div className="table-wrap panel-table">
          <table className="stack">
            <caption className="sr-only">Cas par zone des faits. Choisir une zone filtre la liste « {VIEWS[view].label} ».</caption>
            <thead>
              <tr>
                <th scope="col">Zone</th>
                <th scope="col" className="right">À confirmer</th>
                <th scope="col" className="right">Confirmés ouverts</th>
                <th scope="col" className="right">Résolus vérifiés</th>
                <th scope="col" className="right">Sans plan</th>
                <th scope="col" className="right">Visites en retard</th>
              </tr>
            </thead>
            <tbody>
              {b.zones.map((z) => (
                <tr key={z.zoneKey ?? '-'} aria-current={(z.zoneKey ?? 'AUCUNE') === current ? 'true' : undefined}>
                  <th scope="row">
                    <button type="button" className="link-button strong" onClick={() => onPick(z.zoneKey ?? 'AUCUNE')}>
                      {z.name ?? 'Zone à préciser'}
                    </button>
                    <div className="sub">{z.zoneKey ? place(z) : 'Le lieu des faits n’a pas encore été choisi dans le dossier.'}</div>
                  </th>
                  <Cell label="À confirmer" n={z.toConfirm} />
                  <Cell label="Confirmés ouverts" n={z.open} />
                  <Cell label="Résolus vérifiés" n={z.resolved} />
                  <Cell label="Sans plan" n={z.noPlan} />
                  <Cell label="Visites en retard" n={z.late} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="detail-note zone-notes">
        <p className="help">
          La zone est celle des faits, choisie par une personne dans le dossier. Elle n’est jamais déduite du domicile ni du GPS de l’agent. Un nombre plus élevé ne veut pas dire que la zone est plus touchée : il dépend aussi du nombre d’enquêtes.
        </p>
        {quiet.length > 0 && (
          <ul className="plain-list">
            {quiet.map((c) => (
              <li key={c.siteId}>
                <b>{c.siteName}</b> :{' '}
                {c.evaluated > 0 ? `aucun cas enregistré, ${plural(c.evaluated, 'enfant évalué', 'enfants évalués')}` : c.notEvaluated > 0 ? 'enquêtes reçues mais pas encore évaluées' : 'aucune enquête disponible'}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
const Cell = ({ label, n }: { label: string; n: number }) => (
  <td className={`num right${n ? '' : ' muted'}`} data-label={label}>
    {formatNumber(n)}
  </td>
);

function Filters({ b, params, filtered, onChange }: { b: ProtectionBoard; params: URLSearchParams; filtered: boolean; onChange: (c: Record<string, string | null>) => void }) {
  const { source } = usePortal();
  const staff = useAsync(() => source.protectionStaff(), [source]);
  const zones = useAsync(() => source.protectionZones(), [source]);
  const [text, setText] = useState(params.get('ref') ?? '');
  const searchId = useId();
  const search = (e: FormEvent) => {
    e.preventDefault();
    onChange({ ref: text.trim() || null });
  };
  const pick = (key: string, label: string, options: [string, string][]) => <Pick key={key} label={label} value={params.get(key) ?? ''} options={options} onChange={(v) => onChange({ [key]: v || null })} />;
  const named = (l: { id: string; name: string }[]) => l.map((o): [string, string] => [o.id, o.name]);
  return (
    <div className="case-filters">
      <form onSubmit={search} role="search" className="field">
        <label htmlFor={searchId}>Référence du dossier</label>
        <div className="search-row">
          <input id={searchId} type="search" value={text} placeholder="E-" onChange={(e) => setText(e.target.value)} />
          <button type="submit" className="button ghost">
            Chercher
          </button>
        </div>
      </form>
      <details open={filtered || undefined}>
        <summary>Filtres</summary>
        <div className="filters">
          {pick('zone', 'Zone', [['AUCUNE', 'Zone à préciser'], ...(zones.data ?? []).map((z): [string, string] => [z.key, zoneText(z)])])}
          {pick('site-enquete', 'Site de l’enquête', named(b.options.sites))}
          {b.options.cooperatives.length > 0 && pick('cooperative', 'Coopérative', named(b.options.cooperatives))}
          {b.options.campaigns.length > 0 && pick('campagne-enquete', 'Campagne de l’enquête', named(b.options.campaigns))}
          {pick('statut', 'Statut', (Object.keys(STATUS_LABELS) as CaseStatus[]).filter((s) => s !== 'CLOS').map((s): [string, string] => [s, STATUS_LABELS[s]]))}
          {pick('motif', 'Motif', Object.entries(RULE_TITLES).filter(([k]) => k !== 'PE08' && k !== 'PE10'))}
          {pick('responsable', 'Responsable', [['AUCUN', 'Personne'], ...(staff.data ?? []).map((p): [string, string] => [p.id, p.fullName])])}
          {pick('retard', 'Visite', [['1', 'En retard seulement']])}
        </div>
      </details>
      {filtered && (
        <button
          type="button"
          className="link-button"
          onClick={() => {
            setText('');
            onChange(Object.fromEntries(FILTER_KEYS.map((k) => [k, null])));
          }}
        >
          Effacer les filtres
        </button>
      )}
    </div>
  );
}

function Pick({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Tous</option>
        {options.map(([k, l]) => (
          <option key={k} value={k}>
            {l}
          </option>
        ))}
      </select>
    </div>
  );
}

function List({ b, view, from, filtered }: { b: ProtectionBoard; view: BoardView; from: string; filtered: boolean }) {
  if (!b.items.length) {
    return <p className="empty">{!b.available ? 'Aucune enquête disponible.' : filtered ? 'Aucun cas avec ces filtres.' : `Aucun cas dans « ${VIEWS[view].label} ».`}</p>;
  }
  return (
    <div className="table-wrap panel-table">
      <table className="stack cases">
        <caption className="sr-only">{VIEWS[view].label}</caption>
        <thead>
          <tr>
            <th scope="col">Dossier</th>
            <th scope="col">Zone</th>
            <th scope="col">Motif</th>
            <th scope="col">Statut</th>
            <th scope="col">Responsable</th>
            <th scope="col">Actions vérifiées</th>
            <th scope="col">Prochaine échéance</th>
            <th scope="col">
              <span className="sr-only">Ouvrir</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {b.items.map((r) => (
            <Row key={r.id} r={r} from={from} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Row({ r, from }: { r: BoardRow; from: string }) {
  const planning = isOpenConfirmed(r.status) || r.status === 'RESOLU';
  const link = !planning ? 'Examiner' : r.measuresTotal === 0 && r.status !== 'RESOLU' ? 'Proposer des remédiations' : 'Voir le plan';
  return (
    <tr>
      <td>
        <b className="num">{r.childRef}</b>
        {r.urgent && (
          <div>
            <span className="chip danger">
              <AlertTriangle className="icon" aria-hidden="true" /> Danger signalé
            </span>
          </div>
        )}
        <div className="sub num">{r.confirmedAt ? `confirmé le ${formatDate(r.confirmedAt)}` : `reçu le ${formatDate(r.createdAt)}`}</div>
      </td>
      {r.canOpen ? (
        <>
          <td className="wrap" data-label="Zone">
            {r.zoneName ? zoneText({ name: r.zoneName, siteName: r.zoneSite }) : <span className="muted">À préciser</span>}
            {!r.zoneName && r.siteName && <div className="sub">enquête : {r.siteName}</div>}
          </td>
          <td className="wrap" data-label="Motif">
            {r.rules.length ? r.rules.map((x) => RULE_TITLES[x] ?? x).join(' ; ') : '—'}
          </td>
        </>
      ) : (
        <td colSpan={2} className="wrap" data-label="Accès">
          <span className="chip">Accès restreint</span>
          <div className="sub">Suivi par le circuit de protection spécialisée.</div>
        </td>
      )}
      <td data-label="Statut">
        <StatusChip status={r.status} />
        {r.review && <div className="sub">nouveau signal à revoir</div>}
        {r.followupState !== 'NORMAL' && <div className="sub">{r.followupState === 'TRANSFERE' ? 'dossier transféré' : 'suivi impossible'}</div>}
      </td>
      <td data-label="Responsable">{r.assigneeName ?? <span className="muted">Personne</span>}</td>
      <td className="num" data-label="Actions vérifiées">
        {r.canOpen && r.measuresTotal > 0 ? `${r.measuresVerified} sur ${r.measuresTotal}` : <span className="muted">—</span>}
      </td>
      <td className="num" data-label="Prochaine échéance">
        {r.nextDue ? formatDayKey(r.nextDue) : <span className="muted">—</span>}
        {r.late && <div className="sub late">visite en retard</div>}
      </td>
      <td className="actions">
        {r.canOpen && (
          <Link className="button ghost small" to={`/protection/${r.id}${planning ? '#plan' : ''}`} state={{ from }}>
            {link}
            <span className="sr-only"> : dossier {r.childRef}</span>
          </Link>
        )}
      </td>
    </tr>
  );
}

/** Address of the list a case was opened from. */
export function useBackToList(): string {
  const { state } = useLocation() as { state: { from?: string } | null };
  // Kept while the case is open: saving never changes it.
  const [from] = useState(state?.from ?? '');
  return from ? `/protection?${from}` : '/protection';
}
