import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { KeyRound, Search, Smartphone, UserPlus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useScope } from '../../app/Shell';
import { Dialog } from '../../components/Dialog';
import { usePortal, useAsync } from '../../data/portal';
import {
  ASSIGNABLE_ROLES,
  assignmentInputError,
  displayLogin,
  matchesUser,
  newUserInputError,
  passwordError,
  roleLabel,
  roleUsesSites,
  userInputError,
  type AdminUser,
} from '../../domain/admin';
import { mayAdminister } from '../../security/sensitiveKeys';
import { countByAccount } from '../../domain/devices';
import type { SiteRef } from '../../domain/types';
import { formatNumber } from '../../lib/format';

type RoleTab = 'tous' | 'AGENT_TERRAIN' | 'RESPONSABLE_DURABILITE' | 'AUDITEUR' | 'UTILISATEUR' | 'ADMIN';
const TABS: Array<{ value: RoleTab; label: string }> = [
  { value: 'tous', label: 'Tous' },
  { value: 'AGENT_TERRAIN', label: 'Agents terrain' },
  { value: 'RESPONSABLE_DURABILITE', label: 'Durabilité et traçabilité' },
  { value: 'UTILISATEUR', label: 'Utilisateurs' },
  { value: 'AUDITEUR', label: 'Visiteurs' },
  { value: 'ADMIN', label: 'Administrateurs' },
];

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?';

/**
 * Accounts of the cooperative: same actions as the mobile « Utilisateurs » screens
 * (create with an identifier or an e-mail, name, role, region, sites, new password).
 */
