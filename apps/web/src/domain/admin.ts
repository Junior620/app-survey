/**
 * Administration (lot 1): accounts, campaigns, activity log, reports.
 * Pure rules, no network. They repeat the mobile app's (apps/mobile: adminUsers.ts,
 * loginIdentifier.ts, survey/campaigns.ts, activityLabels.ts) so both tools say the same
 * thing; the server functions of migration 021 enforce them again.
 */
import type { CampaignRef, ResponseRow } from './types';
import { doualaDay } from '../lib/format';

// --- Accounts -----------------------------------------------------------------------------

export type ManagedRole = 'AGENT_TERRAIN' | 'RESPONSABLE_SITE' | 'RESPONSABLE_DURABILITE' | 'AUDITEUR' | 'UTILISATEUR' | 'ADMIN';

/** Roles an administrator gives: the mobile list (ADMIN_MANAGED_ROLES) plus UTILISATEUR, for the portal only. */
export const ASSIGNABLE_ROLES: ManagedRole[] = ['AGENT_TERRAIN', 'RESPONSABLE_DURABILITE', 'AUDITEUR', 'UTILISATEUR', 'ADMIN'];

export const ROLE_LABELS: Record<string, string> = {
  AGENT_TERRAIN: 'Agent terrain',
  RESPONSABLE_SITE: 'Responsable de site',
  RESPONSABLE_DURABILITE: 'Durabilité et traçabilité',
  REFERENT_PROTECTION: 'Référent protection',
  ADMIN: 'Administrateur',
  // The code stays AUDITEUR in the database; only the name on screen changed (28/12/2026).
  AUDITEUR: 'Visiteur',
  UTILISATEUR: 'Utilisateur',
};

export const roleLabel = (role: string | null | undefined) => (role && ROLE_LABELS[role]) || 'Rôle non défini';

/** Agents and site managers work on their sites only: the others see the whole cooperative. */
export const roleUsesSites = (role: string) => role === 'AGENT_TERRAIN' || role === 'RESPONSABLE_SITE';

export type AdminUser = {
  id: string;
  email: string;
  fullName: string;
  role: string;
  region: string | null;
  siteIds: string[];
  /** Field agents (migration 025): sector, chef or cooperatives; null when not assigned yet. */
  assignment?: UserAssignment | null;
  createdAt: string;
};

// --- Field agents: sector and cooperatives (migration 025) ---------------------------------

export type UserAssignment = {
  siteId: string;
  siteName: string | null;
  secteurId: string;
  secteurName: string | null;
  /** Agent chef: every cooperative of the site (also those added later) and the team follow-up. */
  isChef: boolean;
  /** Cooperatives he works on (all active ones of the site for a chef). */
  cooperatives: Array<{ id: string; name: string }>;
};

export type AssignmentInput = { secteurId: string; isChef: boolean; siteCooperativeIds: string[] };

/** Same checks as agent_assignment_save, in the order of the form. */
export function assignmentInputError(input: { siteId: string; secteurId: string; isChef: boolean; siteCooperativeIds: string[] }): string | null {
  if (!input.siteId) return 'Choisissez le site de l’agent.';
  if (!input.secteurId) return 'Choisissez le secteur de l’agent.';
  if (!input.isChef && input.siteCooperativeIds.length === 0) return 'Cochez au moins une coopérative, ou choisissez « Agent chef ».';
  return null;
}

/** « Secteur 1 · Agent chef » or « Secteur 1 · Coop A, Coop B ». */
export function assignmentLabel(a: UserAssignment): string {
  const who = a.isChef ? 'Agent chef' : a.cooperatives.map((c) => c.name).join(', ') || 'Aucune coopérative';
  return `${a.secteurName || 'Secteur'} · ${who}`;
}

export type UserInput = { fullName: string; role: string; region: string; siteIds: string[] };
export type NewUserInput = UserInput & { login: string; password: string };

/** Identifier accounts (agents without e-mail) live on this reserved domain, never mailed. */
export const LOGIN_ID_DOMAIN = 'agent.scpb.invalid';
const NAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const PHONE_CHARS = /^\+?[\d\s.\-()]+$/;

