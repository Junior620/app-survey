// Edge Function protection-replay — recomputes on the server the child-protection evaluations
// sent by the phones (migration 024) and stores the server result next to the phone's.
//
// SOURCE. The deployed file is ../protection-replay/index.ts, a single bundle built from this one
// with the engine inlined (the hosted bundler does not resolve the engine's extensionless imports):
//   node supabase/functions/_src/build-protection-replay.mjs
// Never deploy to the production project without the user's yes.
// Runs with the service role (server secret, never in a client). Call it on a schedule or by hand:
//   POST /functions/v1/protection-replay   (Authorization: Bearer <service role key>)
// The evaluation code is the same module as the phone's: packages/clmrs-engine/src/individual.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { replayVisit } from '../../../packages/clmrs-engine/src/individual/replay.ts';
import type { ReplayItem, RuleSet } from '../../../packages/clmrs-engine/src/individual/types.ts';
import ruleSet from '../../../packages/clmrs-engine/packs/cm_pe_2026_draft.json' with { type: 'json' };

Deno.serve(async (req) => {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) return new Response('missing configuration', { status: 500 });
  if (req.headers.get('Authorization') !== `Bearer ${key}`) return new Response('forbidden', { status: 403 });

  const db = createClient(url, key, { auth: { persistSession: false } });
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
    if (res.error || message) failed += 1;
    else stored += 1;
  }
  return Response.json({ stored, failed });
});
