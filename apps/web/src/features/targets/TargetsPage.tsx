import { useEffect, useId, useMemo, useState } from 'react';
import { Info, Search } from 'lucide-react';
import { useScope } from '../../app/Shell';
import { clearCache, useAsync, usePortal } from '../../data/portal';

/** Administrator only: the planters targeted by a campaign on one site. The search stays in the page state (never in the URL). */
export function TargetsPage() {
  const { source } = usePortal();
  const { scope, sites, campaigns } = useScope();
  const [search, setSearch] = useState('');
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const searchId = useId();

  const ready = !!scope.siteId && !!scope.campaignId;
  const candidates = useAsync(
    () => (ready ? source.targetCandidates(scope.campaignId!, scope.siteId!) : Promise.resolve([])),
    [source, scope.siteId, scope.campaignId]
  );
  useEffect(() => {
    if (candidates.data) setChosen(new Set(candidates.data.filter((c) => c.targeted).map((c) => c.id)));
  }, [candidates.data]);
  useEffect(() => setMessage(null), [scope.siteId, scope.campaignId]);

  const visible = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('fr');
    const list = candidates.data ?? [];
    return q ? list.filter((c) => `${c.code} ${c.name}`.toLocaleLowerCase('fr').includes(q)) : list;
  }, [candidates.data, search]);

  const site = sites.find((s) => s.id === scope.siteId);
  const campaign = campaigns.find((c) => c.id === scope.campaignId);
  const saved = new Set((candidates.data ?? []).filter((c) => c.targeted).map((c) => c.id));
  const dirty = saved.size !== chosen.size || [...chosen].some((id) => !saved.has(id));

  const toggle = (id: string, on: boolean) =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const save = async () => {
    if (!ready) return;
    setSaving(true);
    setMessage(null);
    try {
      await source.setTargets(scope.campaignId!, scope.siteId!, [...chosen]);
      clearCache();
      candidates.reload();
      setMessage({ kind: 'ok', text: `Cible enregistrée : ${chosen.size} planteur${chosen.size > 1 ? 's' : ''}.` });
    } catch (error) {
      setMessage({ kind: 'error', text: (error as Error).message });
    } finally {
      setSaving(false);
    }
  };

  const total = candidates.data?.length ?? 0;
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Cibles de campagne</h1>
          <p className="sub">
            {site && campaign ? `${site.name}, ${campaign.name}. ` : ''}
            Cochez les planteurs à enquêter : la couverture de l'Accueil se calcule sur cette liste.
          </p>
        </div>
      </div>
      {!ready ? (
        <div className="notice warning">
          <Info className="icon" aria-hidden="true" />
          <span>Choisissez un site précis en haut de la page : une cible se définit site par site.</span>
        </div>
      ) : candidates.error ? (
        <div className="notice error" role="alert">
          {candidates.error.message}
        </div>
      ) : !candidates.data ? (
        <p role="status">Chargement des planteurs…</p>
      ) : (
        <>
          <div className="filters">
            <div className="field search">
              <label htmlFor={searchId}>Rechercher un planteur</label>
              <div style={{ position: 'relative' }}>
                <Search className="icon" aria-hidden="true" />
                <input id={searchId} type="search" value={search} onChange={(e) => setSearch(e.target.value)} autoComplete="off" placeholder="Code ou nom" />
              </div>
            </div>
            <div className="bulk">
              <button type="button" className="button ghost" onClick={() => visible.forEach((c) => toggle(c.id, true))} disabled={visible.length === 0}>
                Cocher les {visible.length} affichés
              </button>
              <button type="button" className="button ghost" onClick={() => visible.forEach((c) => toggle(c.id, false))} disabled={visible.length === 0}>
                Décocher les {visible.length} affichés
              </button>
            </div>
          </div>
          <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="sr-only">Planteurs du site</legend>
            <ul className="check-list">
              {visible.map((c) => (
                <li key={c.id}>
                  <label>
                    <input type="checkbox" checked={chosen.has(c.id)} onChange={(e) => toggle(c.id, e.target.checked)} />
                    <span className="code">{c.code}</span>
                    <span>{c.name}</span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
          {visible.length === 0 && <p className="empty">Aucun planteur ne correspond à la recherche.</p>}
          <div className="savebar">
            <p role="status" aria-live="polite">
              {message ? (
                <span className={message.kind === 'error' ? 'notice error' : 'status ok'} style={message.kind === 'error' ? { margin: 0 } : undefined}>
                  {message.text}
                </span>
              ) : (
                <>
                  <b className="num">{chosen.size}</b> planteur{chosen.size > 1 ? 's' : ''} ciblé{chosen.size > 1 ? 's' : ''} sur {total}
                  {dirty && <span style={{ color: 'var(--wait)', fontWeight: 600 }}> · modifications non enregistrées</span>}
                </>
              )}
            </p>
            <div className="savebar-actions">
              {dirty && (
                <button type="button" className="button ghost" onClick={() => setChosen(new Set(saved))} disabled={saving}>
                  Annuler les modifications
                </button>
              )}
              <button type="button" className="button" onClick={save} disabled={saving || !dirty}>
                {saving ? 'Enregistrement…' : 'Enregistrer la cible'}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
