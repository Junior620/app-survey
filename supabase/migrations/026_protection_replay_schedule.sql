-- 026 — Child protection: run the server replay by itself, every 15 minutes.
--
-- Applied to the production project on 2026-12-27, with the user's agreement (function deployed and
-- address stored the same day).
--
-- pg_cron calls protection_replay_tick(), which calls the Edge Function protection-replay through
-- pg_net, and only when a submission is waiting. The function accepts a call only with a random
-- token that the database made for itself and keeps in Vault (protection_replay_token). Nobody
-- types or reads it, and all it allows is to start a replay: the project's service key, which opens
-- everything, is not stored here (pg_net keeps the headers of a waiting call in a table).
--
-- The address of the function is a second Vault entry, protection_replay_url, NOT set here: a copy
-- of the database (tests, new project) must never call the production function. To switch it on:
--   select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/protection-replay', 'protection_replay_url');
-- To run it by hand:   select public.protection_replay_tick();
-- To stop it:          select cron.unschedule('protection-replay');
-- To follow it:        select * from cron.job_run_details order by start_time desc limit 10;
--                      select status_code, content, error_msg, created from net._http_response order by created desc limit 10;
-- To retry a submission given up after 5 failures:
--   update public.protection_submissions set replay_attempts = 0 where replayed_at is null and replay_attempts >= 5;
-- Re-runnable: create if not exists / create or replace / schedule by name.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

alter table public.protection_submissions add column if not exists replay_attempts integer not null default 0;

-- 1. What is waiting -------------------------------------------------------------------------------

-- Two kinds are left out:
--   * given up after 5 failures, so that broken ones never hold back the others;
--   * corrected since (the stored answers are those of a later revision, which has its own
--     submission): replaying the old one on the new answers would report a false difference.
create or replace function public.protection_replay_due(p_limit integer)
returns setof public.protection_submissions
language sql
stable
security definer
set search_path = public
as $$
  select s.*
    from public.protection_submissions s
    join public.survey_responses_remote r on r.id = s.response_id
   where s.replayed_at is null
     and s.replay_attempts < 5
     and r.revision <= s.response_revision
   order by s.replay_attempts, s.received_at
   limit greatest(1, least(coalesce(p_limit, 20), 100));
$$;

-- Same result shape as in 024.
create or replace function public.protection_replay_pending(p_limit integer)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'key', s.key,
    'responseId', s.response_id,
    'responseRevision', s.response_revision,
    'templateKey', s.template_key,
    'templateVersion', s.template_version,
    'visitDate', s.visit_date,
    'childPayload', r.payload,
    'householdPayload', h.payload
  ) order by s.replay_attempts, s.received_at), '[]'::jsonb)
  from public.protection_replay_due(p_limit) s
  join public.survey_responses_remote r on r.id = s.response_id
  left join public.survey_responses_remote h on h.id = s.household_response_id;
$$;

-- 2. Store the result ------------------------------------------------------------------------------

