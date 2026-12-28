import { createContext, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { cached, useAsync, usePortal } from '../data/portal';
import type { CampaignRef, PortalProfile, Scope, SiteRef } from '../domain/types';
import { PROFILE_LABELS } from '../domain/types';
import { formatDate, formatDateTime } from '../lib/format';
import { mayAdminister, mayProtect, mayReadField, protectionOnly } from '../security/sensitiveKeys';
import { readScope, scopeQuery } from './urlState';
import { CalendarRange, FileBarChart, GraduationCap, History, Inbox, LayoutDashboard, LogOut, Map as MapIcon, MapPin, Menu as MenuIcon, ShieldCheck, Smartphone, UserCheck, UserCog, Users } from 'lucide-react';
import logo from '../assets/scpb-logo.png';

type ScopeState = { scope: Scope; sites: SiteRef[]; campaigns: CampaignRef[]; /** Reloads sites and campaigns after an administration change. */ refresh: () => void };
const ScopeContext = createContext<ScopeState | null>(null);

export function useScope(): ScopeState {
  const ctx = useContext(ScopeContext);
  if (!ctx) throw new Error('Shell manquant');
  return ctx;
}

/** Navigation: five groups at most; an entry exists only when its page exists for this profile. */
function navGroups(profile: PortalProfile) {
  const protection = {
    title: 'Durabilité',
    links: [
      { to: '/protection', label: 'Protection de l’enfant', end: false, icon: ShieldCheck },
      { to: '/identites-a-verifier', label: 'Identités à vérifier', end: true, icon: UserCheck },
    ],
  };
  const planters = { to: '/planteurs', label: 'Planteurs', end: false, icon: Users };
  const mapping = { to: '/cartographie', label: 'Cartographie GPS', end: false, icon: MapIcon };
  if (mayProtect(profile) && !mayAdminister(profile)) return [protection, ...(mayReadField(profile) ? [{ title: 'Terrain', links: [planters, mapping] }] : [])];
  const home = { title: 'Pilotage', links: [{ to: '/', label: 'Accueil', end: true, icon: LayoutDashboard }] };
  if (mayReadField(profile) && !mayAdminister(profile)) return [home, { title: 'Terrain', links: [planters, mapping] }];
  return [
    home,
    {
      title: 'Enquêtes',
      links: [
        { to: '/reponses', label: 'Enquêtes reçues', end: false, icon: Inbox },
        ...(mayAdminister(profile) ? [planters] : []),
      ],
    },
    ...(mayProtect(profile) ? [protection] : []),
    ...(mayAdminister(profile)
      ? [
          {
            title: 'Terrain',
            links: [
              { to: '/sites', label: 'Sites', end: false, icon: MapPin },
              mapping,
              { to: '/formations', label: 'Formations', end: false, icon: GraduationCap },
            ],
          },
          {
            title: 'Administration',
            links: [
              { to: '/comptes', label: 'Comptes', end: false, icon: UserCog },
              { to: '/appareils', label: 'Appareils', end: false, icon: Smartphone },
              { to: '/campagnes', label: 'Campagnes', end: false, icon: CalendarRange },
              { to: '/journal', label: 'Journal des opérations', end: false, icon: History },
              { to: '/rapports', label: 'Rapports', end: false, icon: FileBarChart },
            ],
          },
        ]
      : []),
  ];
}

export function Shell() {
  const { source, session, signOut } = usePortal();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();
  const mainRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  // Server rule: the Référent protection reads neither sites nor campaigns; Durabilité et
  // traçabilité and Utilisateur read them for the planters and the plots, but not the dashboard.
  const limited = !!session && protectionOnly(session.profile);
  const fieldOnly = !!session && mayReadField(session.profile) && !mayAdminister(session.profile);
  const fieldScope = () => cached('field-scope', () => source.fieldScope());
  const sites = useAsync(
    () => (limited ? Promise.resolve([]) : fieldOnly ? fieldScope().then((s) => s.sites) : cached('sites', () => source.listSites())),
    [source, limited, fieldOnly]
  );
  const campaigns = useAsync(
    () => (limited ? Promise.resolve([]) : fieldOnly ? fieldScope().then((s) => s.campaigns) : cached('campaigns', () => source.listCampaigns())),
    [source, limited, fieldOnly]
  );
  const scope = readScope(params);

  // Defaults: the active campaign; a single permitted site is selected directly.
  useEffect(() => {
    if (!sites.data || !campaigns.data) return;
    const next = new URLSearchParams(params);
    let changed = false;
    if (!scope.campaignId) {
      const active = campaigns.data.find((c) => c.status === 'active') ?? campaigns.data[0];
      if (active) {
        next.set('campagne', active.id);
        changed = true;
      }
    }
    if (!scope.siteId && sites.data.length === 1) {
      next.set('site', sites.data[0].id);
      changed = true;
    }
    if (scope.siteId && !sites.data.some((s) => s.id === scope.siteId)) {
      next.delete('site');
      changed = true;
    }
    if (changed) setParams(next, { replace: true });
  }, [sites.data, campaigns.data, scope.campaignId, scope.siteId, params, setParams]);

  useEffect(() => setMenuOpen(false), [location.pathname]);

  // Small screens: opening the menu moves focus into it; Échap closes it and returns to the button.
  useEffect(() => {
    if (!menuOpen) return;
    // Wait one frame: the panel must be visible before it can take the focus.
    const frame = requestAnimationFrame(() => document.getElementById(menuId)?.querySelector<HTMLElement>('.nav-link')?.focus());
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setMenuOpen(false);
      menuButtonRef.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen, menuId]);

  const freshness = useAsync(
    () => (scope.campaignId && !limited && !fieldOnly ? cached(`dash:${scope.siteId}:${scope.campaignId}`, () => source.dashboard(scope)) : Promise.resolve(null)),
    [source, scope.siteId, scope.campaignId, limited, fieldOnly]
  );

  const value = useMemo(
    () => ({
      scope,
      sites: sites.data ?? [],
      campaigns: campaigns.data ?? [],
      refresh: () => {
        sites.reload();
        campaigns.reload();
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scope.siteId, scope.campaignId, sites.data, campaigns.data]
  );

  if (!session) return null;
  const setScopeParam = (key: 'site' | 'campagne', id: string) => {
    const next = new URLSearchParams(params);
    if (id) next.set(key, id);
    else next.delete(key);
    next.delete('page');
    setParams(next);
  };
  const query = scopeQuery(scope);
  const demo = source.kind === 'demo';
  const campaign = campaigns.data?.find((c) => c.id === scope.campaignId);
  // Child protection does not use the site and campaign of the header: it stays open without them.
  // Its cases stay open over several campaigns: a campaign chosen here must never hide them.
  const ownFilters = /^\/(protection|identites-a-verifier)/.test(location.pathname);
  const scopeError = ownFilters && fieldOnly ? null : (sites.error ?? campaigns.error);

  return (
    <ScopeContext.Provider value={value}>
      <a className="skip-link" href="#contenu" onClick={() => mainRef.current?.focus()}>
        Aller au contenu
      </a>
      <div className="layout">
        <nav id={menuId} className={`sidebar${menuOpen ? ' open' : ''}`} aria-label="Navigation principale">
          <NavLink to={`/${query}`} className="brand" aria-label="SCPB Survey, accueil">
            <span className="brand-logo" aria-hidden="true">
              <img src={logo} alt="" />
            </span>
            <span>
              <b>SCPB Survey</b>
              <small>Administration</small>
            </span>
          </NavLink>
          {navGroups(session.profile).map((group) => (
            <div className="nav-group" key={group.title}>
              <h2>{group.title}</h2>
              <ul>
                {group.links.map((link) => (
                  <li key={link.to}>
                    <NavLink className="nav-link" to={`${link.to}${query}`} end={link.end}>
                      <link.icon className="icon" aria-hidden="true" />
                      {link.label}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <div className="me">
            <div className="me-row">
              <span className="avatar" aria-hidden="true">
                {initials(session.fullName)}
              </span>
              <span>
                <b>{session.fullName}</b>
                <small>{PROFILE_LABELS[session.profile]}</small>
              </span>
            </div>
            <button
              type="button"
              className="signout"
              onClick={async () => {
                await signOut();
                navigate('/connexion', { replace: true });
              }}
            >
              <LogOut className="icon" aria-hidden="true" />
              Se déconnecter
            </button>
          </div>
        </nav>
        <div>
          <header className="context">
            <button
              type="button"
              ref={menuButtonRef}
              className="button ghost menu-button"
              aria-expanded={menuOpen}
              aria-controls={menuId}
              onClick={() => setMenuOpen((o) => !o)}
            >
              <MenuIcon className="icon" aria-hidden="true" />
              Menu
            </button>
            <span className="context-brand" aria-hidden="true">
              <img src={logo} alt="" />
              SCPB Survey
            </span>
            {!limited && !ownFilters && (
              <>
                <div className="scope">
                  <label>
                    Site
                    <select value={scope.siteId ?? ''} onChange={(e) => setScopeParam('site', e.target.value)}>
                      {(sites.data?.length ?? 0) > 1 && <option value="">Tous mes sites</option>}
                      {sites.data?.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Campagne
                    <select value={scope.campaignId ?? ''} onChange={(e) => setScopeParam('campagne', e.target.value)}>
                      {campaigns.data?.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                          {c.status === 'closed' ? ' (clôturée)' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <p className="freshness" aria-live="polite">
                  {campaign && <span className="period">Du {formatDate(campaign.startsOn)} au {formatDate(campaign.endsOn)}</span>}
                  {!fieldOnly && (
                    <span>
                      {freshness.data?.lastReceivedAt
                        ? `Dernière réception : ${formatDateTime(freshness.data.lastReceivedAt)} (heure du Cameroun)`
                        : freshness.loading
                          ? 'Chargement…'
                          : 'Aucune enquête reçue'}
                    </span>
                  )}
                </p>
              </>
            )}
            {demo && (
              <span className="demo-pill" role="note">
                <span className="long">Démonstration, données fictives</span>
                <span className="short" aria-hidden="true">
                  Démo
                </span>
              </span>
            )}
          </header>
          <main id="contenu" ref={mainRef} tabIndex={-1}>
            {scopeError ? (
              <div className="page">
                <div className="notice error" role="alert">
                  {scopeError.message}
                </div>
              </div>
            ) : (
              <Outlet />
            )}
          </main>
        </div>
      </div>
    </ScopeContext.Provider>
  );
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
}
