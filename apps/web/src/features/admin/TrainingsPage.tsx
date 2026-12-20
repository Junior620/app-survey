import { useId, useMemo, useState, type FormEvent } from 'react';
import { GraduationCap } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useScope } from '../../app/Shell';
import { Dialog } from '../../components/Dialog';
import { clearCache, useAsync, usePortal } from '../../data/portal';
import { computeTrainingRates, TRAINING_STATUS, TRAINING_THEMES, type RateLine, type Training } from '../../domain/field';
import { formatDate, formatNumber } from '../../lib/format';

/**
 * Trainings of a site, as on the phone (« Formations »): participation rates, the list,
 * create and cancel. Sessions and attendance are taken on the phone, the day of the training.
 */
export function TrainingsPage() {
  const { scope, sites } = useScope();
  const site = sites.find((s) => s.id === scope.siteId) ?? null;

  if (!site) {
    const campagne = scope.campaignId ? `&campagne=${encodeURIComponent(scope.campaignId)}` : '';
    return (
      <div className="canvas">
        <div className="page">
          <div className="page-head">
            <div>
              <h1>Formations</h1>
              <p className="sub">Les formations se suivent site par site. Choisissez un site ici ou dans le sélecteur en haut.</p>
            </div>
          </div>
          <ul className="site-picks">
            {sites.map((s) => (
              <li key={s.id}>
                <Link className="kpi" to={`/formations?site=${encodeURIComponent(s.id)}${campagne}`}>
                  <span className="kpi-label">{s.code}</span>
                  <span className="who">{s.name}</span>
                </Link>
              </li>
            ))}
          </ul>
          {sites.length === 0 && <p className="empty">Aucun site actif. Créez-en un depuis la page Sites.</p>}
        </div>
      </div>
    );
  }
  return <SiteTrainings key={site.id} siteId={site.id} siteName={site.name} />;
}

