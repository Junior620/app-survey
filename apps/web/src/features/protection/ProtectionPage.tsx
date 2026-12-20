import { useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { RotateCw, ShieldCheck } from 'lucide-react';
import { useAsync, usePortal } from '../../data/portal';
import {
  COMPLETENESS_LABELS,
  NO_PROTECTION_FILTERS,
  PRIORITY_LABELS,
  RESULT_LABELS,
  STATUS_LABELS,
  type ProtectionFilters,
} from '../../domain/protection';
import { formatDate, formatNumber } from '../../lib/format';
import { PriorityChip } from './ProtectionBits';

/**
 * « Protection de l'enfant »: one row per child whose evaluation needs a person to look at it,
 * most urgent first. Nothing here is a verdict: a case is confirmed, refuted or closed only by a
 * written decision on its page. Counters stay separate and are never summed into a score.
 */
export function ProtectionPage() {
  const { source } = usePortal();
  const [filters, setFilters] = useState<ProtectionFilters>(NO_PROTECTION_FILTERS);
  const all = useAsync(() => source.protectionQueue(NO_PROTECTION_FILTERS), [source]);
  const counters = useAsync(() => source.protectionCounters(filters.siteId), [source, filters.siteId]);
  const ids = { site: useId(), priority: useId(), status: useId(), completude: useId() };

  const sites = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of all.data ?? []) if (r.siteId) map.set(r.siteId, r.siteName ?? r.siteId);
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [all.data]);
  const rows = (all.data ?? []).filter(
    (r) =>
      (!filters.siteId || r.siteId === filters.siteId) &&
      (!filters.priority || r.priority === filters.priority) &&
      (!filters.status || r.status === filters.status) &&
      (!filters.completude || r.completude === filters.completude)
  );
  const set = <K extends keyof ProtectionFilters>(key: K, value: string) => setFilters((f) => ({ ...f, [key]: value || null }));
  const filtered = Object.values(filters).some(Boolean);
  const c = counters.data;

  return (
    <div className="canvas">
      <div className="page">
        <div className="page-head">
          <div>
            <h1>Protection de l'enfant</h1>
            <p className="sub">
              Les enfants dont une évaluation demande une vérification par une personne habilitée. Le résultat n'est jamais montré à l'agent qui a fait l'enquête.
            </p>
          </div>
          <button
            type="button"
            className="button ghost"
            onClick={() => {
              all.reload();
              counters.reload();
            }}
            disabled={all.loading}
          >
            <RotateCw className="icon" aria-hidden="true" />
            Actualiser
          </button>
        </div>

        {c && (
          <div className="protection-figures">
            <h2 className="figures-title">À traiter maintenant</h2>
            <dl className="figures-grid four">
              <Figure label="Priorité immédiate, non clos" value={c.immediate} tone={c.immediate > 0 ? 'danger' : undefined} />
              <Figure label="Dossiers à qualifier" value={c.toQualify} tone={c.toQualify > 0 ? 'wait' : undefined} />
              <Figure label="Identités à vérifier" value={c.identityChecks} link="/identites-a-verifier" tone={c.identityChecks > 0 ? 'wait' : undefined} />
              <Figure label="Écarts téléphone / serveur" value={c.divergences} tone={c.divergences > 0 ? 'wait' : undefined} />
            </dl>
            <h2 className="figures-title">Vue d'ensemble (à lire séparément, jamais additionné)</h2>
            <dl className="figures-grid five">
              <Figure label="Enfants avec indices à vérifier" value={c.childrenWithIndices} />
              <Figure label="Confirmés par une personne" value={c.confirmedByPerson} />
              <Figure label="Soutien scolaire" value={c.schoolSupport} hint="Hors statistiques du travail" />
              <Figure label="Évaluations incomplètes" value={c.incompleteEvaluations} />
              <Figure label="Ménages avec signal" value={c.householdSignals} hint="Contexte, jamais attribué à un enfant" />
            </dl>
          </div>
        )}

        {all.error ? (
          <div className="notice error" role="alert">
            {all.error.message}
          </div>
        ) : !all.data ? (
          <p className="empty" role="status">
            Chargement des dossiers…
          </p>
        ) : all.data.length === 0 ? (
          <section className="panel">
            <div className="empty">
              <ShieldCheck className="icon" aria-hidden="true" style={{ width: 32, height: 32 }} />
              <p>
                <b>Aucun dossier pour l'instant.</b>
              </p>
              <p className="muted">Un dossier s'ouvre quand une enquête « Travail des enfants » relève des indices à vérifier, une priorité de protection ou un besoin de soutien scolaire.</p>
            </div>
          </section>
        ) : (
          <section className="panel" aria-labelledby="file-protection">
            <h2 id="file-protection" className="sr-only">
              Dossiers
            </h2>
            <div className="panel-tools filters">
              <div className="field">
                <label htmlFor={ids.site}>Site</label>
                <select id={ids.site} value={filters.siteId ?? ''} onChange={(e) => set('siteId', e.target.value)}>
                  <option value="">Tous</option>
                  {sites.map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
              <Select id={ids.priority} label="Priorité" value={filters.priority} labels={PRIORITY_LABELS} onChange={(v) => set('priority', v)} />
              <Select id={ids.status} label="Statut" value={filters.status} labels={STATUS_LABELS} onChange={(v) => set('status', v)} />
              <Select id={ids.completude} label="Évaluation" value={filters.completude} labels={COMPLETENESS_LABELS} onChange={(v) => set('completude', v)} />
              <span className="spacer" />
              {filtered && (
                <button type="button" className="link-button" onClick={() => setFilters(NO_PROTECTION_FILTERS)}>
                  Effacer les filtres
                </button>
              )}
            </div>
            <div className="table-wrap panel-table">
              <table className="stack">
                <caption className="sr-only">Dossiers de protection, le plus urgent en premier</caption>
                <thead>
                  <tr>
                    <th scope="col">Enfant</th>
                    <th scope="col">Priorité</th>
                    <th scope="col">Résultat sur le travail</th>
                    <th scope="col">Statut</th>
                    <th scope="col">Suivi par</th>
                    <th scope="col">Dernière évaluation</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <Link className="who" to={`/protection/${encodeURIComponent(r.id)}`}>
                          {r.childRef}
                        </Link>
                        <div className="sub">
                          {[r.siteName, r.ageAtVisit != null ? `${r.ageAtVisit} ans à la visite` : null].filter(Boolean).join(' · ')}
                        </div>
                      </td>
                      <td className="st">
                        <PriorityChip priority={r.priority} />
                      </td>
                      <td>
                        {r.resultat ? RESULT_LABELS[r.resultat] : '—'}
                        <div className="sub">
                          Évaluation {r.completude ? COMPLETENESS_LABELS[r.completude].toLowerCase() : '—'}
                          {r.divergence ? ' · écart serveur' : ''}
                        </div>
                      </td>
                      <td className="st">
                        <span className={`status ${r.status === 'A_QUALIFIER' ? 'wait' : r.status === 'CLOS' || r.status === 'NON_CONFIRME' ? '' : 'ok'}`}>{STATUS_LABELS[r.status]}</span>
                      </td>
                      <td data-hide-sm={r.assigneeName ? undefined : true}>
                        {r.assigneeName ?? <span className="muted">Personne</span>}
                        {r.dueOn && <div className="sub num">Échéance {formatDate(r.dueOn)}</div>}
                      </td>
                      <td className="num when">
                        {r.lastEvaluatedAt ? formatDate(r.lastEvaluatedAt) : '—'}
                        <div className="sub">
                          {r.evaluations} {r.evaluations > 1 ? 'évaluations' : 'évaluation'}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="empty">
                        Aucun dossier pour ces filtres.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="panel-foot">
              <span className="muted">
                {formatNumber(rows.length)} {rows.length > 1 ? 'dossiers' : 'dossier'}
                {rows.length !== all.data.length && ` sur ${formatNumber(all.data.length)}`}. Référence de l'enfant seulement : le prénom n'apparaît que dans le dossier.
              </span>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

function Select<T extends string>({ id, label, value, labels, onChange }: { id: string; label: string; value: T | null; labels: Record<T, string>; onChange: (v: string) => void }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
        <option value="">Tous</option>
        {(Object.keys(labels) as T[]).map((k) => (
          <option key={k} value={k}>
            {labels[k]}
          </option>
        ))}
      </select>
    </div>
  );
}

function Figure({ label, value, tone, hint, link }: { label: string; value: number; tone?: 'danger' | 'wait'; hint?: string; link?: string }) {
  const n = (
    <span className={`value num${tone ? ` ${tone}` : ''}`}>
      {formatNumber(value)}
    </span>
  );
  return (
    <div className="figure">
      <dt className="label">{link ? <Link to={link}>{label}</Link> : label}</dt>
      <dd>
        {n}
        {hint && <span className="hint">{hint}</span>}
      </dd>
    </div>
  );
}

