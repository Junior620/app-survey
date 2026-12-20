-- 024 — Child protection (rule set CM-PE): individual evaluations, one case per child, follow-up.
--
-- LOCAL ONLY until the user says yes: never apply to the production project without that.
--
-- The phone evaluates every child of a « Travail des enfants » visit (packages/clmrs-engine/src/
-- individual) and sends ONE entry per visit to protection_submit(). The agent sees nothing of it.
-- The server keeps the facts and both results (phone, then server replay by the Edge Function
-- protection-replay), opens one case per child that needs a human look, and never confirms,
-- refutes or closes anything by itself: only an authorised person does, with a written reason.
--
--   * protection_* tables: RLS on, no policy, no grant: no client reads or writes them directly;
--   * protection_submit(): the phone, for its own account, site and response; idempotent on the key;
--   * protection_replay_*(): service role only (Edge Function);
--   * web_protection_*(): ADMIN, RESPONSABLE_DURABILITE or REFERENT_PROTECTION of the cooperative.
-- Nothing here feeds the general exports, the activity log or the technical logs.
-- Re-runnable: create if not exists / create or replace.

-- 0. Roles -----------------------------------------------------------------------------------------
-- REFERENT_PROTECTION is new. RESPONSABLE_SITE is already written by web_user_save (021) but was
-- missing from the original check (001).
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in (
  'AGENT_TERRAIN', 'RESPONSABLE_SITE', 'RESPONSABLE_DURABILITE', 'REFERENT_PROTECTION', 'AUDITEUR', 'ADMIN'
));

-- 1. Tables ----------------------------------------------------------------------------------------

-- One row per visit submission, exactly as received (the idempotency anchor).
create table if not exists public.protection_submissions (
  key text primary key,
  cooperative_id text not null,
  account_id uuid not null references auth.users (id) on delete restrict,
  site_id text,
  response_id text not null,
  response_revision integer not null,
  household_response_id text,
  template_key text not null,
  template_version text not null,
  rule_set_version text not null,
  engine_version text not null,
  visit_date timestamptz,
  payload jsonb not null,
  received_at timestamptz not null default now(),
  replayed_at timestamptz,
  replay_error text
);
create index if not exists idx_protection_submissions_pending
  on public.protection_submissions (received_at) where replayed_at is null;

-- One case per child (household response + roster row), reused by later visits and corrections.
create table if not exists public.protection_cases (
  id uuid primary key default gen_random_uuid(),
  cooperative_id text not null,
  site_id text,
  household_response_id text not null,
  member_row_id text not null,
  status text not null default 'A_QUALIFIER'
    check (status in ('A_QUALIFIER', 'EN_VERIFICATION', 'CONFIRME', 'NON_CONFIRME', 'EN_SUIVI', 'CLOS')),
  priority text not null default 'AUCUNE'
    check (priority in ('IMMEDIATE', 'ELEVEE', 'SOUTIEN_SCOLAIRE', 'AUCUNE')),
  qualification_reason text,
  qualified_by uuid references auth.users (id) on delete set null,
  qualified_at timestamptz,
  assignee uuid references auth.users (id) on delete set null,
  due_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (cooperative_id, household_response_id, member_row_id)
);
create index if not exists idx_protection_cases_queue on public.protection_cases (cooperative_id, status, priority);

create table if not exists public.protection_evaluations (
  id uuid primary key default gen_random_uuid(),
  submission_key text not null references public.protection_submissions (key) on delete restrict,
  cooperative_id text not null,
  site_id text,
  account_id uuid not null,
  response_id text not null,
  response_revision integer not null,
  household_response_id text,
  member_row_id text not null,
  rule_set_version text not null,
  engine_version text not null,
  input_hash text not null,
  resultat_travail text not null check (resultat_travail in ('INDICES_A_VERIFIER', 'INDETERMINE', 'AUCUN_INDICE_RELEVE', 'NON_EVALUE')),
  priorite_protection text not null check (priorite_protection in ('IMMEDIATE', 'ELEVEE', 'SOUTIEN_SCOLAIRE', 'AUCUNE')),
  completude text not null check (completude in ('COMPLET', 'PARTIEL', 'NON_EVALUABLE', 'NON_EVALUE')),
  evaluation jsonb not null,
  server_evaluation jsonb,
  server_input_hash text,
  -- null: not replayed yet; false: same result; true: see divergence_detail.
  divergence boolean,
  divergence_detail jsonb,
  case_id uuid references public.protection_cases (id) on delete restrict,
  created_at timestamptz not null default now()
);
create unique index if not exists uq_protection_evaluation
  on public.protection_evaluations (account_id, coalesce(site_id, '-'), response_id, response_revision, member_row_id, rule_set_version);
