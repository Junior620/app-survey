import { useId, useState, type FormEvent } from 'react';
import { CalendarCheck, CalendarPlus, TriangleAlert } from 'lucide-react';
import { useScope } from '../../app/Shell';
import { Dialog } from '../../components/Dialog';
import { clearCache, usePortal } from '../../data/portal';
import { activeCampaign, campaignInputError, overlappingCampaigns } from '../../domain/admin';
import type { CampaignRef } from '../../domain/types';
import { doualaDay, formatDayKey } from '../../lib/format';

/**
 * Campaigns: create and close, as on the mobile « Campagnes » screen. The phones pull them
 * and use the open campaign that covers the day; the household, annual and education
 * surveys restart with each campaign.
 */
export function CampaignsPage() {
  const { source } = usePortal();
  const { campaigns, refresh } = useScope();
  const [name, setName] = useState('');
  const [startsOn, setStartsOn] = useState('');
  const [endsOn, setEndsOn] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [closing, setClosing] = useState<CampaignRef | null>(null);
  const ids = { name: useId(), start: useId(), end: useId(), error: useId() };

  const today = doualaDay(new Date());
  const active = activeCampaign(campaigns, today);
  const overlaps = startsOn && endsOn && startsOn <= endsOn ? overlappingCampaigns(campaigns, startsOn, endsOn) : [];
  const sorted = [...campaigns].sort((a, b) => b.startsOn.localeCompare(a.startsOn));

  const afterChange = (text: string) => {
    clearCache();
    refresh();
    setMessage(text);
  };

  const create = async (event: FormEvent) => {
    event.preventDefault();
    const input = { name, startsOn, endsOn };
    const problem = campaignInputError(input);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const c = await source.createCampaign(input);
      setName('');
      setStartsOn('');
      setEndsOn('');
      afterChange(`Campagne « ${c.name} » créée. Les téléphones la recevront à leur prochaine synchronisation.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const close = async () => {
    if (!closing) return;
    setBusy(true);
    try {
      const c = await source.closeCampaign(closing.id);
      setClosing(null);
      afterChange(`Campagne « ${c.name} » clôturée.`);
    } catch (e) {
      setClosing(null);
      setMessage(null);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="canvas">
      <div className="page">
        <div className="page-head">
          <div>
            <h1>Campagnes</h1>
            <p className="sub">
              Les téléphones utilisent la campagne ouverte qui couvre la date du jour. Les enquêtes ménage, annuelle et éducation recommencent à chaque
              campagne.
            </p>
          </div>
        </div>

        {active ? (
          <div className="notice ok">
            <CalendarCheck className="icon" aria-hidden="true" />
            <span>
              Campagne utilisée aujourd'hui : <b>{active.name}</b>, jusqu'au {formatDayKey(active.endsOn)}.
            </span>
          </div>
        ) : (
          <div className="notice warning">
            <TriangleAlert className="icon" aria-hidden="true" />
            <span>Aucune campagne ouverte ne couvre aujourd'hui : les enquêtes par campagne ne peuvent pas démarrer sur les téléphones.</span>
          </div>
        )}
        {message && (
          <div className="notice ok" role="status">
            <span>{message}</span>
            <button type="button" className="link-button push" onClick={() => setMessage(null)}>
              Fermer
            </button>
          </div>
        )}

        <div className="admin-cols">
          <section className="panel" aria-labelledby="liste-campagnes">
            <div className="panel-title">
              <h2 id="liste-campagnes">Toutes les campagnes</h2>
            </div>
            <div className="table-wrap panel-table">
              <table>
                <caption className="sr-only">Campagnes de la coopérative, la plus récente en premier</caption>
                <thead>
                  <tr>
                    <th scope="col">Campagne</th>
                    <th scope="col">Période</th>
                    <th scope="col">État</th>
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((c) => (
                    <tr key={c.id}>
                      <td className="who">{c.name}</td>
                      <td className="num">
                        Du {formatDayKey(c.startsOn)} au {formatDayKey(c.endsOn)}
                      </td>
                      <td>
                        {c.status === 'closed' ? (
                          <span className="badge">Clôturée</span>
                        ) : c.id === active?.id ? (
                          <span className="badge ok">Ouverte, utilisée aujourd'hui</span>
                        ) : (
                          <span className="badge olive">Ouverte</span>
                        )}
                      </td>
                      <td className="actions">
                        {c.status === 'active' && (
                          <button type="button" className="button ghost small" onClick={() => setClosing(c)} aria-label={`Clôturer la campagne ${c.name}`}>
                            Clôturer
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {sorted.length === 0 && (
                    <tr>
                      <td colSpan={4} className="empty">
                        Aucune campagne pour l'instant. Créez la première avec le formulaire.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel form-panel" aria-labelledby="nouvelle-campagne">
            <div className="panel-title">
              <h2 id="nouvelle-campagne">
                <CalendarPlus className="icon" aria-hidden="true" /> Nouvelle campagne
              </h2>
            </div>
            <form className="dialog-form" onSubmit={create} noValidate aria-describedby={error ? ids.error : undefined}>
              <div className="field">
                <label htmlFor={ids.name}>Nom</label>
                <input id={ids.name} value={name} onChange={(e) => setName(e.target.value)} placeholder="Campagne 2027-2028" autoComplete="off" required />
              </div>
              <div className="field-row">
                <div className="field">
                  <label htmlFor={ids.start}>Début</label>
                  <input id={ids.start} type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} required />
                </div>
                <div className="field">
                  <label htmlFor={ids.end}>Fin</label>
                  <input id={ids.end} type="date" value={endsOn} min={startsOn || undefined} onChange={(e) => setEndsOn(e.target.value)} required />
                </div>
              </div>
              {overlaps.length > 0 && (
                <p className="help warn">
                  Ces dates chevauchent {overlaps.map((c) => `« ${c.name} »`).join(', ')}. Pendant le chevauchement, les téléphones prendront la campagne qui
                  commence le plus tard.
                </p>
              )}
              {error && (
                <p id={ids.error} className="form-error" role="alert">
                  {error}
                </p>
              )}
              <div className="dialog-actions">
                <button type="submit" className="button" disabled={busy}>
                  Créer la campagne
                </button>
              </div>
            </form>
          </section>
        </div>
      </div>

      {closing && (
        <Dialog
          title={`Clôturer « ${closing.name} » ?`}
          description="Les téléphones ne l'utiliseront plus pour les nouvelles enquêtes. Les réponses déjà reçues restent visibles. La clôture est définitive."
          onClose={() => setClosing(null)}
        >
          <div className="dialog-actions">
            <button type="button" className="button ghost" onClick={() => setClosing(null)} data-autofocus>
              Annuler
            </button>
            <button type="button" className="button danger" onClick={close} disabled={busy}>
              Clôturer la campagne
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
