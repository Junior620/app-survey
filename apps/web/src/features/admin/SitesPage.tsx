import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Archive, MapPinPlus, Pencil, Plus } from 'lucide-react';
import { useScope } from '../../app/Shell';
import { Dialog } from '../../components/Dialog';
import { clearCache, useAsync, usePortal } from '../../data/portal';
import { siteInputError, type AdminSite, type AssignedAgent } from '../../domain/field';
import { CODE_PREFIX, nextSequentialCode } from '@appsurvey/shared/src/codes/codeSequence';
import { formatNumber } from '../../lib/format';

/** A confirmation; without `run` it only explains why the action is not possible. */
type Confirm = {
  title: string;
  description: string;
  action?: string;
  run?: () => Promise<void>;
};
type NameCode = {
  kind: 'coop' | 'sector';
  id: string | null;
  code: string;
  name: string;
};

/**
 * Sites of the cooperative, as on the phone (« Ajouter un site », « Sites et secteurs »,
 * « Coopératives du site »): create, rename and archive a site, its cooperatives and sectors.
 * The phones receive the changes at their next synchronisation.
 */
export function SitesPage() {
  const { source } = usePortal();
  const { refresh } = useScope();
  const sites = useAsync(() => source.adminSites(), [source]);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<AdminSite | 'new' | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [message, setMessage] = useState<{
    kind: 'ok' | 'error';
    text: string;
  } | null>(null);
  const detailHeading = useRef<HTMLHeadingElement>(null);

  const all = sites.data ?? [];
  const site = all.find((s) => s.id === selected) ?? null;

  useEffect(() => {
    if (site) detailHeading.current?.focus();
  }, [site?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const changed = (text: string) => {
    clearCache();
    refresh();
    sites.reload();
    setMessage({ kind: 'ok', text });
  };

  return (
    <div className="canvas">
      <div className="page">
        <div className="page-head">
          <div>
            <h1>Sites</h1>
            <p className="sub">
              Les sites de la coopérative, leurs coopératives et leurs secteurs. Les téléphones reçoivent les changements à leur prochaine synchronisation.
            </p>
          </div>
          <button type="button" className="button" onClick={() => setEditing('new')}>
            <MapPinPlus className="icon" aria-hidden="true" />
            Nouveau site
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

        {sites.error ? (
          <div className="notice error" role="alert">
            {sites.error.message}
          </div>
        ) : (
          <section className="panel" aria-labelledby="liste-sites">
            <div className="panel-title">
              <h2 id="liste-sites">Tous les sites</h2>
            </div>
            <div className="table-wrap panel-table">
              <table>
                <caption className="sr-only">Sites de la coopérative avec leurs compteurs</caption>
                <thead>
                  <tr>
                    <th scope="col">Site</th>
                    <th scope="col">Localité</th>
                    <th scope="col" className="right">
                      Planteurs
                    </th>
                    <th scope="col" className="right">
                      Agents
                    </th>
                    <th scope="col" className="right">
                      Coopératives
                    </th>
                    <th scope="col" className="right">
                      Secteurs
                    </th>
                    <th scope="col" className="right">
                      Formations
                    </th>
                    <th scope="col">État</th>
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {!sites.data && (
                    <tr>
                      <td colSpan={9} className="empty">
                        Chargement des sites…
                      </td>
                    </tr>
                  )}
                  {all.map((s) => (
                    <tr key={s.id} className={s.id === selected ? 'picked' : undefined}>
                      <td>
                        <span className="who">{s.name}</span> <span className="tag">{s.code}</span>
                      </td>
                      <td>{s.locality || <span className="muted">—</span>}</td>
                      <td className="num right">{formatNumber(s.planters)}</td>
                      <td className="num right">{s.agents === 0 && s.status === 'active' ? <span className="badge wait">0</span> : formatNumber(s.agents)}</td>
                      <td className="num right">{formatNumber(s.cooperatives)}</td>
                      <td className="num right">{formatNumber(s.sectors)}</td>
                      <td className="num right">{formatNumber(s.trainings)}</td>
                      <td>{s.status === 'archived' ? <span className="badge">Archivé</span> : <span className="badge olive">Actif</span>}</td>
                      <td className="actions">
                        <button
                          type="button"
                          className="button ghost small"
                          onClick={() => setSelected(s.id === selected ? null : s.id)}
                          aria-expanded={s.id === selected}
                          aria-controls="detail-site"
                          aria-label={`${s.id === selected ? 'Fermer' : s.status === 'archived' ? 'Voir' : 'Gérer'} le site ${s.name}`}
                        >
                          {s.id === selected ? 'Fermer' : s.status === 'archived' ? 'Voir' : 'Gérer'}
                        </button>
                      </td>
                    </tr>
                  ))}
                  {sites.data && all.length === 0 && (
                    <tr>
                      <td colSpan={9} className="empty">
                        Aucun site pour l'instant. Créez le premier avec « Nouveau site ».
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {site && (
          <SiteDetailPanel
            key={site.id}
            site={site}
            headingRef={detailHeading}
            onEdit={() => setEditing(site)}
            onArchive={() =>
              setConfirm({
                title: `Archiver « ${site.name} » ?`,
                description: `${site.planters > 0 ? `Ses ${formatNumber(site.planters)} planteurs, ses secteurs` : 'Ses secteurs'} et l'historique sont gardés. Les téléphones ne proposeront plus ce site et il ne pourra plus être modifié.`,
                action: 'Archiver le site',
                run: async () => {
                  await source.archiveSite(site.id);
                  changed(`Site « ${site.name} » archivé.`);
                },
              })
            }
            onConfirm={setConfirm}
            onChanged={changed}
          />
        )}
      </div>

      {editing && (
        <SiteDialog
          site={editing === 'new' ? null : editing}
          nextCode={nextSequentialCode(
            CODE_PREFIX.site,
            all.map((s) => s.code)
          )}
          onClose={() => setEditing(null)}
          onSaved={(text) => {
            setEditing(null);
            changed(text);
          }}
        />
      )}
      {confirm && <ConfirmDialog confirm={confirm} onClose={() => setConfirm(null)} onError={(text) => setMessage({ kind: 'error', text })} />}
    </div>
  );
}

function SiteDetailPanel({
  site,
  headingRef,
  onEdit,
  onArchive,
  onConfirm,
  onChanged,
}: {
  site: AdminSite;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  onEdit: () => void;
  onArchive: () => void;
  onConfirm: (c: Confirm) => void;
  onChanged: (text: string) => void;
}) {
  const { source } = usePortal();
  const detail = useAsync(() => source.siteDetail(site.id), [source, site.id]);
  const [editing, setEditing] = useState<NameCode | null>(null);
  const archived = site.status === 'archived';

  const after = (text: string) => {
    detail.reload();
    onChanged(text);
  };

  return (
    <section id="detail-site" className="panel site-detail" aria-labelledby="titre-detail-site">
      <div className="panel-title">
        <h2 id="titre-detail-site" ref={headingRef} tabIndex={-1}>
          {site.name} <span className="tag">{site.code}</span>
        </h2>
        {!archived && (
          <span className="title-actions">
            <button type="button" className="button ghost small" onClick={onEdit}>
              <Pencil className="icon" aria-hidden="true" /> Modifier le site
            </button>
            <button type="button" className="button ghost small" onClick={onArchive}>
              <Archive className="icon" aria-hidden="true" /> Archiver
            </button>
          </span>
        )}
      </div>
      {archived && <p className="help detail-note">Site archivé : il reste visible pour l'historique, sans modification possible.</p>}
      {detail.error ? (
        <div className="notice error" role="alert">
          {detail.error.message}
        </div>
      ) : !detail.data ? (
        <p className="empty" role="status">
          Chargement…
        </p>
      ) : (
        <div className="detail-cols">
          <div>
            <div className="sub-head">
              <h3>Coopératives du site</h3>
              {!archived && (
                <button
                  type="button"
                  className="button ghost small"
                  onClick={() =>
                    setEditing({
                      kind: 'coop',
                      id: null,
                      code: nextSequentialCode(
                        CODE_PREFIX.cooperative,
                        detail.data!.cooperatives.map((c) => c.code)
                      ),
                      name: '',
                    })
                  }
                >
                  <Plus className="icon" aria-hidden="true" /> Ajouter
                </button>
              )}
            </div>
            {detail.data.plantersWithoutCooperative > 0 && (
              <p className="help warn">
                {formatNumber(detail.data.plantersWithoutCooperative)} planteur
                {detail.data.plantersWithoutCooperative > 1 ? 's' : ''} sans coopérative sur ce site.
              </p>
            )}
            <ul className="mini-list">
              {detail.data.cooperatives.map((c) => (
                <li key={c.id} className={c.status === 'archived' ? 'is-archived' : undefined}>
                  <span className="mini-main">
                    <b>{c.name}</b> {c.code && <span className="tag">{c.code}</span>}
                    <span className="muted">{c.status === 'archived' ? 'Retirée' : `${formatNumber(c.planters)} planteur${c.planters > 1 ? 's' : ''}`}</span>
                    {c.status !== 'archived' && c.agents && <AgentsLine agents={c.agents} empty="Aucun agent affecté" />}
                  </span>
                  {!archived && c.status !== 'archived' && (
                    <span className="mini-actions">
                      <button
                        type="button"
                        className="link-button"
                        onClick={() =>
                          setEditing({
                            kind: 'coop',
                            id: c.id,
                            code: c.code,
                            name: c.name,
                          })
                        }
                        aria-label={`Renommer ${c.name}`}
                      >
                        Renommer
                      </button>
                      <button
                        type="button"
                        className="link-button"
                        aria-label={`Retirer ${c.name}`}
                        onClick={() =>
                          onConfirm(
                            c.planters > 0
                              ? {
                                  title: `« ${c.name} » ne peut pas être retirée`,
                                  description: `${formatNumber(c.planters)} planteur${c.planters > 1 ? 's y appartiennent' : ' y appartient'} encore. Changez-les de coopérative sur le téléphone, puis retirez-la.`,
                                }
                              : {
                                  title: `Retirer « ${c.name} » du site ?`,
                                  description: 'Elle ne sera plus proposée sur les téléphones.',
                                  action: 'Retirer la coopérative',
                                  run: async () => {
                                    await source.archiveSiteCooperative(c.id);
                                    after(`Coopérative « ${c.name} » retirée du site.`);
                                  },
                                }
                          )
                        }
                      >
                        Retirer
                      </button>
                    </span>
                  )}
                </li>
              ))}
              {detail.data.cooperatives.length === 0 && <li className="muted">Aucune coopérative sur ce site.</li>}
            </ul>
          </div>
          <div>
            <div className="sub-head">
              <h3>Secteurs</h3>
              {!archived && (
                <button
                  type="button"
                  className="button ghost small"
                  onClick={() =>
                    setEditing({
                      kind: 'sector',
                      id: null,
                      code: nextSequentialCode(
                        CODE_PREFIX.secteur,
                        detail.data!.sectors.map((s) => s.code)
                      ),
                      name: '',
                    })
                  }
                >
                  <Plus className="icon" aria-hidden="true" /> Ajouter
                </button>
              )}
            </div>
            <ul className="mini-list">
              {detail.data.sectors.map((x) => (
                <li key={x.id} className={x.status === 'archived' ? 'is-archived' : undefined}>
                  <span className="mini-main">
                    <b>{x.name}</b> {x.code && <span className="tag">{x.code}</span>}
                    {x.status === 'archived' && <span className="muted">Archivé</span>}
                    {x.status !== 'archived' && x.planters != null && (
                      <span className="muted">
                        {formatNumber(x.planters)} planteur{x.planters > 1 ? 's' : ''}
                      </span>
                    )}
                    {x.status !== 'archived' && x.agents && <AgentsLine agents={x.agents} empty="Aucun agent affecté" />}
                  </span>
                  {!archived && x.status !== 'archived' && (
                    <span className="mini-actions">
                      <button
                        type="button"
                        className="link-button"
                        onClick={() =>
                          setEditing({
                            kind: 'sector',
                            id: x.id,
                            code: x.code,
                            name: x.name,
                          })
                        }
                        aria-label={`Renommer ${x.name}`}
                      >
                        Renommer
                      </button>
                      <button
                        type="button"
                        className="link-button"
                        aria-label={`Archiver ${x.name}`}
                        onClick={() =>
                          onConfirm({
                            title: `Archiver le secteur « ${x.name} » ?`,
                            description: 'Les planteurs et les parcelles du secteur sont gardés.',
                            action: 'Archiver le secteur',
                            run: async () => {
                              await source.archiveSector(x.id);
                              after(`Secteur « ${x.name} » archivé.`);
                            },
                          })
                        }
                      >
                        Archiver
                      </button>
                    </span>
                  )}
                </li>
              ))}
              {detail.data.sectors.length === 0 && <li className="muted">Aucun secteur sur ce site.</li>}
            </ul>
          </div>
        </div>
      )}

      {editing && (
        <NameCodeDialog
          value={editing}
          onClose={() => setEditing(null)}
          onSave={async (code, name) => {
            if (editing.kind === 'coop')
              await source.saveSiteCooperative(editing.id, site.id, {
                code,
                name,
              });
            else await source.saveSector(editing.id, site.id, { code, name });
            setEditing(null);
            after(`${editing.kind === 'coop' ? 'Coopérative' : 'Secteur'} « ${name.trim()} » enregistré${editing.kind === 'coop' ? 'e' : ''}.`);
          }}
        />
      )}
    </section>
  );
}

function SiteDialog({
  site,
  nextCode,
  onClose,
  onSaved,
}: {
  site: AdminSite | null;
  /** Code of a new site, given automatically (SITE1, SITE2…). */
  nextCode: string;
  onClose: () => void;
  onSaved: (text: string) => void;
}) {
  const { source } = usePortal();
  const [code, setCode] = useState(site?.code ?? nextCode);
  const [name, setName] = useState(site?.name ?? '');
  const [locality, setLocality] = useState(site?.locality ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ids = { code: useId(), name: useId(), locality: useId() };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const problem = siteInputError({ code, name });
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await source.saveSite(site?.id ?? null, { code, name, locality });
      onSaved(site ? `Site « ${name.trim()} » enregistré.` : `Site « ${name.trim()} » créé. Donnez-le aux agents depuis la page Comptes.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title={site ? `Modifier le site ${site.name}` : 'Nouveau site'} onClose={onClose}>
      <form className="dialog-form" onSubmit={submit} noValidate>
        <div className="field-row">
          <div className="field">
            <label htmlFor={ids.code}>Code</label>
            <input
              id={ids.code}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              readOnly={!site}
              aria-describedby={site ? undefined : `${ids.code}-auto`}
              autoComplete="off"
              maxLength={12}
              required
            />
            {!site && (
              <p id={`${ids.code}-auto`} className="help">
                Donné automatiquement.
              </p>
            )}
          </div>
          <div className="field">
            <label htmlFor={ids.name}>Nom</label>
            <input id={ids.name} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" required />
          </div>
        </div>
        <div className="field">
          <label htmlFor={ids.locality}>Localité (facultatif)</label>
          <input id={ids.locality} value={locality} onChange={(e) => setLocality(e.target.value)} autoComplete="off" />
        </div>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="button ghost" onClick={onClose}>
            Annuler
          </button>
          <button type="submit" className="button" disabled={busy}>
            {site ? 'Enregistrer' : 'Créer le site'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function NameCodeDialog({ value, onClose, onSave }: { value: NameCode; onClose: () => void; onSave: (code: string, name: string) => Promise<void> }) {
  const [code, setCode] = useState(value.code);
  const [name, setName] = useState(value.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ids = { code: useId(), name: useId() };
  const coop = value.kind === 'coop';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setError(coop ? 'Indiquez le nom de la coopérative.' : 'Indiquez le nom du secteur.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSave(code, name);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={value.id ? (coop ? 'Renommer la coopérative' : 'Renommer le secteur') : coop ? 'Ajouter une coopérative' : 'Ajouter un secteur'}
      onClose={onClose}
    >
      <form className="dialog-form" onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor={ids.name}>{coop ? 'Nom de la coopérative' : 'Nom du secteur'}</label>
          <input id={ids.name} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" required />
        </div>
        <div className="field">
          <label htmlFor={ids.code}>{value.id ? 'Code (facultatif)' : 'Code'}</label>
          <input
            id={ids.code}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            readOnly={!value.id}
            aria-describedby={value.id ? undefined : `${ids.code}-auto`}
            autoComplete="off"
            maxLength={12}
          />
          {!value.id && (
            <p id={`${ids.code}-auto`} className="help">
              Donné automatiquement.
            </p>
          )}
        </div>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="button ghost" onClick={onClose}>
            Annuler
          </button>
          <button type="submit" className="button" disabled={busy}>
            {value.id ? 'Enregistrer' : coop ? 'Ajouter la coopérative' : 'Ajouter le secteur'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function ConfirmDialog({ confirm, onClose, onError }: { confirm: Confirm; onClose: () => void; onError: (text: string) => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog title={confirm.title} description={confirm.description} onClose={onClose}>
      <div className="dialog-actions">
        <button type="button" className={confirm.run ? 'button ghost' : 'button'} onClick={onClose} data-autofocus>
          {confirm.run ? 'Annuler' : 'Compris'}
        </button>
        {confirm.run && (
          <button
            type="button"
            className="button danger"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await confirm.run!();
              } catch (e) {
                onError((e as Error).message);
              } finally {
                setBusy(false);
                onClose();
              }
            }}
          >
            {confirm.action}
          </button>
        )}
      </div>
    </Dialog>
  );
}

/** Who records there (migration 025): the agent chef first, then the agents; set in « Comptes ». */
function AgentsLine({ agents, empty }: { agents: AssignedAgent[]; empty: string }) {
  if (agents.length === 0) return <span className="agents-line none">{empty}</span>;
  return (
    <span className="agents-line">
      {agents.map((a) => (
        <span key={a.id} className={a.isChef ? 'badge olive' : 'badge'}>
          {a.fullName}
          {a.isChef ? ' (chef)' : ''}
        </span>
      ))}
    </span>
  );
}