create index if not exists idx_protection_evaluations_case on public.protection_evaluations (case_id, created_at desc);

-- Append-only trace of everything that happens to a case (system and people).
create table if not exists public.protection_case_events (
  id bigint generated always as identity primary key,
  case_id uuid not null references public.protection_cases (id) on delete restrict,
  cooperative_id text not null,
  kind text not null check (kind in ('ouvert', 'evaluation', 'divergence', 'qualification', 'assignation', 'suivi')),
  actor uuid references auth.users (id) on delete set null,
  detail jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now()
);
create index if not exists idx_protection_case_events_case on public.protection_case_events (case_id, occurred_at);

create table if not exists public.protection_followups (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.protection_cases (id) on delete restrict,
  cooperative_id text not null,
  kind text not null check (kind in ('VISITE', 'ORIENTATION', 'SOUTIEN_SCOLAIRE', 'AUTRE')),
  planned_on date,
  done_on date,
  note text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.protection_identity_checks (
  id uuid primary key default gen_random_uuid(),
  submission_key text not null references public.protection_submissions (key) on delete restrict,
  cooperative_id text not null,
  site_id text,
  response_id text not null,
  response_revision integer not null,
  member_row_id text not null,
  motif text not null,
  detail text,
  status text not null default 'A_VERIFIER' check (status in ('A_VERIFIER', 'RESOLU')),
  resolution text,
  resolved_by uuid references auth.users (id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (submission_key, member_row_id, motif)
);

-- Household context (coping 008/009, school fees): never attached to a child.
create table if not exists public.protection_household_signals (
  submission_key text not null references public.protection_submissions (key) on delete restrict,
  cooperative_id text not null,
  site_id text,
  household_response_id text,
  code text not null,
  detail jsonb not null default '{}'::jsonb,
  primary key (submission_key, code)
);

do $$
declare t text;
begin
  foreach t in array array['protection_submissions', 'protection_cases', 'protection_evaluations', 'protection_case_events',
                           'protection_followups', 'protection_identity_checks', 'protection_household_signals'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- 2. Phone → server -------------------------------------------------------------------------------

create or replace function public.protection_needs_case(p_result text, p_priority text)
returns boolean
language sql
immutable
as $$
  select p_result = 'INDICES_A_VERIFIER' or p_priority in ('IMMEDIATE', 'ELEVEE', 'SOUTIEN_SCOLAIRE');
$$;

create or replace function public.protection_priority_rank(p text)
returns integer
language sql
immutable
as $$
  select case p when 'IMMEDIATE' then 3 when 'ELEVEE' then 2 when 'SOUTIEN_SCOLAIRE' then 1 else 0 end;
$$;

-- Attach one evaluation to the child's case (opening it if needed). Never closes or qualifies.
create or replace function public.protection_attach_case(p_eval uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v public.protection_evaluations%rowtype;
  v_case uuid;
  v_opened boolean := false;
begin
  select * into v from public.protection_evaluations where id = p_eval;
  if v.household_response_id is null then
    return null;
  end if;
  select id into v_case from public.protection_cases
   where cooperative_id = v.cooperative_id and household_response_id = v.household_response_id and member_row_id = v.member_row_id;
  if v_case is null then
    if not public.protection_needs_case(v.resultat_travail, v.priorite_protection) then
      return null;
    end if;
    insert into public.protection_cases (cooperative_id, site_id, household_response_id, member_row_id, priority)
    values (v.cooperative_id, v.site_id, v.household_response_id, v.member_row_id, v.priorite_protection)
    returning id into v_case;
    v_opened := true;
    insert into public.protection_case_events (case_id, cooperative_id, kind, detail)
    values (v_case, v.cooperative_id, 'ouvert', jsonb_build_object('evaluationId', v.id));
  end if;
  -- The case shows the highest priority seen until a person qualifies it.
  update public.protection_cases c
     set priority = case when public.protection_priority_rank(v.priorite_protection) > public.protection_priority_rank(c.priority)
                         then v.priorite_protection else c.priority end,
         updated_at = now()
   where c.id = v_case;
  update public.protection_evaluations set case_id = v_case where id = v.id;
  insert into public.protection_case_events (case_id, cooperative_id, kind, detail)
  values (v_case, v.cooperative_id, 'evaluation', jsonb_build_object(
    'evaluationId', v.id, 'responseRevision', v.response_revision, 'resultat', v.resultat_travail,
    'priorite', v.priorite_protection, 'completude', v.completude, 'ruleSetVersion', v.rule_set_version, 'opened', v_opened));
  return v_case;
end;
$$;

create or replace function public.protection_submit(p_key text, p_payload jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_coop text := public.my_cooperative_id();
  v_site text := nullif(p_payload->>'siteId', '');
  v_response text := p_payload->>'responseId';
  v_revision integer;
  v_eval jsonb := p_payload->'evaluation';
  v_resp record;
  v_child jsonb;
  v_id uuid;
  v_count integer := 0;
begin
  if v_uid is null or v_coop is null then
    raise exception 'protection_submit: not signed in to a cooperative' using errcode = '42501';
  end if;
  begin
    v_revision := (p_payload->>'responseRevision')::integer;
  exception when others then
    raise exception 'protection_submit: invalid revision' using errcode = '22023';
  end;
  if v_response is null or v_revision is null or v_eval is null or jsonb_typeof(v_eval->'enfants') <> 'array' then
    raise exception 'protection_submit: invalid payload' using errcode = '22023';
  end if;
  if p_key is distinct from concat_ws(':', 'protection', v_uid::text, coalesce(v_site, '-'), v_response, v_revision::text, v_eval->>'ruleSetVersion') then
    raise exception 'protection_submit: key does not match the payload' using errcode = '22023';
  end if;

  -- Same submission again (retry, double tap, flaky network): one treatment only.
  if exists (select 1 from public.protection_submissions where key = p_key) then
    return jsonb_build_object('status', 'duplicate');
  end if;

  select r.id, r.account_id, r.site_id, r.template_key, r.template_version, r.revision
    into v_resp
    from public.survey_responses_remote r
   where r.id = v_response;
  if not found then
    -- The response itself is sent first; the phone retries later.
    raise exception 'protection_submit: response not received yet' using errcode = 'P0002';
  end if;
  if v_resp.account_id <> v_uid then
    raise exception 'protection_submit: response of another account' using errcode = '42501';
  end if;
  if v_resp.revision < v_revision then
    raise exception 'protection_submit: response revision not received yet' using errcode = 'P0002';
  end if;
  if v_site is distinct from v_resp.site_id then
    raise exception 'protection_submit: site does not match the response' using errcode = '42501';
  end if;
  if v_site is not null and not exists (select 1 from public.sites s where s.id = v_site and s.cooperative_id = v_coop) then
    raise exception 'protection_submit: site outside your cooperative' using errcode = '42501';
  end if;
  if v_resp.template_key is distinct from v_eval->>'templateKey' or v_resp.template_version is distinct from v_eval->>'templateVersion' then
    raise exception 'protection_submit: questionnaire does not match the response' using errcode = '22023';
  end if;

  insert into public.protection_submissions (
    key, cooperative_id, account_id, site_id, response_id, response_revision, household_response_id,
    template_key, template_version, rule_set_version, engine_version, visit_date, payload
  ) values (
    p_key, v_coop, v_uid, v_site, v_response, v_revision, nullif(p_payload->>'householdResponseId', ''),
    v_resp.template_key, v_resp.template_version, v_eval->>'ruleSetVersion', coalesce(v_eval->>'engineVersion', '?'),
    nullif(p_payload->>'visitDate', '')::timestamptz, p_payload
  );

  for v_child in select * from jsonb_array_elements(v_eval->'enfants') loop
    insert into public.protection_evaluations (
      submission_key, cooperative_id, site_id, account_id, response_id, response_revision, household_response_id,
      member_row_id, rule_set_version, engine_version, input_hash, resultat_travail, priorite_protection, completude, evaluation
    ) values (
      p_key, v_coop, v_site, v_uid, v_response, v_revision, nullif(p_payload->>'householdResponseId', ''),
      v_child->>'memberRowId', v_eval->>'ruleSetVersion', coalesce(v_eval->>'engineVersion', '?'), v_child->>'inputHash',
      v_child->>'resultatTravail', v_child->>'prioriteProtection', v_child->>'completude', v_child
    )
    on conflict do nothing
    returning id into v_id;
    if v_id is not null then
      perform public.protection_attach_case(v_id);
      v_count := v_count + 1;
    end if;
  end loop;

  insert into public.protection_identity_checks (submission_key, cooperative_id, site_id, response_id, response_revision, member_row_id, motif, detail)
  select p_key, v_coop, v_site, v_response, v_revision, i->>'memberRowId', i->>'motif', left(i->>'detail', 500)
    from jsonb_array_elements(coalesce(v_eval->'verificationsIdentite', '[]'::jsonb)) as i
  on conflict do nothing;

  insert into public.protection_household_signals (submission_key, cooperative_id, site_id, household_response_id, code, detail)
  select p_key, v_coop, v_site, nullif(p_payload->>'householdResponseId', ''), s->>'code', s
    from jsonb_array_elements(coalesce(v_eval->'signauxMenage', '[]'::jsonb)) as s
  on conflict do nothing;

  return jsonb_build_object('status', 'accepted', 'evaluations', v_count);
end;
$$;

revoke all on function public.protection_submit(text, jsonb) from public, anon;
grant execute on function public.protection_submit(text, jsonb) to authenticated;
revoke all on function public.protection_attach_case(uuid) from public, anon, authenticated;

-- 3. Server replay (Edge Function protection-replay, service role only) ----------------------------

-- Submissions to recompute, with the stored child and household answers.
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
  ) order by s.received_at), '[]'::jsonb)
  from (select * from public.protection_submissions where replayed_at is null order by received_at limit greatest(1, least(coalesce(p_limit, 20), 100))) s
  join public.survey_responses_remote r on r.id = s.response_id
  left join public.survey_responses_remote h on h.id = s.household_response_id;
$$;

-- Store the server result next to the phone's, and trace any difference on the case.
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
  if p_error is not null then
    update public.protection_submissions set replay_error = left(p_error, 500) where key = p_key;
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

revoke all on function public.protection_replay_pending(integer) from public, anon, authenticated;
revoke all on function public.protection_replay_store(text, jsonb, text) from public, anon, authenticated;
grant execute on function public.protection_replay_pending(integer) to service_role;
grant execute on function public.protection_replay_store(text, jsonb, text) to service_role;

-- 4. Portal ---------------------------------------------------------------------------------------

alter table public.web_access_log drop constraint if exists web_access_log_action_check;
alter table public.web_access_log add constraint web_access_log_action_check check (action in (
  'response_detail', 'export', 'targets_set',
  'user_saved', 'campaign_created', 'campaign_closed',
  'site_saved', 'site_archived', 'sector_saved', 'sector_archived', 'site_coop_saved', 'site_coop_archived',
  'mapping_settings_saved', 'formation_created', 'formation_cancelled',
  'device_forgotten',
  'protection_case_viewed', 'protection_case_qualified', 'protection_case_assigned', 'protection_followup_added',
  'protection_identity_resolved'
))
  not valid;

-- Admin can now save a protection referent (same function as 021, one more role).
create or replace function public.web_user_save(p_id uuid, p_full_name text, p_role text, p_region text, p_sites text[])
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_coop text := public.web_require_admin();
  v_old public.profiles%rowtype;
  v_name text := nullif(trim(coalesce(p_full_name, '')), '');
begin
  select * into v_old from public.profiles where id = p_id;
  if not found or (v_old.cooperative_id is not null and v_old.cooperative_id <> v_coop) then
    raise exception 'web_forbidden: account outside your cooperative' using errcode = '42501';
  end if;
  if v_name is null then
    raise exception 'web_invalid: Indiquez un nom.' using errcode = '22023';
  end if;
  if p_role is null or p_role not in ('AGENT_TERRAIN', 'RESPONSABLE_SITE', 'RESPONSABLE_DURABILITE', 'REFERENT_PROTECTION', 'AUDITEUR', 'ADMIN') then
    raise exception 'web_invalid: Rôle non autorisé.' using errcode = '22023';
  end if;
  if p_id = auth.uid() and p_role <> 'ADMIN' then
    raise exception 'web_invalid: Vous ne pouvez pas retirer votre propre rôle d''administrateur.' using errcode = '22023';
  end if;
  if exists (
    select 1 from unnest(coalesce(p_sites, '{}'::text[])) as wanted(id)
    where not exists (select 1 from public.sites s where s.id = wanted.id and s.cooperative_id = v_coop)
  ) then
    raise exception 'web_invalid: Site inconnu.' using errcode = '22023';
  end if;

  update public.profiles
     set full_name = v_name,
         role = p_role,
         region = nullif(trim(coalesce(p_region, '')), ''),
         cooperative_id = v_coop,
         updated_at = now()
   where id = p_id;

  delete from public.profile_sites ps
   where ps.profile_id = p_id and not (ps.site_id = any (coalesce(p_sites, '{}'::text[])));
  insert into public.profile_sites (profile_id, site_id, cooperative_id)
  select distinct p_id, wanted.id, v_coop
  from unnest(coalesce(p_sites, '{}'::text[])) as wanted(id)
  where not exists (select 1 from public.profile_sites ps where ps.profile_id = p_id and ps.site_id = wanted.id);

  insert into public.web_access_log (cooperative_id, account_id, role, action, entity_id, detail)
  values (v_coop, auth.uid(), public.my_role(), 'user_saved', p_id::text, jsonb_build_object('role', p_role, 'sites', coalesce(p_sites, '{}'::text[])));
  return public.web_user_json(p_id);
end;
$$;

create or replace function public.web_require_protection()
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_coop text := public.my_cooperative_id();
begin
  if v_coop is null or coalesce(public.my_role(), '') not in ('ADMIN', 'RESPONSABLE_DURABILITE', 'REFERENT_PROTECTION') then
    raise exception 'web_forbidden: reserved to child protection staff' using errcode = '42501';
  end if;
  return v_coop;
end;
$$;

-- What the portal needs to open the protection area for a signed-in person (null: no access).
create or replace function public.web_protection_me()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('role', p.role, 'cooperativeId', p.cooperative_id, 'fullName', p.full_name)
    from public.profiles p
   where p.id = auth.uid() and p.cooperative_id is not null
     and p.role in ('ADMIN', 'RESPONSABLE_DURABILITE', 'REFERENT_PROTECTION');
$$;

create or replace function public.protection_child_ref(p_household text, p_member text)
returns text
language sql
immutable
as $$
  select 'E-' || upper(substr(md5(coalesce(p_household, '') || ':' || coalesce(p_member, '')), 1, 6));
$$;

-- The latest evaluation of each case (server result first when replayed).
create or replace view public.protection_case_latest
with (security_invoker = true) as
select distinct on (e.case_id)
  e.case_id, e.id as evaluation_id, e.response_id, e.response_revision, e.rule_set_version, e.created_at,
  e.resultat_travail, e.priorite_protection, e.completude, e.divergence,
  coalesce(e.server_evaluation, e.evaluation) as evaluation
from public.protection_evaluations e
where e.case_id is not null
order by e.case_id, e.created_at desc, e.response_revision desc;
revoke all on public.protection_case_latest from anon, authenticated;

create or replace function public.web_protection_queue(p_site text, p_priority text, p_status text, p_completude text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_coop text := public.web_require_protection();
begin
  return coalesce((
    select jsonb_agg(row_to_json(q)::jsonb order by public.protection_priority_rank(q.priority) desc, q.status = 'A_QUALIFIER' desc, q."dueOn" nulls last, q."updatedAt" desc)
    from (
      select c.id, public.protection_child_ref(c.household_response_id, c.member_row_id) as "childRef",
             c.site_id as "siteId", s.name as "siteName", c.status, c.priority,
             l.resultat_travail as "resultat", l.completude, l.divergence,
             (l.evaluation->'ageAVisite') as "ageAtVisit",
             (select count(*) from public.protection_evaluations e where e.case_id = c.id) as "evaluations",
             c.assignee as "assigneeId", a.full_name as "assigneeName", c.due_on as "dueOn",
             c.created_at as "createdAt", c.updated_at as "updatedAt", l.created_at as "lastEvaluatedAt"
        from public.protection_cases c
        left join public.protection_case_latest l on l.case_id = c.id
        left join public.sites s on s.id = c.site_id
        left join public.profiles a on a.id = c.assignee
       where c.cooperative_id = v_coop
         and (p_site is null or c.site_id = p_site)
         and (p_priority is null or c.priority = p_priority)
         and (p_status is null or c.status = p_status)
         and (p_completude is null or l.completude = p_completude)
    ) q
  ), '[]'::jsonb);
end;
$$;

-- Counters kept apart, never summed into one score.
create or replace function public.web_protection_counters(p_site text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_coop text := public.web_require_protection();
begin
  return jsonb_build_object(
    'childrenWithIndices', (select count(*) from public.protection_cases c join public.protection_case_latest l on l.case_id = c.id
                             where c.cooperative_id = v_coop and (p_site is null or c.site_id = p_site) and l.resultat_travail = 'INDICES_A_VERIFIER'),
    'immediate', (select count(*) from public.protection_cases c
                   where c.cooperative_id = v_coop and (p_site is null or c.site_id = p_site) and c.priority = 'IMMEDIATE' and c.status <> 'CLOS'),
    'toQualify', (select count(*) from public.protection_cases c
                   where c.cooperative_id = v_coop and (p_site is null or c.site_id = p_site) and c.status = 'A_QUALIFIER'),
    'confirmedByPerson', (select count(*) from public.protection_cases c
                           where c.cooperative_id = v_coop and (p_site is null or c.site_id = p_site) and c.status in ('CONFIRME', 'EN_SUIVI') and c.qualified_by is not null),
    'schoolSupport', (select count(*) from public.protection_cases c
                       where c.cooperative_id = v_coop and (p_site is null or c.site_id = p_site) and c.priority = 'SOUTIEN_SCOLAIRE' and c.status <> 'CLOS'),
    'incompleteEvaluations', (select count(*) from (
                                select distinct on (e.household_response_id, e.member_row_id) e.completude
                                  from public.protection_evaluations e
                                 where e.cooperative_id = v_coop and (p_site is null or e.site_id = p_site)
                                 order by e.household_response_id, e.member_row_id, e.created_at desc) x
                              where x.completude in ('PARTIEL', 'NON_EVALUABLE')),
    'householdSignals', (select count(distinct coalesce(h.household_response_id, h.submission_key)) from public.protection_household_signals h
                          where h.cooperative_id = v_coop and (p_site is null or h.site_id = p_site)),
    'identityChecks', (select count(*) from public.protection_identity_checks i
                        where i.cooperative_id = v_coop and (p_site is null or i.site_id = p_site) and i.status = 'A_VERIFIER'),
    'divergences', (select count(*) from public.protection_evaluations e
                     where e.cooperative_id = v_coop and (p_site is null or e.site_id = p_site) and e.divergence)
  );
end;
$$;

-- One case, every evaluation with its reasons, the follow-up and the history. Logged.
create or replace function public.web_protection_case(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_coop text := public.web_require_protection();
  v_case public.protection_cases%rowtype;
  v_member jsonb;
begin
  select * into v_case from public.protection_cases where id = p_id and cooperative_id = v_coop;
  if not found then
    raise exception 'web_forbidden: unknown case' using errcode = '42501';
  end if;
  -- First name, sex and age from the household roster row: shown in the detail only.
  select row into v_member
    from public.survey_responses_remote h,
         jsonb_array_elements(coalesce(h.payload->'meta'->'rosters'->'hh_roster', '[]'::jsonb)) as row
   where h.id = v_case.household_response_id and row->>'rowId' = v_case.member_row_id
   limit 1;

  insert into public.web_access_log (cooperative_id, account_id, role, action, entity_id, detail)
  values (v_coop, auth.uid(), public.my_role(), 'protection_case_viewed', p_id::text, '{}'::jsonb);

  return jsonb_build_object(
    'id', v_case.id,
    'childRef', public.protection_child_ref(v_case.household_response_id, v_case.member_row_id),
    'memberRowId', v_case.member_row_id,
    'householdResponseId', v_case.household_response_id,
    'firstName', case when jsonb_typeof(v_member->'sourceValue') = 'string' then v_member->>'sourceValue' end,
    'sex', v_member->'answers'->'sex'->>'value',
    'ageAtHouseholdVisit', v_member->'answers'->'age'->'value',
    'siteId', v_case.site_id,
    'siteName', (select name from public.sites where id = v_case.site_id),
    'status', v_case.status,
    'priority', v_case.priority,
    'qualificationReason', v_case.qualification_reason,
    'qualifiedBy', (select full_name from public.profiles where id = v_case.qualified_by),
    'qualifiedAt', v_case.qualified_at,
    'assigneeId', v_case.assignee,
    'assigneeName', (select full_name from public.profiles where id = v_case.assignee),
    'dueOn', v_case.due_on,
    'createdAt', v_case.created_at,
    'evaluations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'responseId', e.response_id, 'responseRevision', e.response_revision,
        'templateKey', s.template_key, 'templateVersion', s.template_version, 'visitDate', s.visit_date,
        'agentName', ag.full_name, 'ruleSetVersion', e.rule_set_version, 'engineVersion', e.engine_version,
        'resultat', e.resultat_travail, 'priorite', e.priorite_protection, 'completude', e.completude,
        'mobile', e.evaluation, 'server', e.server_evaluation, 'divergence', e.divergence, 'divergenceDetail', e.divergence_detail,
        'createdAt', e.created_at
      ) order by e.created_at desc)
      from public.protection_evaluations e
      join public.protection_submissions s on s.key = e.submission_key
      left join public.profiles ag on ag.id = e.account_id
      where e.case_id = v_case.id), '[]'::jsonb),
    'householdSignals', coalesce((
      select jsonb_agg(distinct h.code) from public.protection_household_signals h
       where h.cooperative_id = v_coop and h.household_response_id = v_case.household_response_id), '[]'::jsonb),
    'followups', coalesce((
      select jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'plannedOn', f.planned_on, 'doneOn', f.done_on,
                                          'note', f.note, 'by', p.full_name, 'createdAt', f.created_at) order by f.created_at desc)
        from public.protection_followups f left join public.profiles p on p.id = f.created_by
       where f.case_id = v_case.id), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('kind', ev.kind, 'by', p.full_name, 'detail', ev.detail, 'at', ev.occurred_at) order by ev.occurred_at desc, ev.id desc)
        from public.protection_case_events ev left join public.profiles p on p.id = ev.actor
       where ev.case_id = v_case.id), '[]'::jsonb)
  );