export function UsersPage() {
  const { source, session } = usePortal();
  // « Utilisateur » reads the list and changes nothing; the phones are not open to this role.
  const canEdit = !!session && mayAdminister(session.profile);
  const { sites } = useScope();
  const users = useAsync(() => source.listUsers(), [source]);
  // Phones per account (migration 023). If the list cannot be read, the column stays empty.
  const devices = useAsync(canEdit ? () => source.devices().catch(() => null) : null, [source, canEdit]);
  const phones = useMemo(() => (devices.data ? countByAccount(devices.data) : null), [devices.data]);
  const [tab, setTab] = useState<RoleTab>('tous');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<AdminUser | 'new' | null>(null);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const searchId = useId();

  const all = useMemo(() => users.data ?? [], [users.data]);
  const shown = all.filter((u) => (tab === 'tous' || u.role === tab) && matchesUser(u, search));
  const siteName = (id: string) => sites.find((s) => s.id === id)?.name ?? id;

  const onSaved = (text: string, kind: 'ok' | 'error' = 'ok') => {
    setEditing(null);
    setMessage({ kind, text });
    users.reload();
  };

  return (
    <div className="canvas">
      <div className="page">
        <div className="page-head">
          <div>
            <h1>Comptes</h1>
            <p className="sub">Les personnes qui se connectent à l'application mobile et au portail, dans votre coopérative.</p>
          </div>
          {canEdit && (
            <button type="button" className="button" onClick={() => setEditing('new')}>
              <UserPlus className="icon" aria-hidden="true" />
              Nouveau compte
            </button>
          )}
        </div>

        {message && (
          <div className={`notice ${message.kind}`} role={message.kind === 'error' ? 'alert' : 'status'}>
            <span>{message.text}</span>
            <button type="button" className="link-button push" onClick={() => setMessage(null)}>
              Fermer
            </button>
          </div>
        )}

        {users.error ? (
          <div className="notice error" role="alert">
            {users.error.message}
          </div>
        ) : (
          <section className="panel" aria-labelledby="liste-comptes">
            <h2 id="liste-comptes" className="sr-only">
              Liste des comptes
            </h2>
            <div className="tabs panel-tabs" role="group" aria-label="Rôle">
              {TABS.map((t) => (
                <button key={t.value} type="button" aria-pressed={tab === t.value} onClick={() => setTab(t.value)}>
                  {t.label} <span className="count">{t.value === 'tous' ? all.length : all.filter((u) => u.role === t.value).length}</span>
                </button>
              ))}
            </div>
            <div className="panel-tools">
              <div className="field search filled">
                <label htmlFor={searchId} className="sr-only">
                  Rechercher un compte
                </label>
                <Search className="icon" aria-hidden="true" />
                <input
                  id={searchId}
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  autoComplete="off"
                  placeholder="Rechercher par nom, identifiant ou région"
                />
              </div>
            </div>
            <div className="table-wrap panel-table">
              <table>
                <caption className="sr-only">Comptes de la coopérative</caption>
                <thead>
                  <tr>
                    <th scope="col">Personne</th>
                    <th scope="col">Identifiant</th>
                    <th scope="col">Rôle</th>
                    <th scope="col">Affectation</th>
                    <th scope="col">Région</th>
                    {canEdit && (
                      <>
                        <th scope="col">Appareils</th>
                        <th scope="col">
                          <span className="sr-only">Actions</span>
                        </th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {!users.data && (
                    <tr>
                      <td colSpan={canEdit ? 7 : 5} className="empty">
                        Chargement des comptes…
                      </td>
                    </tr>
                  )}
                  {shown.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <span className="person">
                          <span className="initials" aria-hidden="true">
                            {initials(u.fullName)}
                          </span>
                          <span className="who">
                            {u.fullName}
                            {u.id === session?.userId && <span className="muted"> (vous)</span>}
                          </span>
                        </span>
                      </td>
                      <td className="num">{displayLogin(u.email) || <span className="muted">—</span>}</td>
                      <td>
                        <span className={`badge${u.role === 'ADMIN' ? ' olive' : ''}`}>{roleLabel(u.role)}</span>
                      </td>
                      <td>
                        {u.assignment ? (
                          <span className="assignment">
                            <span>
                              {u.assignment.secteurName || 'Secteur'}
                              <span className="muted"> · {u.assignment.siteName ?? siteName(u.assignment.siteId)}</span>
                            </span>
                            {u.assignment.isChef ? (
                              <span className="badge olive">Agent chef</span>
                            ) : (
                              <span className="muted">{u.assignment.cooperatives.map((c) => c.name).join(', ') || 'Aucune coopérative'}</span>
                            )}
                          </span>
                        ) : roleUsesSites(u.role) ? (
                          <span className="assignment">
                            {u.siteIds.length > 0 ? <span>{u.siteIds.map(siteName).join(', ')}</span> : <span className="badge wait">Aucun site</span>}
                            {u.role === 'AGENT_TERRAIN' && <span className="badge wait">Secteur à choisir</span>}
                          </span>
                        ) : (
                          <span className="muted">Toute la coopérative</span>
                        )}
                      </td>
                      <td>{u.region ?? <span className="muted">—</span>}</td>
                      {canEdit && (
                        <>
                          <td>
                            {!phones ? (
                              <span className="muted">—</span>
                            ) : (phones.get(u.id) ?? 0) > 0 ? (
                              <Link to={`/appareils?compte=${encodeURIComponent(u.id)}`} aria-label={`Voir les téléphones de ${u.fullName}`}>
                                <Smartphone className="icon" aria-hidden="true" />
                                {' '}
                                {formatNumber(phones.get(u.id)!)} {phones.get(u.id)! > 1 ? 'téléphones' : 'téléphone'}
                              </Link>
                            ) : (
                              <span className="muted">Aucun</span>
                            )}
                          </td>
                          <td className="actions">
                            <button type="button" className="button ghost small" onClick={() => setEditing(u)} aria-label={`Modifier le compte de ${u.fullName}`}>
                              Modifier
                            </button>
                          </td>
                        </>
                      )}
                    </tr>
                  ))}
                  {users.data && shown.length === 0 && (
                    <tr>
                      <td colSpan={canEdit ? 7 : 5} className="empty">
                        {all.length === 0 ? 'Aucun compte dans votre coopérative.' : 'Aucun compte pour cette recherche ou ce rôle.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="panel-foot">
              <span className="muted">
                {formatNumber(shown.length)} {shown.length > 1 ? 'comptes' : 'compte'}
              </span>
            </div>
          </section>
        )}
      </div>

      {editing && (
        <UserDialog
          user={editing === 'new' ? null : editing}
          sites={sites}
          isSelf={editing !== 'new' && editing.id === session?.userId}
          onClose={() => setEditing(null)}
          onSaved={onSaved}
        />
      )}
    </div>
  );
}

function UserDialog({
  user,
  sites,
  isSelf,
  onClose,
  onSaved,
}: {
  user: AdminUser | null;
  sites: SiteRef[];
  isSelf: boolean;
  onClose: () => void;
  onSaved: (message: string, kind?: 'ok' | 'error') => void;
}) {
  const { source } = usePortal();
  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState(user?.role ?? 'AGENT_TERRAIN');
  const [region, setRegion] = useState(user?.region ?? '');
  const [siteIds, setSiteIds] = useState<Set<string>>(new Set(user?.siteIds ?? []));
  // Field agent (migration 025): one site, one sector, then « Agent chef » or his cooperatives.
  const [aSite, setASite] = useState(user?.assignment?.siteId ?? (user?.siteIds.length === 1 ? user.siteIds[0]! : ''));
  const [aSector, setASector] = useState(user?.assignment?.secteurId ?? '');
  const [aChef, setAChef] = useState(user?.assignment?.isChef ?? false);
  const [aCoops, setACoops] = useState<Set<string>>(
    new Set(user?.assignment && !user.assignment.isChef ? user.assignment.cooperatives.map((c) => c.id) : [])
  );
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [passwordMessage, setPasswordMessage] = useState<{
    kind: 'ok' | 'error';
    text: string;
  } | null>(null);
  const ids = {
    name: useId(),
    login: useId(),
    loginHelp: useId(),
    password: useId(),
    role: useId(),
    region: useId(),
    sites: useId(),
    aSite: useId(),
    aSector: useId(),
    newPassword: useId(),
    error: useId(),
  };

  const roles = ASSIGNABLE_ROLES.includes(role as never) ? ASSIGNABLE_ROLES : [role, ...ASSIGNABLE_ROLES];
  const scoped = roleUsesSites(role);
  const fieldAgent = role === 'AGENT_TERRAIN';
  const detail = useAsync(fieldAgent && aSite ? () => source.siteDetail(aSite) : null, [source, fieldAgent, aSite]);
  const siteSectors = useMemo(() => (detail.data?.sectors ?? []).filter((x) => x.status === 'active'), [detail.data]);
  const siteCoops = (detail.data?.cooperatives ?? []).filter((c) => c.status === 'active');
  const otherChef = siteSectors.find((x) => x.id === aSector)?.agents?.find((a) => a.isChef && a.id !== user?.id) ?? null;
  // A site with a single sector: chosen at once.
  useEffect(() => {
    if (!aSector && siteSectors.length === 1) setASector(siteSectors[0]!.id);
  }, [aSector, siteSectors]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    // Sites only matter for agents and site managers; the others keep theirs (as on the phone).
    // A field agent works on the site of his sector only.
    const input = {
      fullName,
      role,
      region,
      siteIds: fieldAgent ? (aSite ? [aSite] : []) : scoped ? [...siteIds] : (user?.siteIds ?? []),
    };
    const coopIds = siteCoops.filter((c) => aCoops.has(c.id)).map((c) => c.id);
    const problem =
      (user ? userInputError(input) : newUserInputError({ ...input, login, password })) ??
      (fieldAgent ? assignmentInputError({ siteId: aSite, secteurId: aSector, isChef: aChef, siteCooperativeIds: coopIds }) : null);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const saved = user ? await source.saveUser(user.id, input) : await source.createUser({ ...input, login, password });
      const done = user
        ? `Compte de ${saved.fullName} enregistré.`
        : `Compte de ${saved.fullName} créé. Donnez-lui son identifiant « ${displayLogin(saved.email)} » et son mot de passe.`;
      if (fieldAgent) {
        try {
          await source.saveAssignment(saved.id, { secteurId: aSector, isChef: aChef, siteCooperativeIds: aChef ? [] : coopIds });
        } catch (e) {
          onSaved(`${done} Mais son secteur et ses coopératives n'ont pas été enregistrés : ${(e as Error).message}`, 'error');
          return;
        }
      }
      onSaved(done);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const changePassword = async () => {
    if (!user) return;
    const problem = passwordError(newPassword);
    if (problem) {
      setPasswordMessage({ kind: 'error', text: problem });
      return;
    }
    setBusy(true);
    setPasswordMessage(null);
    try {
      await source.setUserPassword(user.id, newPassword);
      setNewPassword('');
      setPasswordMessage({
        kind: 'ok',
        text: 'Mot de passe changé. Communiquez-le à la personne.',
      });
    } catch (e) {
      setPasswordMessage({ kind: 'error', text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={user ? `Modifier le compte de ${user.fullName}` : 'Nouveau compte'}
      description={
        user
          ? `Identifiant : ${displayLogin(user.email)}`
          : "Pour un agent sans e-mail, donnez son numéro de téléphone ou un nom court : il s'en servira pour se connecter."
      }
      onClose={onClose}
    >
      <form className="dialog-form" onSubmit={submit} noValidate aria-describedby={error ? ids.error : undefined}>
        <div className="field">
          <label htmlFor={ids.name}>Nom complet</label>
          <input id={ids.name} value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="off" required />
        </div>
        {!user && (
          <>
            <div className="field">
              <label htmlFor={ids.login}>Identifiant de connexion</label>
              <input id={ids.login} value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="off" aria-describedby={ids.loginHelp} required />
              <small id={ids.loginHelp} className="help">
                Téléphone (ex. 07 01 02 03 04), nom court (ex. kouassi.t) ou adresse e-mail.
              </small>
            </div>
            <div className="field">
              <label htmlFor={ids.password}>Mot de passe</label>
              <input
                id={ids.password}
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                minLength={8}
                required
              />
              <small className="help">8 caractères minimum.</small>
            </div>
          </>
        )}
        <div className="field-row">
          <div className="field">
            <label htmlFor={ids.role}>Rôle</label>
            <select id={ids.role} value={role} onChange={(e) => setRole(e.target.value)} disabled={isSelf}>
              {roles.map((r) => (
                <option key={r} value={r}>
                  {roleLabel(r)}
                </option>
              ))}
            </select>
            {isSelf && <small className="help">Vous ne pouvez pas changer votre propre rôle.</small>}
            {role === 'RESPONSABLE_DURABILITE' && <small className="help">Sur le portail : la protection de l’enfant, et la lecture des planteurs et des parcelles.</small>}
            {role === 'UTILISATEUR' && <small className="help">Portail seulement : voit les enquêtes, les planteurs, les parcelles, la protection de l’enfant et les comptes. Ne modifie rien et ne télécharge rien. Ne marche pas sur le téléphone.</small>}
            {role === 'AUDITEUR' && <small className="help">Application mobile seulement : ce rôle n’ouvre pas le portail.</small>}
          </div>
          <div className="field">
            <label htmlFor={ids.region}>Région (facultatif)</label>
            <input id={ids.region} value={region} onChange={(e) => setRegion(e.target.value)} autoComplete="off" />
          </div>
        </div>
        {fieldAgent ? (
          <>
            <div className="field-row">
              <div className="field">
                <label htmlFor={ids.aSite}>Site</label>
                <select
                  id={ids.aSite}
                  value={aSite}
                  onChange={(e) => {
                    setASite(e.target.value);
                    setASector('');
                    setACoops(new Set());
                  }}
                >
                  <option value="">Choisir le site</option>
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor={ids.aSector}>Secteur</label>
                <select id={ids.aSector} value={aSector} onChange={(e) => setASector(e.target.value)} disabled={!aSite || siteSectors.length === 0}>
                  <option value="">{!aSite ? 'Choisir d’abord le site' : detail.loading ? 'Chargement…' : siteSectors.length === 0 ? 'Aucun secteur' : 'Choisir le secteur'}</option>
                  {siteSectors.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.code ? `${x.code} — ${x.name}` : x.name}
                    </option>
                  ))}
                </select>
                {aSite && !detail.loading && siteSectors.length === 0 && (
                  <small className="help">Ce site n'a pas encore de secteur : ajoutez-en un dans Sites, « Gérer ».</small>
                )}
              </div>
            </div>
            {aSector && (
              <fieldset className="field checks">
                <legend>Fonction</legend>
                <label className="check top">
                  <input type="radio" name="fonction" checked={aChef} onChange={() => setAChef(true)} />
                  <span>
                    Agent chef
                    <small className="help block">Toutes les coopératives du site, même celles ajoutées plus tard, et le suivi des agents du secteur.</small>
                  </span>
                </label>
                {aChef && otherChef && <p className="help warn">{otherChef.fullName} est déjà agent chef de ce secteur.</p>}
                <label className="check top">
                  <input type="radio" name="fonction" checked={!aChef} onChange={() => setAChef(false)} />
                  <span>
                    Agent
                    <small className="help block">Seulement les coopératives cochées ; les autres en consultation.</small>
                  </span>
                </label>
              </fieldset>
            )}
            {aSector && !aChef && (
              <fieldset className="field checks">
                <legend>Coopératives de l'agent</legend>
                {siteCoops.length === 0 ? (
                  <p className="muted">Aucune coopérative sur ce site.</p>
                ) : (
                  siteCoops.map((c) => {
                    const others = (c.agents ?? []).filter((a) => !a.isChef && a.id !== user?.id);
                    return (
                      <label key={c.id} className="check top">
                        <input
                          type="checkbox"
                          checked={aCoops.has(c.id)}
                          onChange={(e) =>
                            setACoops((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(c.id);
                              else next.delete(c.id);
                              return next;
                            })
                          }
                        />
                        <span>
                          {c.name}
                          {others.length > 0 && <small className="help block">Déjà : {others.map((a) => a.fullName).join(', ')}</small>}
                        </span>
                      </label>
                    );
                  })
                )}
              </fieldset>
            )}
          </>
        ) : scoped ? (
          <fieldset className="field checks">
            <legend>Sites de travail</legend>
            <small className="help">La personne voit et partage les planteurs, parcelles et enquêtes de ces sites avec les autres agents du même site.</small>
            {sites.length === 0 ? (
              <p className="muted">Aucun site dans la coopérative.</p>
            ) : (
              sites.map((s) => (
                <label key={s.id} className="check">
                  <input
                    type="checkbox"
                    checked={siteIds.has(s.id)}
                    onChange={(e) =>
                      setSiteIds((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(s.id);
                        else next.delete(s.id);
                        return next;
                      })
                    }
                  />
                  {s.name}
                </label>
              ))
            )}
          </fieldset>
        ) : (
          <p className="help">Ce rôle voit les données de toute la coopérative : pas de site à choisir.</p>
        )}
        {error && (
          <p id={ids.error} className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="button ghost" onClick={onClose}>
            Annuler
          </button>
          <button type="submit" className="button" disabled={busy}>
            {user ? 'Enregistrer' : 'Créer le compte'}
          </button>
        </div>
      </form>

      {user && (
        <section className="dialog-section" aria-labelledby={`${ids.newPassword}-t`}>
          <h3 id={`${ids.newPassword}-t`}>
            <KeyRound className="icon" aria-hidden="true" /> Nouveau mot de passe
          </h3>
          <p className="help">Pour une personne qui a oublié le sien : les agents avec un identifiant ne reçoivent pas d'e-mail.</p>
          <div className="inline-form">
            <div className="field">
              <label htmlFor={ids.newPassword} className="sr-only">
                Nouveau mot de passe
              </label>
              <input
                id={ids.newPassword}
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
                placeholder="8 caractères minimum"
              />
            </div>
            <button type="button" className="button ghost" onClick={changePassword} disabled={busy || newPassword.length === 0}>
              Changer le mot de passe
            </button>
          </div>
          {passwordMessage && (
            <p className={passwordMessage.kind === 'error' ? 'form-error' : 'form-ok'} role={passwordMessage.kind === 'error' ? 'alert' : 'status'}>
              {passwordMessage.text}
            </p>
          )}
        </section>
      )}
    </Dialog>
  );
}
