import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { UserProfile, UserRole } from '@appsurvey/shared';
import { isRealSupabaseClient } from '@appsurvey/shared';
import { supabaseClient } from '../services/authService';
import {
  getSupabaseAnonKey,
  getSupabaseUrl,
  isSupabaseConfigured,
} from '../services/supabaseConfig';
import { DEFAULT_COOPERATIVE_ID } from './syncConstants';
import { parseFieldTeam, saveFieldTeam } from './siteAccess';
import type { FieldAssignment } from './siteAccessRules';
import { isLoginIdEmail, resolveLoginEmail } from '../services/loginIdentifier';

export const ADMIN_MANAGED_ROLES: UserRole[] = [
  'AGENT_TERRAIN',
  'RESPONSABLE_DURABILITE',
  'AUDITEUR',
  'ADMIN',
];

export type CreateUserInput = {
  /** Identifier (phone number, short name) or real e-mail. */
  login: string;
  password: string;
  fullName: string;
  role: UserRole;
  region?: string | null;
};

export type UpdateUserInput = {
  fullName: string;
  role: UserRole;
  region?: string | null;
};

function mapProfileRow(row: Record<string, unknown>): UserProfile {
  return {
    id: String(row.id),
    email: String(row.email || ''),
    fullName: String(row.full_name || row.email || 'Utilisateur'),
    role: String(row.role) as UserRole,
    cooperativeId: row.cooperative_id == null ? undefined : String(row.cooperative_id),
    region: row.region == null ? undefined : String(row.region),
    avatarUrl: row.avatar_url == null ? undefined : String(row.avatar_url),
    createdAt: String(row.created_at || new Date().toISOString()),
    updatedAt: String(row.updated_at || new Date().toISOString()),
  };
}

function requireClient(): SupabaseClient {
  if (!isSupabaseConfigured() || !isRealSupabaseClient(supabaseClient)) {
    throw new Error(
      'Serveur non configuré. Impossible de gérer les utilisateurs hors ligne.'
    );
  }
  // Shared package + app may resolve distinct SupabaseClient type identities.
  return supabaseClient as unknown as SupabaseClient;
}

/** Ephemeral client so signUp does not replace the admin session. */
function createEphemeralAuthClient() {
  const url = getSupabaseUrl();
  const anonKey = getSupabaseAnonKey();
  if (!url || !anonKey) {
    throw new Error('Serveur non configuré.');
  }
  return createClient(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storage: {
        getItem: async () => null,
        setItem: async () => {},
        removeItem: async () => {},
      },
    },
  });
}

export async function listUsers(): Promise<UserProfile[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('profiles')
    .select('*')
    .order('full_name', { ascending: true });

  if (error) {
    throw new Error(error.message || 'Impossible de charger les utilisateurs.');
  }
  return ((data ?? []) as Record<string, unknown>[]).map(mapProfileRow);
}

export async function getUserById(userId: string): Promise<UserProfile | null> {
  const client = requireClient();
  const { data, error } = await client
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message || 'Impossible de charger cet utilisateur.');
  }
  if (!data) return null;
  return mapProfileRow(data as Record<string, unknown>);
}

