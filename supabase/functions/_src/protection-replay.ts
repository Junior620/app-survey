// Edge Function protection-replay — recomputes on the server the child-protection evaluations
// sent by the phones (migration 024) and stores the server result next to the phone's.
//
// SOURCE. The deployed file is ../protection-replay/index.ts, a single bundle built from this one
// with the engine inlined (the hosted bundler does not resolve the engine's extensionless imports):
//   node supabase/functions/_src/build-protection-replay.mjs
// Never deploy to the production project without the user's yes.
// Called every 15 minutes by the database (migration 026, protection_replay_tick), which proves
// itself with a random token of its own in x-replay-token. verify_jwt is off for this function
// (supabase/config.toml): that token IS the check, so it comes before anything else.
// Works with the project's server key, given by the platform and never sent out.
// By hand, from the SQL editor: select public.protection_replay_tick();
// The evaluation code is the same module as the phone's: packages/clmrs-engine/src/individual.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { replayVisit } from '../../../packages/clmrs-engine/src/individual/replay.ts';
import type { ReplayItem, RuleSet } from '../../../packages/clmrs-engine/src/individual/types.ts';
import ruleSet from '../../../packages/clmrs-engine/packs/cm_pe_2026_draft.json' with { type: 'json' };

/** The new secret key when the project has one, else the legacy service_role key. */
function serverKey(): string | undefined {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>;
    if (keys.default) return keys.default;
  } catch {
    // Not readable: fall back to the legacy key.
  }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
}

Deno.serve(async (req) => {
  const token = req.headers.get('x-replay-token');
  if (!token) return new Response('forbidden', { status: 403 });

  const url = Deno.env.get('SUPABASE_URL');
  const key = serverKey();
  if (!url || !key) return new Response('missing configuration', { status: 500 });
  const db = createClient(url, key, { auth: { persistSession: false } });

  const allowed = await db.rpc('protection_replay_authorized', { p_token: token });
  if (allowed.error) {
    console.error('protection-replay: token check failed', allowed.error.message);
    return new Response('token check failed', { status: 500 });
  }
  if (allowed.data !== true) return new Response('forbidden', { status: 403 });

  const { data, error } = await db.rpc('protection_replay_pending', { p_limit: 50 });
  if (error) return new Response(error.message, { status: 500 });

  let stored = 0;
  let failed = 0;
  for (const item of (data ?? []) as ReplayItem[]) {
    let evaluation: unknown = null;
    let message: string | null = null;
    try {
      evaluation = replayVisit(item, ruleSet as RuleSet);
    } catch (e) {
      message = e instanceof Error ? e.message : String(e);
    }
    const res = await db.rpc('protection_replay_store', { p_key: item.key, p_evaluation: evaluation, p_error: message });
    if (res.error && !message) {
      // Count it as a failure of this submission, so that it cannot come back first for ever.
      await db.rpc('protection_replay_store', { p_key: item.key, p_evaluation: null, p_error: `store: ${res.error.message}` });
    }
    if (res.error || message) failed += 1;
    else stored += 1;
  }
  return Response.json({ stored, failed });
});