function SiteTrainings({ siteId, siteName }: { siteId: string; siteName: string }) {
  const { source } = usePortal();
  const data = useAsync(() => source.trainings(siteId), [source, siteId]);
  const [theme, setTheme] = useState<string>(TRAINING_THEMES[0]);
  const [coop, setCoop] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{
    kind: 'ok' | 'error';
    text: string;
  } | null>(null);
  const [cancelling, setCancelling] = useState<Training | null>(null);
  const ids = { theme: useId(), coop: useId() };

  const rates = useMemo(() => (data.data ? computeTrainingRates(data.data) : null), [data.data]);
  const coopName = (id: string | null) => (id ? (data.data?.cooperatives.find((c) => c.id === id)?.name ?? 'Coopérative retirée') : 'Tout le site');

  const changed = (text: string) => {
    clearCache();
    data.reload();
    setMessage({ kind: 'ok', text });
  };

  const create = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await source.createTraining(siteId, theme, coop || null);
      changed(`Formation « ${theme} » créée. Les agents du site la verront après synchronisation et y saisiront les séances et les présences.`);
    } catch (e) {
      setMessage({ kind: 'error', text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="canvas">
      <div className="page">
        <div className="page-head">
          <div>
            <h1>Formations</h1>
            <p className="sub">{siteName}. Les séances et les présences se saisissent sur le téléphone, le jour de la formation.</p>
          </div>
        </div>

        {message && (
          <div className={`notice ${message.kind === 'ok' ? 'ok' : 'error'}`} role={message.kind === 'ok' ? 'status' : 'alert'}>
            <span>{message.text}</span>
            <button type="button" className="link-button push" onClick={() => setMessage(null)}>
              Fermer
            </button>
          </div>
        )}

        {data.error ? (
          <div className="notice error" role="alert">
            {data.error.message}
          </div>
        ) : !data.data || !rates ? (
          <p className="empty" role="status">
            Chargement des formations…
          </p>
        ) : (
          <>
            <section className="panel rates" aria-labelledby="taux-formation">
              <div className="panel-title">
                <h2 id="taux-formation">Participation des planteurs</h2>
              </div>
              <div className="rates-body">
                <p className="rate-lead">
                  <b>{formatNumber(rates.overall.percent)} %</b>
                  <span>
                    des planteurs du site ont suivi au moins une formation ({formatNumber(rates.overall.participants)} sur {formatNumber(rates.overall.total)}).
                  </span>
                </p>
                <div className="rate-cols">
                  <RateList title="Par coopérative" lines={rates.byCooperative} empty="Aucune coopérative sur ce site." />
                  <RateList title="Par thème" lines={rates.byTheme} empty="Aucune présence enregistrée pour l'instant." />
                </div>
              </div>
            </section>

            <div className="admin-cols">
              <section className="panel" aria-labelledby="liste-formations">
                <div className="panel-title">
                  <h2 id="liste-formations">Formations du site</h2>
                </div>
                <div className="table-wrap panel-table">
                  <table>
                    <caption className="sr-only">Formations de {siteName}, la plus récente en premier</caption>
                    <thead>
                      <tr>
                        <th scope="col">Thème</th>
                        <th scope="col">Coopérative</th>
                        <th scope="col">État</th>
                        <th scope="col" className="right">
                          Séances
                        </th>
                        <th scope="col" className="right">
                          Présents
                        </th>
                        <th scope="col">Créée le</th>
                        <th scope="col">
                          <span className="sr-only">Actions</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.data.formations.map((f) => {
                        const st = TRAINING_STATUS[f.status] ?? {
                          label: f.status,
                          tone: '',
                        };
                        return (
                          <tr key={f.id}>
                            <td>
                              <span className="who">{f.theme || f.title}</span>
                              {(f.lieu || f.formateur) && <span className="dd-sub">{[f.lieu, f.formateur].filter(Boolean).join(', ')}</span>}
                            </td>
                            <td>{coopName(f.siteCooperativeId)}</td>
                            <td>
                              <span className={`badge ${st.tone}`}>{st.label}</span>
                            </td>
                            <td className="num right">{formatNumber(f.sessions)}</td>
                            <td className="num right">{formatNumber(f.present)}</td>
                            <td className="num">{formatDate(f.createdAt)}</td>
                            <td className="actions">
                              {f.status !== 'cancelled' && (
                                <button
                                  type="button"
                                  className="button ghost small"
                                  onClick={() => setCancelling(f)}
                                  aria-label={`Annuler la formation ${f.theme}`}
                                >
                                  Annuler
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                      {data.data.formations.length === 0 && (
                        <tr>
                          <td colSpan={7} className="empty">
                            Aucune formation sur ce site. Créez la première avec le formulaire.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="panel form-panel" aria-labelledby="nouvelle-formation">
                <div className="panel-title">
                  <h2 id="nouvelle-formation">
                    <GraduationCap className="icon" aria-hidden="true" /> Nouvelle formation
                  </h2>
                </div>
                <form className="dialog-form" onSubmit={create} noValidate>
                  <div className="field">
                    <label htmlFor={ids.theme}>Thème</label>
                    <select id={ids.theme} value={theme} onChange={(e) => setTheme(e.target.value)}>
                      {TRAINING_THEMES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor={ids.coop}>Coopérative</label>
                    <select id={ids.coop} value={coop} onChange={(e) => setCoop(e.target.value)}>
                      <option value="">Tout le site</option>
                      {data.data.cooperatives.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="dialog-actions">
                    <button type="submit" className="button" disabled={busy}>
                      Créer la formation
                    </button>
                  </div>
                </form>
              </section>
            </div>
          </>
        )}
      </div>

      {cancelling && (
        <Dialog
          title={`Annuler « ${cancelling.theme} » ?`}
          description={
            cancelling.present > 0
              ? `${formatNumber(cancelling.present)} planteurs y ont été notés présents : ces présences ne compteront plus dans les taux. L'annulation est définitive.`
              : "La formation ne sera plus proposée aux agents. L'annulation est définitive."
          }
          onClose={() => setCancelling(null)}
        >
          <div className="dialog-actions">
            <button type="button" className="button ghost" onClick={() => setCancelling(null)} data-autofocus>
              Garder la formation
            </button>
            <button
              type="button"
              className="button danger"
              disabled={busy}
              onClick={async () => {
                const f = cancelling;
                setBusy(true);
                try {
                  await source.cancelTraining(f.id);
                  changed(`Formation « ${f.theme} » annulée.`);
                } catch (e) {
                  setMessage({ kind: 'error', text: (e as Error).message });
                } finally {
                  setBusy(false);
                  setCancelling(null);
                }
              }}
            >
              Annuler la formation
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function RateList({ title, lines, empty }: { title: string; lines: RateLine[]; empty: string }) {
  return (
    <div>
      <h3>{title}</h3>
      {lines.length === 0 ? (
        <p className="muted">{empty}</p>
      ) : (
        <ul className="rate-list">
          {lines.map((l) => (
            <li key={l.key}>
              <span className="rate-label">{l.label}</span>
              <span className="rate-bar" aria-hidden="true">
                <span style={{ width: `${l.percent}%` }} />
              </span>
              <span className="rate-value">
                {formatNumber(l.percent)} %{' '}
                <span className="muted">
                  ({formatNumber(l.participants)}/{formatNumber(l.total)})
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