export async function updateUserProfile(
  userId: string,
  input: UpdateUserInput
): Promise<UserProfile> {
  const client = requireClient();
  if (!ADMIN_MANAGED_ROLES.includes(input.role)) {
    throw new Error('Rôle non autorisé.');
  }
  const fullName = input.fullName.trim();
  if (!fullName) throw new Error('Indiquez un nom.');

  const { data, error } = await client
    .from('profiles')
    .update({
      full_name: fullName,
      role: input.role,
      region: input.region?.trim() || null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', userId)
    .select('*')
    .maybeSingle();

  if (error) {
    throw new Error(error.message || 'Enregistrement impossible.');
  }
  if (!data) {
    throw new Error('Utilisateur introuvable ou droits insuffisants. Appliquez la migration 004.');
  }
  return mapProfileRow(data as Record<string, unknown>);
}

type AdminUsersReply = { userId?: string; ok?: boolean; error?: string };

/** Calls the admin-users server function (supabase/functions/admin-users). */
async function callAdminUsers(
  client: SupabaseClient,
  body: Record<string, unknown>
): Promise<{ data: AdminUsersReply | null; notDeployed: boolean; error: string | null }> {
  const { data, error } = await client.functions.invoke<AdminUsersReply>('admin-users', { body });
  if (!error) return { data: data ?? null, notDeployed: false, error: null };
  const response = (error as { context?: unknown }).context;
  if (response instanceof Response) {
    if (response.status === 404) {
      return { data: null, notDeployed: true, error: null };
    }
    try {
      const parsed = (await response.json()) as AdminUsersReply;
      if (parsed?.error) return { data: null, notDeployed: false, error: parsed.error };
    } catch {
      // fall through to the generic message
    }
  }
  return { data: null, notDeployed: false, error: error.message || 'Serveur injoignable.' };
}

const FUNCTION_MISSING =
  'La fonction serveur « admin-users » n’est pas encore installée. Elle est nécessaire pour créer un compte avec un identifiant.';

/** Old path, kept until admin-users is deployed: e-mail sign-up (may need e-mail confirmation). */
async function signUpWithEmail(email: string, password: string, fullName: string): Promise<string> {
  const ephemeral = createEphemeralAuthClient();
  const { data, error } = await ephemeral.auth.signUp({
    email,
    password,
    options: { data: { full_name: fullName } },
  });
  if (error) throw new Error(error.message || 'Création du compte impossible.');
  const newId = data.user?.id;
  if (!newId) {
    throw new Error('Compte non créé (vérifiez que les inscriptions e-mail sont activées sur Supabase).');
  }
  return newId;
}

/**
 * Creates a confirmed Auth account (server function) then fills its profile with the
 * admin's own session, so role / cooperative rules stay enforced by the database.
 */
export async function createUserAccount(input: CreateUserInput): Promise<UserProfile> {
  const client = requireClient();
  const password = input.password;
  const fullName = input.fullName.trim();

  const resolved = resolveLoginEmail(input.login);
  if (!resolved.ok) throw new Error(resolved.message);
  const email = resolved.email;
  if (password.length < 8) throw new Error('Mot de passe : 8 caractères minimum.');
  if (!fullName) throw new Error('Indiquez un nom.');
  if (!ADMIN_MANAGED_ROLES.includes(input.role)) throw new Error('Rôle non autorisé.');

  const { data: authData } = await client.auth.getUser();
  let creatorCoop = DEFAULT_COOPERATIVE_ID;
  if (authData.user?.id) {
    const { data: me } = await client
      .from('profiles')
      .select('cooperative_id')
      .eq('id', authData.user.id)
      .maybeSingle();
    const raw = (me as { cooperative_id?: string } | null)?.cooperative_id;
    if (raw?.trim()) creatorCoop = raw.trim();
  }

  const created = await callAdminUsers(client, {
    action: 'create',
    email,
    password,
    fullName,
    role: input.role,
  });
  let newId: string;
  if (created.notDeployed) {
    if (isLoginIdEmail(email)) throw new Error(FUNCTION_MISSING);
    newId = await signUpWithEmail(email, password, fullName);
  } else if (created.error || !created.data?.userId) {
    throw new Error(created.error || 'Création du compte impossible.');
  } else {
    newId = created.data.userId;
  }

  const { data, error } = await client
    .from('profiles')
    .update({
      email,
      full_name: fullName,
      role: input.role,
      region: input.region?.trim() || null,
      cooperative_id: creatorCoop,
      updated_at: new Date().toISOString(),
    })
    .eq('id', newId)
    .select('*')
    .maybeSingle();

  if (error) {
    throw new Error(
      error.message ||
        'Compte Auth créé, mais le profil n’a pas pu être mis à jour. Vérifiez la migration 004.'
    );
  }

  if (data) {
    return mapProfileRow(data as Record<string, unknown>);
  }

  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setTimeout(r, 300));
    const profile = await getUserById(newId);
    if (profile) {
      return updateUserProfile(newId, {
        fullName,
        role: input.role,
        region: input.region,
      });
    }
  }

  throw new Error(
    'Compte Auth créé, profil encore absent. Réessayez dans quelques secondes.'
  );
}

