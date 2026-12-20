import { useId, useMemo, useState } from 'react';
import { RotateCw, Search, Smartphone } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { Dialog } from '../../components/Dialog';
import { useAsync, usePortal } from '../../data/portal';
import { displayLogin, roleLabel } from '../../domain/admin';
import {
  attachLogins,
  daysSince,
  deviceName,
  deviceState,
  latestVersion,
  matchesDevice,
  SILENT_DAYS,
  summarize,
  systemLabel,
  versionLabel,
  type DeviceRow,
  type DeviceState,
} from '../../domain/devices';
import { formatDate, formatDateTime, formatNumber } from '../../lib/format';

const STATE_LABELS: Record<DeviceState, string> = {
  active: 'Actif',
  silent: 'Silencieux',
  outdated: 'À mettre à jour',
};
const STATE_CLASS: Record<DeviceState, string> = { active: 'ok', silent: '', outdated: 'wait' };

type Filter = 'tous' | DeviceState | 'attente';

/**
 * The phones on which the app runs (migration 023): who uses each one, its model and versions,
 * when it was last online or synced, and the entries still waiting on it. A phone appears once
 * the app (version with device_report) has been opened online on it.
 */
export function DevicesPage() {
  const { source } = usePortal();
  const list = useAsync(() => source.devices(), [source]);
  // The identifiers come from the accounts list; without it the page still works, names only.
  const users = useAsync(() => source.listUsers().catch(() => []), [source]);
  const [params, setParams] = useSearchParams();
  const accountId = params.get('compte');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('tous');
  const [forgetting, setForgetting] = useState<DeviceRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const ids = { search: useId(), filter: useId(), account: useId() };

  const now = useMemo(() => new Date(), [list.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const all = useMemo(() => attachLogins(list.data ?? [], users.data ?? []), [list.data, users.data]);
  // Every account with at least one phone, plus the one asked in the address if it has none.
  const accounts = useMemo(() => {
    const withPhone = new Set(all.map((d) => d.accountId).filter(Boolean));
    return (users.data ?? [])
      .filter((u) => withPhone.has(u.id) || u.id === accountId)
      .map((u) => ({ id: u.id, label: `${displayLogin(u.email) || u.email} — ${u.fullName}` }))
      .sort((a, b) => a.label.localeCompare(b.label, 'fr'));
  }, [all, users.data, accountId]);
  const chosenAccount = accountId ? (users.data ?? []).find((u) => u.id === accountId) : undefined;
  const setAccount = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('compte', id);
    else next.delete('compte');
    setParams(next);
  };
  const latest = latestVersion(all);
  const summary = summarize(all, now);
  const shown = all.filter((d) => {
    if (accountId && d.accountId !== accountId) return false;
    if (!matchesDevice(d, search)) return false;
    if (filter === 'tous') return true;
    if (filter === 'attente') return d.pendingCount > 0;
    return deviceState(d, latest, now) === filter;
  });
  const filtered = filter !== 'tous' || !!search.trim() || !!accountId;

  const forget = async (d: DeviceRow) => {
    setBusy(true);
    try {
      await source.forgetDevice(d.installationId);
      setMessage({ kind: 'ok', text: `${deviceName(d)} retiré de la liste.` });
      list.reload();
    } catch (e) {
      setMessage({ kind: 'error', text: (e as Error).message });
    } finally {
      setBusy(false);
      setForgetting(null);
    }
  };

  return (
    <div className="canvas">
      <div className="page">
        <div className="page-head">
          <div>
            <h1>Appareils</h1>
            <p className="sub">
              Les téléphones sur lesquels l'application est utilisée, avec l'agent connecté. Un téléphone apparaît dès qu'il se connecte avec la nouvelle version de
              l'application.
            </p>
          </div>
          <button type="button" className="button ghost" onClick={() => list.reload()} disabled={list.loading}>
            <RotateCw className="icon" aria-hidden="true" />
            Actualiser
          </button>
        </div>

        {message && (
          <div className={`notice ${message.kind === 'ok' ? 'ok' : 'error'}`} role={message.kind === 'ok' ? 'status' : 'alert'}>
            <span>{message.text}</span>
            <button type="button" className="link-button push" onClick={() => setMessage(null)}>
              Fermer
            </button>
          </div>
        )}

        {list.error ? (
          <div className="notice error" role="alert">
            {list.error.message}
          </div>
        ) : !list.data ? (
          <p className="empty" role="status">
            Chargement des appareils…
          </p>
        ) : all.length === 0 ? (
          <section className="panel">
            <div className="empty">
              <Smartphone className="icon" aria-hidden="true" style={{ width: 32, height: 32 }} />
              <p>
                <b>Aucun téléphone connu pour l'instant.</b>
              </p>
              <p className="muted">
                Les téléphones se déclarent à leur première connexion avec la version de l'application qui envoie sa fiche. Installez-la, puis ouvrez-la avec du réseau.
              </p>
            </div>
          </section>
        ) : (
          <>
            <nav className="figures-row" aria-label="Résumé des appareils">
              <FigureButton label="Téléphones" value={summary.total} active={filter === 'tous'} onClick={() => setFilter('tous')} />
              <FigureButton label="Actifs" value={summary.active} active={filter === 'active'} onClick={() => setFilter('active')} />
              <FigureButton label="Version à mettre à jour" value={summary.outdated} active={filter === 'outdated'} onClick={() => setFilter('outdated')} tone="wait" />
              <FigureButton label={`Silencieux (${SILENT_DAYS} j et plus)`} value={summary.silent} active={filter === 'silent'} onClick={() => setFilter('silent')} />
              <FigureButton label="Avec des envois en attente" value={summary.pending} active={filter === 'attente'} onClick={() => setFilter('attente')} tone="wait" />
            </nav>

            <section className="panel" aria-labelledby="liste-appareils">
              <h2 id="liste-appareils" className="sr-only">
                Téléphones
              </h2>
              <div className="panel-tools">
                <div className="field search filled">
                  <label htmlFor={ids.search} className="sr-only">
                    Rechercher un appareil
                  </label>
                  <Search className="icon" aria-hidden="true" />
                  <input
                    id={ids.search}
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    autoComplete="off"
                    placeholder="Agent, identifiant, modèle, site…"
                  />
                </div>
                <div className="field inline">
                  <label htmlFor={ids.account}>Identifiant</label>
                  <select id={ids.account} value={accountId ?? ''} onChange={(e) => setAccount(e.target.value || null)}>
                    <option value="">Tous les identifiants</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                </div>
                <span className="spacer" />
                {latest && (
                  <span className="muted">
                    Version la plus récente : <b className="num">{versionLabel(latest)}</b>
                  </span>
                )}
                {filtered && (
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => {
                      setFilter('tous');
                      setSearch('');
                      setAccount(null);
                    }}
                  >
                    Effacer les filtres
                  </button>
                )}
              </div>
              <div className="table-wrap panel-table">
                <table className="stack">
                  <caption className="sr-only">Téléphones, le dernier vu en premier</caption>
                  <thead>
                    <tr>
                      <th scope="col">Téléphone</th>
                      <th scope="col">Agent connecté</th>
                      <th scope="col">Version</th>
                      <th scope="col">Dernière connexion</th>
                      <th scope="col" className="right">
                        En attente
                      </th>
                      <th scope="col">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((d) => {
                      const state = deviceState(d, latest, now);
                      const seen = daysSince(d.lastSeenAt, now);
                      return (
                        <tr key={d.installationId}>
                          <td>
                            <div className="who">{deviceName(d)}</div>
                            <div className="sub">
                              {systemLabel(d)} · depuis le {formatDate(d.firstSeenAt)}
                            </div>
                          </td>
                          <td>
                            {d.fullName ?? <span className="muted">Compte supprimé</span>}
                            {d.login && <div className="sub num">Identifiant : {d.login}</div>}
                            <div className="sub">{[d.role ? roleLabel(d.role) : null, ...d.siteNames].filter(Boolean).join(' · ')}</div>
                          </td>
                          <td>
                            <span className="num">{versionLabel(d)}</span>
                            <div>
                              <span className={`status ${STATE_CLASS[state]}`}>{STATE_LABELS[state]}</span>
                            </div>
                          </td>
                          <td className="num">
                            {formatDateTime(d.lastSeenAt)}
                            <div className="sub">
                              {seen === 0 ? "aujourd'hui" : seen === 1 ? 'hier' : `il y a ${seen} jours`}
                              {' · '}
                              {d.lastSyncAt ? `synchro le ${formatDateTime(d.lastSyncAt)}` : 'aucune synchro suivie'}
                            </div>
                          </td>
                          <td className="num right">
                            {d.pendingCount > 0 ? <b style={{ color: 'var(--wait)' }}>{formatNumber(d.pendingCount)}</b> : <span className="muted">0</span>}
                          </td>
                          <td className="actions">
                            <button type="button" className="button ghost small" onClick={() => setForgetting(d)} aria-label={`Retirer ${deviceName(d)} de la liste`}>
                              Retirer
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    {shown.length === 0 && (
                      <tr>
                        <td colSpan={6} className="empty">
                          {chosenAccount && filter === 'tous' && !search.trim()
                            ? `Aucun téléphone n'est connecté avec l'identifiant « ${displayLogin(chosenAccount.email) || chosenAccount.email} » pour l'instant.`
                            : 'Aucun téléphone pour ces filtres.'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div className="panel-foot">
                <span className="muted">
                  {formatNumber(shown.length)} {shown.length > 1 ? 'téléphones' : 'téléphone'}
                  {shown.length !== all.length && ` sur ${formatNumber(all.length)}`}. Chaque téléphone est rattaché au dernier compte connecté dessus. Dates en heure
                  de Douala.
                </span>
              </div>
            </section>
          </>
        )}
      </div>

      {forgetting && (
        <Dialog
          title={`Retirer ${deviceName(forgetting)} de la liste ?`}
          description={
            (forgetting.pendingCount > 0
              ? `Attention : ${formatNumber(forgetting.pendingCount)} ${forgetting.pendingCount > 1 ? "enregistrements attendent" : "enregistrement attend"} encore d'être envoyé${forgetting.pendingCount > 1 ? "s" : ""} depuis ce téléphone. `
              : '') +
            "À faire pour un téléphone perdu ou remplacé. Rien n'est effacé sur le téléphone : s'il se reconnecte avec l'application, il réapparaît."
          }
          onClose={() => setForgetting(null)}
        >
          <div className="dialog-actions">
            <button type="button" className="button ghost" onClick={() => setForgetting(null)} data-autofocus>
              Garder
            </button>
            <button type="button" className="button danger" disabled={busy} onClick={() => forget(forgetting)}>
              Retirer de la liste
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function FigureButton({ label, value, active, onClick, tone }: { label: string; value: number; active: boolean; onClick: () => void; tone?: 'wait' }) {
  return (
    <button type="button" className={`figure-button${active ? ' active' : ''}`} aria-pressed={active} onClick={onClick}>
      <span className="label">{label}</span>
      <span className="value num" style={tone === 'wait' && value > 0 ? { color: 'var(--wait)' } : undefined}>
        {formatNumber(value)}
      </span>
    </button>
  );
}