end;
$$;

-- A person's decision, always with a written reason. Nothing is closed automatically.
create or replace function public.web_protection_qualify(p_id uuid, p_status text, p_reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_coop text := public.web_require_protection();
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_old text;
begin
  if p_status is null or p_status not in ('EN_VERIFICATION', 'CONFIRME', 'NON_CONFIRME', 'EN_SUIVI', 'CLOS') then
    raise exception 'web_invalid: Décision inconnue.' using errcode = '22023';
  end if;
  if v_reason is null or length(v_reason) < 10 then
    raise exception 'web_invalid: Expliquez la décision (au moins 10 caractères).' using errcode = '22023';
  end if;
  select status into v_old from public.protection_cases where id = p_id and cooperative_id = v_coop for update;
  if not found then
    raise exception 'web_forbidden: unknown case' using errcode = '42501';
  end if;
  update public.protection_cases
     set status = p_status, qualification_reason = left(v_reason, 2000), qualified_by = auth.uid(), qualified_at = now(), updated_at = now()
   where id = p_id;
  insert into public.protection_case_events (case_id, cooperative_id, kind, actor, detail)
  values (p_id, v_coop, 'qualification', auth.uid(), jsonb_build_object('from', v_old, 'to', p_status, 'reason', left(v_reason, 2000)));
  insert into public.web_access_log (cooperative_id, account_id, role, action, entity_id, detail)
  values (v_coop, auth.uid(), public.my_role(), 'protection_case_qualified', p_id::text, jsonb_build_object('to', p_status));
  return public.web_protection_case(p_id);
end;
$$;

create or replace function public.web_protection_assign(p_id uuid, p_assignee uuid, p_due date)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_coop text := public.web_require_protection();
begin
  if not exists (select 1 from public.protection_cases where id = p_id and cooperative_id = v_coop) then
    raise exception 'web_forbidden: unknown case' using errcode = '42501';
  end if;
  if p_assignee is not null and not exists (
    select 1 from public.profiles p where p.id = p_assignee and p.cooperative_id = v_coop
       and p.role in ('ADMIN', 'RESPONSABLE_DURABILITE', 'REFERENT_PROTECTION')
  ) then
    raise exception 'web_invalid: Cette personne ne peut pas suivre un dossier de protection.' using errcode = '22023';
  end if;
  update public.protection_cases set assignee = p_assignee, due_on = p_due, updated_at = now() where id = p_id;
  insert into public.protection_case_events (case_id, cooperative_id, kind, actor, detail)
  values (p_id, v_coop, 'assignation', auth.uid(), jsonb_build_object('assignee', p_assignee, 'dueOn', p_due));
  insert into public.web_access_log (cooperative_id, account_id, role, action, entity_id, detail)
  values (v_coop, auth.uid(), public.my_role(), 'protection_case_assigned', p_id::text, '{}'::jsonb);
  return public.web_protection_case(p_id);
end;
$$;

create or replace function public.web_protection_followup_add(p_id uuid, p_kind text, p_planned date, p_done date, p_note text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_coop text := public.web_require_protection();
begin
  if not exists (select 1 from public.protection_cases where id = p_id and cooperative_id = v_coop) then
    raise exception 'web_forbidden: unknown case' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('VISITE', 'ORIENTATION', 'SOUTIEN_SCOLAIRE', 'AUTRE') then
    raise exception 'web_invalid: Type de suivi inconnu.' using errcode = '22023';
  end if;
  if p_planned is null and p_done is null then
    raise exception 'web_invalid: Indiquez une date prévue ou réalisée.' using errcode = '22023';
  end if;
  insert into public.protection_followups (case_id, cooperative_id, kind, planned_on, done_on, note, created_by)
  values (p_id, v_coop, p_kind, p_planned, p_done, left(nullif(trim(coalesce(p_note, '')), ''), 2000), auth.uid());
  insert into public.protection_case_events (case_id, cooperative_id, kind, actor, detail)
  values (p_id, v_coop, 'suivi', auth.uid(), jsonb_build_object('kind', p_kind, 'plannedOn', p_planned, 'doneOn', p_done));
  insert into public.web_access_log (cooperative_id, account_id, role, action, entity_id, detail)
  values (v_coop, auth.uid(), public.my_role(), 'protection_followup_added', p_id::text, '{}'::jsonb);
  return public.web_protection_case(p_id);
end;
$$;

-- People who may follow a case.
create or replace function public.web_protection_staff()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'fullName', p.full_name, 'role', p.role) order by p.full_name), '[]'::jsonb)
    from public.profiles p
   where p.cooperative_id = public.web_require_protection()
     and p.role in ('ADMIN', 'RESPONSABLE_DURABILITE', 'REFERENT_PROTECTION');