/** The admin gives a new password (agents with an identifier cannot get a reset e-mail). */
export async function setUserPassword(userId: string, password: string): Promise<void> {
  const client = requireClient();
  if (password.length < 8) throw new Error('Mot de passe : 8 caractères minimum.');
  const result = await callAdminUsers(client, { action: 'set_password', userId, password });
  if (result.notDeployed) {
    throw new Error(
      'La fonction serveur « admin-users » n’est pas encore installée. Impossible de changer le mot de passe.'
    );
  }
  if (result.error) throw new Error(result.error);
}

/** Sites an agent is assigned to (field data is shared between the agents of a site). */
export async function getUserSiteIds(userId: string): Promise<string[]> {
  const client = requireClient();
  const { data, error } = await client.from('profile_sites').select('site_id').eq('profile_id', userId);
  if (error) throw new Error(error.message || 'Impossible de charger les sites de cet utilisateur.');
  return ((data ?? []) as Array<{ site_id: string }>).map((row) => row.site_id);
}

/** Replaces the agent's site list. Requires migration 011. */
export async function setUserSites(userId: string, cooperativeId: string, siteIds: string[]): Promise<void> {
  const client = requireClient();
  const current = await getUserSiteIds(userId);
  const wanted = new Set(siteIds);
  const removed = current.filter((siteId) => !wanted.has(siteId));
  const added = siteIds.filter((siteId) => !current.includes(siteId));
  if (removed.length > 0) {
    const { error } = await client
      .from('profile_sites')
      .delete()
      .eq('profile_id', userId)
      .in('site_id', removed);
    if (error) throw new Error(error.message || 'Retrait des sites impossible.');
  }
  if (added.length > 0) {
    const { error } = await client
      .from('profile_sites')
      .insert(added.map((siteId) => ({ profile_id: userId, site_id: siteId, cooperative_id: cooperativeId })));
    if (error) throw new Error(error.message || 'Affectation des sites impossible.');
  }
}

/** Sector and cooperatives of a field agent; null removes the assignment (migration 025). */
export type AgentAssignmentInput = { secteurId: string; isChef: boolean; siteCooperativeIds: string[] } | null;

/** The server's message without its code, or a plain one when the server is not updated yet. */
export function assignmentErrorMessage(error: { message?: string; code?: string } | null | undefined): string {
  const message = error?.message ?? '';
  if (error?.code === 'PGRST202' || /agent_assignment_save|could not find the function/i.test(message)) {
    return 'Le serveur n’est pas encore à jour pour les secteurs : l’affectation sera possible après sa mise à jour.';
  }
  if (/web_forbidden/.test(message)) return 'Réservé à l’administrateur de la coopérative.';
  if (/Secteur inconnu/.test(message)) return 'Secteur inconnu du serveur : synchronisez d’abord, puis réessayez.';
  return message.replace(/^web_invalid:\s*/, '') || 'Affectation impossible.';
}

/**
 * Saves the agent's sector, chef flag and cooperatives through agent_assignment_save (the server
 * also sets his site). The team kept on this phone is refreshed right after.
 */
export async function saveAgentAssignment(userId: string, assignment: AgentAssignmentInput): Promise<void> {
  const client = requireClient();
  const { error } = await client.rpc('agent_assignment_save', {
    p_profile: userId,
    p_secteur: assignment?.secteurId ?? null,
    p_chef: assignment?.isChef ?? false,
    p_site_coops: assignment?.isChef ? [] : assignment?.siteCooperativeIds ?? [],
  });
  if (error) throw new Error(assignmentErrorMessage(error));
  try {
    const { data: auth } = await client.auth.getUser();
    const { data: team, error: teamErr } = await client.rpc('field_team');
    if (auth?.user && !teamErr) await saveFieldTeam(auth.user.id, parseFieldTeam(team));
  } catch {
    /* Refreshed at the next synchronisation. */
  }
}

/**
 * Assigned field agents of the cooperative, fresh from the server (also kept on this phone).
 * null when the server does not know assignments yet (migration 025 not applied).
 */
export async function fetchFieldTeam(): Promise<FieldAssignment[] | null> {
  const client = requireClient();
  const { data, error } = await client.rpc('field_team');
  if (error) return null;
  const team = parseFieldTeam(data);
  try {
    const { data: auth } = await client.auth.getUser();
    if (auth?.user) await saveFieldTeam(auth.user.id, team);
  } catch {
    /* Kept from the last synchronisation. */
  }
  return team;
}
