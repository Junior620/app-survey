/** Server roles (profiles.role) and the profiles the portal knows. */
export type ServerRole =
  | 'ADMIN'
  | 'RESPONSABLE_DURABILITE'
  | 'REFERENT_PROTECTION'
  | 'AGENT_TERRAIN'
  | 'RESPONSABLE_SITE'
  | 'AUDITEUR'
  | 'UTILISATEUR';

/**
 * The web portal: the administrator sees everything; « Durabilité et traçabilité »
 * (RESPONSABLE_DURABILITE) sees child protection (migration 024) and reads the planters and the
 * plots (migration 028); the Référent protection sees child protection only.
 * « Utilisateur » (UTILISATEUR, migration 031) sees the planters, the plots, the surveys, the child protection files and the accounts, and changes nothing.
 * Every other role is refused (server and client).
 */
export const PORTAL_ROLES: readonly ServerRole[] = ['ADMIN', 'RESPONSABLE_DURABILITE', 'REFERENT_PROTECTION', 'UTILISATEUR'];
export const PORTAL_REFUSED_MESSAGE = 'Le portail web est réservé aux administrateurs, au profil Durabilité et traçabilité, à l’équipe de protection de l’enfant et aux utilisateurs en lecture seule.';

export function hasPortalAccess(role: string | null | undefined): boolean {
  return (PORTAL_ROLES as readonly string[]).includes(role ?? '');
}

export type PortalProfile = 'admin' | 'durabilite' | 'protection' | 'utilisateur' | 'agent' | 'auditeur';

export function portalProfileOf(role: string | null | undefined): PortalProfile | null {
  switch (role) {
    case 'ADMIN':
      return 'admin';
    case 'RESPONSABLE_DURABILITE':
      return 'durabilite';
    case 'REFERENT_PROTECTION':
      return 'protection';
    case 'AGENT_TERRAIN':
    case 'RESPONSABLE_SITE':
      return 'agent';
    case 'UTILISATEUR':
      return 'utilisateur';
    case 'AUDITEUR':
      return 'auditeur';
    default:
      return null;
  }
}

export const PROFILE_LABELS: Record<PortalProfile, string> = {
  admin: 'Administrateur',
  durabilite: 'Durabilité et traçabilité',
  protection: 'Référent protection',
  utilisateur: 'Utilisateur',
  agent: 'Agent terrain',
  auditeur: 'Visiteur',
};

export type ResponseStatus = 'submitted' | 'in_progress' | 'draft';

export const STATUS_LABELS: Record<string, string> = {
  submitted: 'Finalisée',
  in_progress: 'En cours',
  draft: 'Brouillon',
};

export type SiteRef = { id: string; code: string; name: string };
export type CampaignRef = { id: string; name: string; startsOn: string; endsOn: string; status: 'active' | 'closed' };

export type Session = {
  userId: string;
  fullName: string;
  role: ServerRole;
  profile: PortalProfile;
};

/** One received survey response, as the list shows it (already masked by the server). */
export type ResponseRow = {
  id: string;
  siteId: string | null;
  siteName: string;
  campaignId: string | null;
  templateKey: string;
  templateVersion: string;
  status: string;
  targetId: string | null;
  /** Planter code (e.g. C-0001). Never a phone or an ID number. */
  planterCode: string | null;
  /** Null when the role may not see names (auditor). */
  planterName: string | null;
  agentName: string | null;
  receivedAt: string;
};

/** Active site (null = every site the account may see) and campaign. Lives in the URL as opaque ids. */
export type Scope = { siteId: string | null; campaignId: string | null };

export type StatusFilter = 'finalisee' | 'en_cours' | 'toutes';

export type ResponseFilters = {
  status: StatusFilter;
  /** Questionnaire id (template_key), or null for all. */
  questionnaire: string | null;
  /** Only in-progress responses received more than this many days ago. */
  olderThanDays: number | null;
};

export const DEFAULT_FILTERS: ResponseFilters = { status: 'toutes', questionnaire: null, olderThanDays: null };

export type Coverage = {
  /** Null when no target list exists for the scope (« Cible non renseignée »). */
  targetCount: number | null;
  covered: number | null;
  remaining: number | null;
  rate: number | null;
  finalized: number;
  inProgress: number;
};

export type SiteBar = {
  siteId: string;
  siteName: string;
  targetCount: number | null;
  covered: number | null;
  finalized: number;
};

export type SeriesPoint = { day: string; cumulative: number };

export type VersionCount = { templateKey: string; templateVersion: string; count: number };

export type DashboardData = {
  coverage: Coverage;
  series: SeriesPoint[];
  bySite: SiteBar[];
  versions: VersionCount[];
  staleInProgress: number;
  lastReceivedAt: string | null;
};

export type ResponsePage = { rows: ResponseRow[]; total: number };

export type ResponseDetail = {
  row: ResponseRow;
  payload: Record<string, unknown>;
  /** Categories the server removed for this role (e.g. « telephone », « enfant »). */
  maskedCategories: string[];
};

export type TargetCandidate = { id: string; code: string; name: string; targeted: boolean };
