import { useId, useMemo, useState, type FormEvent } from 'react';
import { KeyRound, Search, UserPlus } from 'lucide-react';
import { useScope } from '../../app/Shell';
import { Dialog } from '../../components/Dialog';
import { usePortal, useAsync } from '../../data/portal';
import {
  ASSIGNABLE_ROLES,
  displayLogin,
  matchesUser,
  newUserInputError,
  passwordError,
  roleLabel,
  roleUsesSites,
  userInputError,
  type AdminUser,
} from '../../domain/admin';
import type { SiteRef } from '../../domain/types';
import { formatNumber } from '../../lib/format';

type RoleTab = 'tous' | 'AGENT_TERRAIN' | 'RESPONSABLE_DURABILITE' | 'AUDITEUR' | 'ADMIN';
const TABS: Array<{ value: RoleTab; label: string }> = [
  { value: 'tous', label: 'Tous' },
  { value: 'AGENT_TERRAIN', label: 'Agents terrain' },
  { value: 'RESPONSABLE_DURABILITE', label: 'Durabilité' },
  { value: 'AUDITEUR', label: 'Auditeurs' },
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
  const { sites } = useScope();
  const users = useAsync(() => source.listUsers(), [source]);
  const [tab, setTab] = useState<RoleTab>('tous');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<AdminUser | 'new' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const searchId = useId();

  const all = useMemo(() => users.data ?? [], [users.data]);
  const shown = all.filter((u) => (tab === 'tous' || u.role === tab) && matchesUser(u, search));
  const siteName = (id: string) => sites.find((s) => s.id === id)?.name ?? id;

  const onSaved = (text: string) => {
    setEditing(null);
    setMessage(text);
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
          <button type="button" className="button" onClick={() => setEditing('new')}>
            <UserPlus className="icon" aria-hidden="true" />
            Nouveau compte
          </button>
        </div>

        {message && (
          <div className="notice ok" role="status">
            <span>{message}</span>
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
                    <th scope="col">Sites</th>
                    <th scope="col">Région</th>
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {!users.data && (
                    <tr>
                      <td colSpan={6} className="empty">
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
                        {roleUsesSites(u.role) ? (
                          u.siteIds.length > 0 ? (
                            u.siteIds.map(siteName).join(', ')
                          ) : (
                            <span className="badge wait">Aucun site</span>
                          )
                        ) : (
                          <span className="muted">Toute la coopérative</span>
                        )}
                      </td>
                      <td>{u.region ?? <span className="muted">—</span>}</td>
                      <td className="actions">
                        <button type="button" className="button ghost small" onClick={() => setEditing(u)} aria-label={`Modifier le compte de ${u.fullName}`}>
                          Modifier
                        </button>
                      </td>
                    </tr>
                  ))}
                  {users.data && shown.length === 0 && (
                    <tr>
                      <td colSpan={6} className="empty">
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
  onSaved: (message: string) => void;
}) {
  const { source } = usePortal();
  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState(user?.role ?? 'AGENT_TERRAIN');
  const [region, setRegion] = useState(user?.region ?? '');
  const [siteIds, setSiteIds] = useState<Set<string>>(new Set(user?.siteIds ?? []));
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
    newPassword: useId(),
    error: useId(),
  };

  const roles = ASSIGNABLE_ROLES.includes(role as never) ? ASSIGNABLE_ROLES : [role, ...ASSIGNABLE_ROLES];
  const scoped = roleUsesSites(role);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    // Sites only matter for agents and site managers; the others keep theirs (as on the phone).
    const input = {
      fullName,
      role,
      region,
      siteIds: scoped ? [...siteIds] : (user?.siteIds ?? []),
    };
    const problem = user ? userInputError(input) : newUserInputError({ ...input, login, password });
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (user) {
        const saved = await source.saveUser(user.id, input);
        onSaved(`Compte de ${saved.fullName} enregistré.`);
      } else {
        const created = await source.createUser({ ...input, login, password });
        onSaved(`Compte de ${created.fullName} créé. Donnez-lui son identifiant « ${displayLogin(created.email)} » et son mot de passe.`);
      }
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
          </div>
          <div className="field">
            <label htmlFor={ids.region}>Région (facultatif)</label>
            <input id={ids.region} value={region} onChange={(e) => setRegion(e.target.value)} autoComplete="off" />
          </div>
        </div>
        {scoped ? (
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