$$;

create or replace function public.web_protection_identities()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', i.id, 'siteId', i.site_id, 'siteName', s.name, 'responseId', i.response_id, 'responseRevision', i.response_revision,
      'memberRowId', i.member_row_id, 'motif', i.motif, 'detail', i.detail, 'status', i.status,
      'resolution', i.resolution, 'createdAt', i.created_at) order by i.status, i.created_at desc), '[]'::jsonb)
    from public.protection_identity_checks i
    left join public.sites s on s.id = i.site_id
   where i.cooperative_id = public.web_require_protection();
$$;

create or replace function public.web_protection_identity_resolve(p_id uuid, p_note text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_coop text := public.web_require_protection();
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if v_note is null or length(v_note) < 10 then
    raise exception 'web_invalid: Expliquez la résolution (au moins 10 caractères).' using errcode = '22023';
  end if;
  update public.protection_identity_checks
     set status = 'RESOLU', resolution = left(v_note, 2000), resolved_by = auth.uid(), resolved_at = now()
   where id = p_id and cooperative_id = v_coop and status = 'A_VERIFIER';
  if not found then
    raise exception 'web_forbidden: unknown identity check' using errcode = '42501';
  end if;
  insert into public.web_access_log (cooperative_id, account_id, role, action, entity_id, detail)
  values (v_coop, auth.uid(), public.my_role(), 'protection_identity_resolved', p_id::text, '{}'::jsonb);
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'web_require_protection()', 'web_protection_me()', 'web_protection_queue(text, text, text, text)',
    'web_protection_counters(text)', 'web_protection_case(uuid)', 'web_protection_qualify(uuid, text, text)',
    'web_protection_assign(uuid, uuid, date)', 'web_protection_followup_add(uuid, text, date, date, text)',
    'web_protection_staff()', 'web_protection_identities()', 'web_protection_identity_resolve(uuid, text)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
