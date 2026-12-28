import { useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { usePortal } from '../../data/portal';
import logo from '../../assets/scpb-logo.png';

/** One fictional account per kind of access. */
const DEMO_ACCOUNTS: ReadonlyArray<readonly [string, string]> = import.meta.env.DEV
  ? [
      ['admin@demo.test', 'Administrateur (fictif)'],
      ['durabilite@demo.test', 'Durabilité et traçabilité (fictif)'],
      ['utilisateur@demo.test', 'Utilisateur (fictif)'],
    ]
  : [];

export function LoginPage() {
  const { source, signIn } = usePortal();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const demo = source.kind === 'demo';
  const from = (location.state as { from?: string } | null)?.from ?? '/';

  const submit = async (event: FormEvent, account?: string) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await signIn(account ?? email, password);
      navigate(from.startsWith('/connexion') ? '/' : from, { replace: true });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <aside className="login-side">
        <div>
          <span className="brand-logo" aria-hidden="true">
            <img src={logo} alt="" />
          </span>
          <h1>SCPB Survey</h1>
          <p>Suivi des enquêtes de terrain auprès des planteurs de cacao : avancement des campagnes, enquêtes reçues, parcelles cartographiées.</p>
        </div>
        <small>Portail réservé aux administrateurs, au profil Durabilité et traçabilité, à l’équipe de protection de l’enfant et aux utilisateurs en lecture seule</small>
      </aside>
      <main className="login-main">
        <div className="login-form">
          <h2>Connexion</h2>
          {demo ? (
            <>
              <p className="notice warning" style={{ margin: 0 }}>
                Mode Démonstration : comptes fictifs, aucune donnée réelle.
              </p>
              {DEMO_ACCOUNTS.map(([address, label]) => (
                <button key={address} type="button" className="button" disabled={busy} onClick={(e) => submit(e, address)}>
                  {label}
                </button>
              ))}
            </>
          ) : (
            <form onSubmit={submit} noValidate style={{ display: 'grid', gap: 20 }}>
              <div className="field">
                <label htmlFor="email">Adresse e-mail ou identifiant</label>
                <input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="password">Mot de passe</label>
                <input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
              <button className="button" type="submit" disabled={busy || !email || !password}>
                {busy ? 'Connexion…' : 'Se connecter'}
              </button>
            </form>
          )}
          {error && (
            <p className="notice error" role="alert" style={{ margin: 0 }}>
              {error}
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