function normalizePhone(raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (raw.trim().startsWith('+') || digits.startsWith('00')) {
    digits = digits.replace(/^00/, '');
    if (digits.startsWith('225') && digits.length === 13) digits = digits.slice(3);
  }
  return digits;
}

/** What to give Supabase for what was typed: a real e-mail as is, anything else as an identifier. */
export function resolveLoginEmail(input: string): { ok: true; email: string } | { ok: false; message: string } {
  const raw = input.trim();
  if (!raw) return { ok: false, message: 'Indiquez un identifiant.' };
  if (raw.includes('@')) {
    const email = raw.toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, message: 'Adresse e-mail invalide.' };
    return { ok: true, email };
  }
  if (PHONE_CHARS.test(raw) && /\d/.test(raw)) {
    const digits = normalizePhone(raw);
    if (digits.length < 8 || digits.length > 15) return { ok: false, message: 'Numéro de téléphone incomplet.' };
    return { ok: true, email: `${digits}@${LOGIN_ID_DOMAIN}` };
  }
  const name = raw.toLowerCase().replace(/\s+/g, '');
  if (!NAME_PATTERN.test(name)) {
    return { ok: false, message: 'Identifiant : 3 à 32 caractères, lettres sans accent, chiffres, point, tiret ou tiret bas.' };
  }
  return { ok: true, email: `${name}@${LOGIN_ID_DOMAIN}` };
}

/** The identifier for identifier accounts, else the e-mail. */
export function displayLogin(email: string | null | undefined): string {
  if (!email) return '';
  const suffix = `@${LOGIN_ID_DOMAIN}`;
  return email.toLowerCase().endsWith(suffix) ? email.slice(0, email.length - suffix.length) : email;
}

export function userInputError(input: UserInput): string | null {
  if (!input.fullName.trim()) return 'Indiquez un nom.';
  if (!(input.role in ROLE_LABELS) || input.role === 'REFERENT_PROTECTION') return 'Rôle non autorisé.';
  return null;
}

/** Checked in the order of the form: name, identifier, password, role. */
export function newUserInputError(input: NewUserInput): string | null {
  if (!input.fullName.trim()) return 'Indiquez un nom.';
  const login = resolveLoginEmail(input.login);
  if (!login.ok) return login.message;
  if (input.password.length < 8) return 'Mot de passe : 8 caractères minimum.';
  return userInputError(input);
}

export function passwordError(password: string): string | null {
  return password.length < 8 ? 'Mot de passe : 8 caractères minimum.' : null;
}

/** Search on the name and the identifier, accents ignored. */
export function matchesUser(user: AdminUser, search: string): boolean {
  const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const q = fold(search.trim());
  if (!q) return true;
  const assignment = user.assignment ? `${user.assignment.secteurName ?? ''} ${user.assignment.cooperatives.map((c) => c.name).join(' ')}` : '';
  return fold(`${user.fullName} ${displayLogin(user.email)} ${user.region ?? ''} ${assignment}`).includes(q);
}

// --- Campaigns ----------------------------------------------------------------------------

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function campaignInputError(input: { name: string; startsOn: string; endsOn: string }): string | null {
  if (!input.name.trim()) return 'Indiquez le nom de la campagne.';
  if (!DATE.test(input.startsOn) || !DATE.test(input.endsOn)) return 'Dates au format AAAA-MM-JJ.';
  if (Number.isNaN(new Date(input.startsOn).getTime()) || Number.isNaN(new Date(input.endsOn).getTime())) return 'Date invalide.';
  if (input.endsOn < input.startsOn) return 'La date de fin doit suivre la date de début.';
  return null;
}

/** The campaign the phones use today: open, covering the day, the latest started. */
export function activeCampaign(campaigns: CampaignRef[], day: string): CampaignRef | null {
  let best: CampaignRef | null = null;
  for (const c of campaigns) {
    if (c.status !== 'active' || day < c.startsOn || day > c.endsOn) continue;
    if (!best || c.startsOn > best.startsOn) best = c;
  }
  return best;
}

/** Campaigns that would also cover part of the new dates: the phones would then pick the latest. */
export function overlappingCampaigns(campaigns: CampaignRef[], startsOn: string, endsOn: string): CampaignRef[] {
  return campaigns.filter((c) => c.status === 'active' && c.startsOn <= endsOn && startsOn <= c.endsOn);
}

