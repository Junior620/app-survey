// Admin-only account operations that need the service role:
//   - create: a confirmed Auth account (no confirmation e-mail), so field agents can
//     sign in with an identifier (internal address, never mailed) or a real e-mail;
//   - set_password: a new password chosen by the admin (agents without e-mail cannot
//     receive a reset link).
// The profile (role, cooperative, sites) is still written by the app with the admin's
// own session, so the existing RLS and guard_profile_update rules keep applying.
//
// Deploy: npx supabase functions deploy admin-users
import { createClient } from 'npm:@supabase/supabase-js@2';

const MANAGED_ROLES = ['AGENT_TERRAIN', 'RESPONSABLE_SITE', 'RESPONSABLE_DURABILITE', 'AUDITEUR', 'ADMIN'];

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function reply(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function fail(status: number, error: string): Response {
  return reply(status, { error });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return fail(405, 'Méthode non autorisée.');

  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anonKey || !serviceKey) return fail(500, 'Fonction mal configurée.');

  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) return fail(401, 'Session requise.');

  const caller = createClient(url, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: who, error: whoError } = await caller.auth.getUser();
  if (whoError || !who.user) return fail(401, 'Session expirée. Reconnectez-vous.');

  const service = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: me } = await service
    .from('profiles')
    .select('role, cooperative_id')
    .eq('id', who.user.id)
    .maybeSingle();
  if (!me || me.role !== 'ADMIN') return fail(403, 'Réservé aux administrateurs.');

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return fail(400, 'Requête invalide.');
  }

  const password = typeof body.password === 'string' ? body.password : '';
  if (password.length < 8) return fail(400, 'Mot de passe : 8 caractères minimum.');

  if (body.action === 'create') {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
    const role = typeof body.role === 'string' ? body.role : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(400, 'Identifiant invalide.');
    if (!fullName) return fail(400, 'Indiquez un nom.');
    if (!MANAGED_ROLES.includes(role)) return fail(400, 'Rôle non autorisé.');

    const { data, error } = await service.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });
    if (error || !data.user) {
      const msg = (error?.message ?? '').toLowerCase();
      if (msg.includes('already') || msg.includes('exists') || msg.includes('registered')) {
        return fail(409, 'Cet identifiant est déjà utilisé.');
      }
      return fail(400, error?.message || 'Création du compte impossible.');
    }
    return reply(200, { userId: data.user.id });
  }

  if (body.action === 'set_password') {
    const userId = typeof body.userId === 'string' ? body.userId : '';
    if (!userId) return fail(400, 'Utilisateur manquant.');
    const { data: target } = await service
      .from('profiles')
      .select('cooperative_id')
      .eq('id', userId)
      .maybeSingle();
    if (!target) return fail(404, 'Utilisateur introuvable.');
    if (target.cooperative_id && target.cooperative_id !== me.cooperative_id) {
      return fail(403, 'Cet utilisateur appartient à une autre coopérative.');
    }
    const { error } = await service.auth.admin.updateUserById(userId, { password });
    if (error) return fail(400, error.message || 'Changement du mot de passe impossible.');
    return reply(200, { ok: true });
  }

  return fail(400, 'Action inconnue.');
});
