import { useId, useMemo, useState } from 'react';
import { RotateCw, Search } from 'lucide-react';
import { useAsync, usePortal } from '../../data/portal';
import { activityAction, activityByDay, activityKinds } from '../../domain/admin';
import { formatDayKey, formatNumber, TIME_ZONE } from '../../lib/format';

const LIMIT = 300;
const time = new Intl.DateTimeFormat('fr-FR', {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
});

/**
 * What the agents did on their phones, as received by the server (activity_log, migration 018):
 * the mobile « Journal » screen, with a filter by agent and by kind of record.
 */
export function ActivityPage() {
  const { source } = usePortal();
  const [agent, setAgent] = useState('');
  const [kind, setKind] = useState('');
  const [search, setSearch] = useState('');
  const ids = { agent: useId(), kind: useId(), search: useId() };

  const users = useAsync(() => source.listUsers(), [source]);
  const lines = useAsync(() => source.activity(agent || null, LIMIT), [source, agent]);

  const all = useMemo(() => lines.data ?? [], [lines.data]);
  const kinds = activityKinds(all);
  const shown = all.filter((l) => {
    if (kind && l.entityType !== kind) return false;
    const q = search.trim().toLowerCase();
    return !q || `${l.summary} ${l.agentName} ${activityAction(l.entityType, l.operation)}`.toLowerCase().includes(q);
  });
  const days = activityByDay(shown);
  const filtered = !!(agent || kind || search.trim());

  return (
    <div className="canvas">
      <div className="page">
        <div className="page-head">
          <div>
            <h1>Journal des opérations</h1>
            <p className="sub">
              Ce que les agents ont fait sur leur téléphone, reçu par le serveur. Les {formatNumber(LIMIT)} dernières opérations, heure de Douala.
            </p>
          </div>
          <button type="button" className="button ghost" onClick={() => lines.reload()} disabled={lines.loading}>
            <RotateCw className="icon" aria-hidden="true" />
            Actualiser
          </button>
        </div>

        {lines.error ? (
          <div className="notice error" role="alert">
            {lines.error.message}
          </div>
        ) : (
          <section className="panel" aria-labelledby="liste-journal">
            <h2 id="liste-journal" className="sr-only">
              Opérations
            </h2>
            <div className="panel-tools">
              <div className="field search filled">
                <label htmlFor={ids.search} className="sr-only">
                  Rechercher dans le journal
                </label>
                <Search className="icon" aria-hidden="true" />
                <input
                  id={ids.search}
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  autoComplete="off"
                  placeholder="Rechercher un planteur, une enquête…"
                />
              </div>
              <span className="spacer" />
              <div className="field inline">
                <label htmlFor={ids.agent}>Agent</label>
                <select id={ids.agent} value={agent} onChange={(e) => setAgent(e.target.value)}>
                  <option value="">Tous les agents</option>
                  {(users.data ?? []).map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.fullName}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field inline">
                <label htmlFor={ids.kind}>Type</label>
                <select id={ids.kind} value={kind} onChange={(e) => setKind(e.target.value)}>
                  <option value="">Tous les types</option>
                  {kinds.map((k) => (
                    <option key={k.value} value={k.value}>
                      {k.label}
                    </option>
                  ))}
                </select>
              </div>
              {filtered && (
                <button
                  type="button"
                  className="link-button"
                  onClick={() => {
                    setAgent('');
                    setKind('');
                    setSearch('');
                  }}
                >
                  Effacer les filtres
                </button>
              )}
            </div>

            {!lines.data ? (
              <p className="empty" role="status">
                Chargement du journal…
              </p>
            ) : days.length === 0 ? (
              <p className="empty">{all.length === 0 ? "Aucune opération reçue pour l'instant." : 'Aucune opération pour ces filtres.'}</p>
            ) : (
              <div className="journal">
                {days.map((d) => (
                  <section key={d.day} className="journal-day" aria-label={formatDayKey(d.day)}>
                    <h3>
                      {formatDayKey(d.day)} <span className="count">{d.lines.length}</span>
                    </h3>
                    <ol>
                      {d.lines.map((l) => (
                        <li key={l.id}>
                          <time dateTime={l.occurredAt}>{time.format(new Date(l.occurredAt))}</time>
                          <span className="journal-what">
                            <b>{activityAction(l.entityType, l.operation)}</b>
                            {l.summary && <span className="journal-summary">{l.summary}</span>}
                          </span>
                          <span className="journal-who">{l.agentName || <span className="muted">Agent inconnu</span>}</span>
                        </li>
                      ))}
                    </ol>
                  </section>
                ))}
              </div>
            )}
            <div className="panel-foot">
              <span className="muted">
                {formatNumber(shown.length)} {shown.length > 1 ? 'opérations' : 'opération'}
                {shown.length !== all.length && ` sur ${formatNumber(all.length)}`}
                {agent && ` pour ${(users.data ?? []).find((u) => u.id === agent)?.fullName ?? 'cet agent'}`}
              </span>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