-- As in 024, plus: a failure is counted, and a submission already replayed is left as it is (two
-- runs may overlap), so a difference is never traced twice.
create or replace function public.protection_replay_store(p_key text, p_evaluation jsonb, p_error text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_sub public.protection_submissions%rowtype;
  v_child jsonb;
  v_row public.protection_evaluations%rowtype;
  v_diff jsonb;
  v_divergent integer := 0;
begin
  select * into v_sub from public.protection_submissions where key = p_key for update;
  if not found then
    raise exception 'protection_replay_store: unknown submission' using errcode = 'P0002';
  end if;
  if v_sub.replayed_at is not null then
    return jsonb_build_object('status', 'already');
  end if;
  if p_error is not null then
    update public.protection_submissions
       set replay_error = left(p_error, 500), replay_attempts = replay_attempts + 1
     where key = p_key;
    return jsonb_build_object('status', 'error');
  end if;

  for v_child in select * from jsonb_array_elements(coalesce(p_evaluation->'enfants', '[]'::jsonb)) loop
    select * into v_row from public.protection_evaluations
     where submission_key = p_key and member_row_id = v_child->>'memberRowId';
    if not found then
      -- The server sees a child the phone did not send: kept as an identity question, never invented.
      insert into public.protection_identity_checks (submission_key, cooperative_id, site_id, response_id, response_revision, member_row_id, motif, detail)
      values (p_key, v_sub.cooperative_id, v_sub.site_id, v_sub.response_id, v_sub.response_revision, v_child->>'memberRowId',
              'DIVERGENCE_SERVEUR', 'Enfant évalué par le serveur mais pas par le téléphone.')
      on conflict do nothing;
      v_divergent := v_divergent + 1;
      continue;
    end if;
    v_diff := jsonb_strip_nulls(jsonb_build_object(
      'resultat', case when v_row.resultat_travail <> v_child->>'resultatTravail' then jsonb_build_array(v_row.resultat_travail, v_child->>'resultatTravail') end,
      'priorite', case when v_row.priorite_protection <> v_child->>'prioriteProtection' then jsonb_build_array(v_row.priorite_protection, v_child->>'prioriteProtection') end,
      'completude', case when v_row.completude <> v_child->>'completude' then jsonb_build_array(v_row.completude, v_child->>'completude') end,
      'empreinte', case when v_row.input_hash <> v_child->>'inputHash' then jsonb_build_array(v_row.input_hash, v_child->>'inputHash') end
    ));
    update public.protection_evaluations
       set server_evaluation = v_child,
           server_input_hash = v_child->>'inputHash',
           divergence = v_diff <> '{}'::jsonb,
           divergence_detail = nullif(v_diff, '{}'::jsonb)
     where id = v_row.id;
    if v_diff <> '{}'::jsonb then
      v_divergent := v_divergent + 1;
      -- A higher server priority opens or raises the case like a phone result would.
      if public.protection_priority_rank(v_child->>'prioriteProtection') > public.protection_priority_rank(v_row.priorite_protection)
         or (v_child->>'resultatTravail' = 'INDICES_A_VERIFIER' and v_row.resultat_travail <> 'INDICES_A_VERIFIER') then
        update public.protection_evaluations
           set resultat_travail = case when v_child->>'resultatTravail' = 'INDICES_A_VERIFIER' then 'INDICES_A_VERIFIER' else resultat_travail end,
               priorite_protection = case when public.protection_priority_rank(v_child->>'prioriteProtection') > public.protection_priority_rank(priorite_protection)
                                          then v_child->>'prioriteProtection' else priorite_protection end
         where id = v_row.id;
        perform public.protection_attach_case(v_row.id);
      end if;
      select case_id into v_row.case_id from public.protection_evaluations where id = v_row.id;
      if v_row.case_id is not null then
        insert into public.protection_case_events (case_id, cooperative_id, kind, detail)
        values (v_row.case_id, v_sub.cooperative_id, 'divergence', jsonb_build_object('evaluationId', v_row.id, 'ecarts', v_diff));
      end if;
    end if;
  end loop;

  update public.protection_submissions set replayed_at = now(), replay_error = null where key = p_key;
  return jsonb_build_object('status', 'stored', 'divergences', v_divergent);
end;
$$;

-- 3. The token -------------------------------------------------------------------------------------

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'protection_replay_token') then
    perform vault.create_secret(
      replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
      'protection_replay_token',
      'Made by the database for itself: lets protection_replay_tick() call the Edge Function protection-replay.');
  end if;
end $$;

-- Asked by the Edge Function before anything else.
create or replace function public.protection_replay_authorized(p_token text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from vault.decrypted_secrets
     where name = 'protection_replay_token'
       and sha256(convert_to(decrypted_secret, 'UTF8')) = sha256(convert_to(coalesce(p_token, ''), 'UTF8')));
$$;

-- 4. The call --------------------------------------------------------------------------------------

-- Returns the pg_net request number, or null when nothing is waiting. A missing setting is an
-- error on purpose: the run then shows as failed in cron.job_run_details instead of doing nothing.
create or replace function public.protection_replay_tick()
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_token text;
begin
  if not exists (select 1 from public.protection_replay_due(1)) then
    return null;
  end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'protection_replay_url';
  select decrypted_secret into v_token from vault.decrypted_secrets where name = 'protection_replay_token';
  if v_url is null or v_token is null then
    raise exception 'protection_replay_tick: protection_replay_url or protection_replay_token is missing from Vault';
  end if;
  return net.http_post(
    url := v_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-replay-token', v_token),
    timeout_milliseconds := 60000);
end;
$$;

-- 5. Rights ----------------------------------------------------------------------------------------

revoke all on function public.protection_replay_due(integer) from public, anon, authenticated, service_role;
revoke all on function public.protection_replay_tick() from public, anon, authenticated, service_role;
revoke all on function public.protection_replay_authorized(text) from public, anon, authenticated;
revoke all on function public.protection_replay_pending(integer) from public, anon, authenticated;
revoke all on function public.protection_replay_store(text, jsonb, text) from public, anon, authenticated;
grant execute on function public.protection_replay_authorized(text) to service_role;
grant execute on function public.protection_replay_pending(integer) to service_role;
grant execute on function public.protection_replay_store(text, jsonb, text) to service_role;

-- 6. Every 15 minutes ------------------------------------------------------------------------------

select cron.schedule('protection-replay', '*/15 * * * *', 'select public.protection_replay_tick()');