// --- Activity log -------------------------------------------------------------------------

export type ActivityLine = {
  id: string;
  accountId: string;
  agentName: string;
  entityType: string;
  entityId: string;
  operation: string;
  summary: string;
  occurredAt: string;
};

const ENTITY: Record<string, { one: string; feminine?: boolean }> = {
  site: { one: 'Site' },
  site_cooperative: { one: 'Coopérative du site', feminine: true },
  secteur: { one: 'Secteur' },
  village: { one: 'Village' },
  planteur: { one: 'Planteur' },
  parcelle: { one: 'Parcelle', feminine: true },
  formation: { one: 'Formation', feminine: true },
  seance: { one: 'Séance', feminine: true },
  participation: { one: 'Présence à une séance', feminine: true },
  mission: { one: 'Mission', feminine: true },
  survey_response: { one: 'Enquête', feminine: true },
  survey_consent: { one: 'Consentement' },
  questionnaire: { one: 'Questionnaire' },
  questionnaire_version: { one: 'Version de questionnaire', feminine: true },
  questionnaire_assignment: { one: 'Attribution de questionnaire', feminine: true },
  attachment: { one: 'Photo ou fichier' },
  geometry_version: { one: 'Relevé GPS de parcelle' },
  campaign: { one: 'Campagne', feminine: true },
  map_feature: { one: 'Infrastructure', feminine: true },
  mapping_settings: { one: 'Réglages de cartographie' },
};

const VERB: Record<string, [string, string]> = {
  create: ['créé', 'créée'],
  update: ['modifié', 'modifiée'],
  delete: ['supprimé', 'supprimée'],
  archive: ['archivé', 'archivée'],
};

/** « Planteur créé », « Enquête modifiée »… (same wording as the phone's journal). */
export function activityAction(entityType: string, operation: string): string {
  const entity = ENTITY[entityType];
  const verb = VERB[operation];
  if (!entity) return `${entityType} — ${verb?.[0] ?? operation}`;
  if (entityType === 'survey_response' && operation === 'create') return 'Enquête commencée';
  if (entityType === 'geometry_version' && operation === 'create') return 'Parcelle cartographiée (GPS)';
  if (!verb) return `${entity.one} — ${operation}`;
  return `${entity.one} ${entity.feminine ? verb[1] : verb[0]}`;
}

/** Kinds of record present in the lines, for the filter, in the label order. */
export function activityKinds(lines: ActivityLine[]): { value: string; label: string }[] {
  const seen = [...new Set(lines.map((l) => l.entityType))];
  return seen
    .map((value) => ({ value, label: ENTITY[value]?.one ?? value }))
    .sort((a, b) => a.label.localeCompare(b.label, 'fr'));
}

/** Lines grouped by Douala day (UTC+1), newest first. */
export function activityByDay(lines: ActivityLine[]): { day: string; lines: ActivityLine[] }[] {
  const groups = new Map<string, ActivityLine[]>();
  for (const line of [...lines].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))) {
    const day = doualaDay(line.occurredAt);
    groups.set(day, [...(groups.get(day) ?? []), line]);
  }
  return [...groups].map(([day, ls]) => ({ day, lines: ls }));
}

// --- Reports ------------------------------------------------------------------------------

export type CooperativeReport = { sitesActive: number; agents: number; responses: number; questionnairesPublished: number };

export type ReportLine = { siteName: string; templateKey: string; finalized: number; inProgress: number; total: number };

/** Responses of the scope counted by site and questionnaire (submitted = finalized). */
export function reportLines(rows: ReadonlyArray<Pick<ResponseRow, 'siteName' | 'templateKey' | 'status'>>): ReportLine[] {
  const map = new Map<string, ReportLine>();
  for (const r of rows) {
    const key = `${r.siteName}\u0000${r.templateKey}`;
    const line = map.get(key) ?? { siteName: r.siteName, templateKey: r.templateKey, finalized: 0, inProgress: 0, total: 0 };
    line.total += 1;
    if (r.status === 'submitted') line.finalized += 1;
    else line.inProgress += 1;
    map.set(key, line);
  }
  return [...map.values()].sort((a, b) => a.siteName.localeCompare(b.siteName, 'fr') || a.templateKey.localeCompare(b.templateKey));
}
