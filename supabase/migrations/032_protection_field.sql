-- 032 — Child protection: work on the assigned cases from the phone, without network
-- (mission « Suivi des cas de travail des enfants et remédiation », part of the mobile app).
--
-- LOCAL ONLY until the user says yes: never apply to the production project without that.
-- Needs 029 and 031 first (there is no 030). Useful only with a mobile app of the same version (a new APK, not built).
--
-- The phone gets two doors, both for the staff of 029 and only for the cases given to the person:
--   * web_protection_field_pull: the open cases assigned to the caller, with the little a visit needs.
--     No GPS point, telephone number, identity document, survey answer, note or history. A case that
--     is no longer in the list is deleted by the phone.
--   * web_protection_field_submit: one entry made offline (a visit, an answer, a measure moved
--     forward). It passes through the functions of 029, with their rights, their rules and their
--     version check. Nothing here confirms, closes, assigns or opens a case, or adds a measure.
--     Each entry has a key made by the phone: sending it twice records it once. If the case has
--     changed since the person read it, nothing is written and the phone shows them both versions.
-- A phone forgotten by an administrator (023) must erase its copy, and gets nothing more until the
-- person signs in again on it. Re-runnable.

-- 1. Tables -----------------------------------------------------------------------------------------
-- What was already received from a phone. Never the content of the entry, only its fingerprint.
create table if not exists public.protection_field_receipts (
  key uuid primary key,
  cooperative_id text not null,
  case_id uuid not null references public.protection_cases (id) on delete restrict,
  account_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('visit', 'fact', 'measure')),
  content_hash text not null,
  result_version integer not null,
  -- When the person wrote it on the phone, and when the server got it.
  recorded_at timestamptz,
  received_at timestamptz not null default now()
);
create index if not exists idx_protection_field_receipts_case on public.protection_field_receipts (case_id, received_at desc);

create table if not exists public.protection_device_erasures (
  installation_id text primary key,
  forgotten_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['protection_field_receipts', 'protection_device_erasures'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    -- Rule of 031. No right is given on these tables: this also holds if one is given by mistake later.
    perform public.close_to_portal_reader(format('public.%I', t)::regclass);
  end loop;
end $$;

-- The row of devices comes back at the next report of the phone: the order to erase must outlive it.
create or replace function public.protection_device_forgotten()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.protection_device_erasures (installation_id, forgotten_at) values (old.installation_id, clock_timestamp())
  on conflict (installation_id) do update set forgotten_at = excluded.forgotten_at;
  return old;
end;
$$;
drop trigger if exists protection_device_forgotten on public.devices;
create trigger protection_device_forgotten after delete on public.devices
  for each row execute function public.protection_device_forgotten();

alter table public.web_access_log drop constraint if exists web_access_log_action_check;
alter table public.web_access_log add constraint web_access_log_action_check check (action in (
  'response_detail', 'export', 'targets_set',
  'user_saved', 'campaign_created', 'campaign_closed',
  'site_saved', 'site_archived', 'sector_saved', 'sector_archived', 'site_coop_saved', 'site_coop_archived',
  'mapping_settings_saved', 'formation_created', 'formation_cancelled',
  'device_forgotten',
  'protection_case_viewed', 'protection_case_qualified', 'protection_case_assigned', 'protection_followup_added',
  'protection_identity_resolved', 'protection_identities_viewed', 'protection_measure_saved', 'protection_zone_set',
  'protection_fact_saved', 'protection_details_saved', 'protection_link_resolved', 'protection_share_viewed', 'protection_service_saved',
  'protection_case_downloaded',
  'agent_assigned'
))
  not valid;

-- 2. Small readers (never callable by a client) --------------------------------------------------------
-- Forgotten since the person signed in on this phone. The sign-in time is the one signed by the
-- server in the session (« amr »), not a date sent by the phone. Unknown: the phone stays blocked.
create or replace function public.protection_device_blocked(p_installation text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_forgotten timestamptz;
  v_signed_in timestamptz;
  v_amr jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb -> 'amr';
begin
  if p_installation is null or p_installation !~ '^[A-Za-z0-9-]{8,64}$' then
    raise exception 'web_invalid: Appareil inconnu.' using errcode = '22023';
  end if;
  select forgotten_at into v_forgotten from public.protection_device_erasures where installation_id = p_installation;
  if v_forgotten is null then
    return false;
  end if;
  select max(to_timestamp((x ->> 'timestamp')::double precision)) into v_signed_in
    from jsonb_array_elements(case when jsonb_typeof(v_amr) = 'array' then v_amr else '[]'::jsonb end) x
   where jsonb_typeof(x) = 'object' and x ->> 'timestamp' ~ '^[0-9]{1,12}$';
  return v_signed_in is null or v_signed_in <= v_forgotten;
end;
$$;

-- Open cases given to one person, with what a visit needs and nothing else. The stamp changes when
-- any of it changes: an unchanged case is not sent again.
create or replace function public.protection_field_cases(p_coop text, p_account uuid, p_only uuid)
returns table (id uuid, version integer, stamp text, content jsonb)
language sql
stable
security definer
set search_path = public
as $$
  with mine as (
    select c.* from public.protection_cases c
     where c.cooperative_id = p_coop and c.assignee = p_account and c.merged_into is null
       and c.status in ('A_QUALIFIER', 'EN_VERIFICATION', 'CONFIRME', 'EN_REMEDIATION', 'EN_SUIVI')
       and (p_only is null or c.id = p_only)
  ),
  state as materialized (
    select x.id, x.category, x.urgent, x.late, x.next_due, x.zone_key
      from public.protection_cases_at(p_coop, public.protection_today()) x where exists (select 1 from mine)
  ),
  full_case as (
    select c.id, c.version, jsonb_build_object(
      'id', c.id, 'version', c.version, 'childRef', public.protection_child_ref(c.household_response_id, c.member_row_id),
      'firstName', case when jsonb_typeof(r.row -> 'sourceValue') = 'string' then r.row ->> 'sourceValue' end,
      'sex', public.protection_answer(r.row, 'sex') #>> '{}', 'ageAtHouseholdVisit', public.protection_age(r.row),
      'siteName', (select s.name from public.sites s where s.id = c.site_id),
      'secteurName', public.protection_sector_name(p_coop, pl.id), 'zoneName', (select z.name from public.protection_zones(p_coop) z where z.zone_key = a.zone_key),
      'planterCode', pl.code, 'planterName', public.protection_planter_name(pl.nom, pl.prenoms),
      'status', c.status, 'priority', c.priority, 'category', a.category, 'urgent', a.urgent, 'late', a.late, 'nextDue', a.next_due, 'dueOn', c.due_on,
      'restricted', c.restricted, 'may', jsonb_build_object('qualify', public.protection_may('QUALIFIER'), 'support', public.protection_may('ACCOMPAGNER')),
      'identifiedOn', c.identified_on, 'cycle', c.cycle, 'cycleStartedOn', c.cycle_started_on, 'followupState', c.followup_state,
      'householdSignals', coalesce((select jsonb_agg(distinct h.code) from public.protection_household_signals h
         where h.cooperative_id = p_coop and h.household_response_id = c.household_response_id), '[]'::jsonb),
      -- Rules only, never the sentence of the survey.
      'motifs', coalesce((
        select jsonb_agg(distinct jsonb_build_object('regle', m ->> 'regle', 'activite', m ->> 'activite', 'on', last.visited))
          from (select distinct on (e.response_id) coalesce(e.server_evaluation, e.evaluation) as evaluation, coalesce(sub.visit_date, e.created_at)::date as visited
                  from public.protection_evaluations e left join public.protection_submissions sub on sub.key = e.submission_key
                 where e.case_id in (select g.id from public.protection_cases g where g.id = c.id or g.merged_into = c.id)
                 order by e.response_id, e.response_revision desc) last,
               jsonb_array_elements(coalesce(last.evaluation -> 'motifs', '[]'::jsonb)) m
         where m ->> 'regle' not in ('PE08', 'PE10')), '[]'::jsonb),
      -- Latest answer to each question, without the note.
      'facts', coalesce((
        select jsonb_agg(jsonb_build_object('key', f.key, 'value', f.value, 'factOn', f.fact_on, 'origin', f.origin) order by f.key)
          from (select distinct on (x.key) x.* from public.protection_case_facts x where x.case_id = c.id order by x.key, x.created_at desc, x.id desc) f), '[]'::jsonb),
      'measures', coalesce((
        select jsonb_agg(jsonb_build_object('id', x.id, 'code', x.code, 'title', x.title, 'essential', x.essential, 'status', x.status, 'ownerName', coalesce(o.full_name, x.owner_name),
                 'objective', x.objective, 'provider', x.provider, 'dueOn', x.due_on, 'nextCheckOn', x.next_check_on, 'effectiveOn', x.effective_on, 'result', x.result, 'blockReason', x.block_reason)
               order by x.created_at, x.code, x.id)
          from public.protection_measures x left join public.profiles o on o.id = x.owner_id
         where x.case_id = c.id and x.cycle = c.cycle and x.status <> 'ECARTEE'), '[]'::jsonb),
      'followups', coalesce((
        select jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'plannedOn', f.planned_on, 'doneOn', f.done_on, 'inPerson', f.in_person, 'childInterviewed', f.child_interviewed, 'finding', f.finding, 'dangerNow', f.danger_now)
               order by coalesce(f.done_on, f.planned_on) desc, f.created_at desc, f.id)
          from public.protection_followups f where f.case_id = c.id and f.cycle = c.cycle), '[]'::jsonb)
    ) as content
    from mine c
    left join state a on a.id = c.id
    left join public.survey_responses_remote h on h.id = c.household_response_id
    left join public.planteurs pl on pl.id = h.target_id and pl.cooperative_id = p_coop
    left join lateral (
      select x as row from jsonb_array_elements(coalesce(h.payload -> 'meta' -> 'rosters' -> 'hh_roster', '[]'::jsonb)) x where x ->> 'rowId' = c.member_row_id limit 1
    ) r on true
  )
  select f.id, f.version, md5(f.content::text), f.content from full_case f;
$$;

-- 3. Download -----------------------------------------------------------------------------------------------
-- p_known: { "<case id>": "<stamp>" }, what the phone already has. A case whose stamp is the same comes
-- back without content; a case missing from the answer must be deleted by the phone.
create or replace function public.web_protection_field_pull(p_installation text, p_known jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_coop text := public.web_require_protection();
  v_cases jsonb;
begin
  if public.protection_device_blocked(p_installation) then
    return jsonb_build_object('status', 'EFFACER');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'stamp', x.stamp, 'content', case when p_known ->> x.id::text is distinct from x.stamp then x.content end) order by x.id), '[]'::jsonb)
    into v_cases from public.protection_field_cases(v_coop, auth.uid(), null) x;
  insert into public.web_access_log (cooperative_id, account_id, role, action, entity_id, detail)
  select v_coop, auth.uid(), public.my_role(), 'protection_case_downloaded', x ->> 'id', '{}'::jsonb
    from jsonb_array_elements(v_cases) x where jsonb_typeof(x -> 'content') = 'object';
  return jsonb_build_object('status', 'OK', 'today', public.protection_today(), 'cases', v_cases);
end;
$$;

-- 4. One entry made on the phone --------------------------------------------------------------------------
-- p_key: made once by the phone for this entry. p_version: the version of the case the person had read.
-- p_item: the visit planned earlier or the measure, null for a new visit or an answer.
-- Answer « status »: ENREGISTRE, DEJA_RECU (same key, nothing written twice), CONFLIT (nothing written,
-- the case has changed), PLUS_CONFIE (nothing written, the case is someone else's now), EFFACER.
create or replace function public.web_protection_field_submit(
  p_installation text, p_key uuid, p_case uuid, p_version integer, p_type text, p_item uuid, p_data jsonb, p_recorded_at timestamptz
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_coop text := public.web_require_protection();
  v_seen public.protection_field_receipts%rowtype;
  v_hash text := md5(concat_ws('|', p_case, p_type, p_item, coalesce(p_data, '{}'::jsonb)::text));
  v_version integer;
  v_status text := 'ENREGISTRE';
  x record;
begin
  if public.protection_device_blocked(p_installation) then
    return jsonb_build_object('status', 'EFFACER');
  end if;
  if p_key is null or p_case is null or coalesce(p_type, '') not in ('visit', 'fact', 'measure') or jsonb_typeof(p_data) is distinct from 'object'
     or (p_type = 'measure' and p_item is null) then
    raise exception 'web_invalid: Saisie incomplète.' using errcode = '22023';
  end if;
  -- Two copies of the same entry sent at the same time wait for each other.
  perform pg_advisory_xact_lock(hashtextextended('protection_field:' || p_key::text, 0));
  select * into v_seen from public.protection_field_receipts where key = p_key;
  if found then
    if v_seen.account_id <> auth.uid() then
      raise exception 'web_forbidden: unknown entry' using errcode = '42501';
    end if;
    if v_seen.content_hash <> v_hash then
      raise exception 'web_invalid: Cette saisie a déjà été reçue avec un autre contenu.' using errcode = '22023';
    end if;
    v_status := 'DEJA_RECU';
    v_version := v_seen.result_version;
  else
    -- Locked before the version is read: a change made at the same moment on the portal is seen.
    select c.version into v_version from public.protection_cases c
     where c.id = p_case and c.cooperative_id = v_coop and c.assignee = auth.uid() and c.merged_into is null
       and c.status in ('A_QUALIFIER', 'EN_VERIFICATION', 'CONFIRME', 'EN_REMEDIATION', 'EN_SUIVI')
       for update;
    if not found then
      return jsonb_build_object('status', 'PLUS_CONFIE');
    end if;
    if p_version is distinct from v_version then
      v_status := 'CONFLIT';
    else
      if p_type = 'visit' then
        perform public.web_protection_visit_save(p_case, p_version, p_item, p_data);
      elsif p_type = 'fact' then
        perform public.web_protection_fact_save(p_case, p_version, p_data);
      else
        perform public.web_protection_measure_save(p_case, p_version, p_item, p_data);
      end if;
      select c.version into v_version from public.protection_cases c where c.id = p_case;
      insert into public.protection_field_receipts (key, cooperative_id, case_id, account_id, kind, content_hash, result_version, recorded_at)
      values (p_key, v_coop, p_case, auth.uid(), p_type, v_hash, v_version, least(p_recorded_at, now()));
    end if;
  end if;
  select * into x from public.protection_field_cases(v_coop, auth.uid(), p_case);
  if v_status = 'CONFLIT' and x.id is not null then
    insert into public.web_access_log (cooperative_id, account_id, role, action, entity_id, detail)
    values (v_coop, auth.uid(), public.my_role(), 'protection_case_downloaded', p_case::text, '{}'::jsonb);
  end if;
  return jsonb_build_object('status', v_status, 'version', v_version, 'stamp', x.stamp, 'content', x.content);
end;
$$;

-- 5. Rights -----------------------------------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array['protection_device_forgotten()', 'protection_device_blocked(text)', 'protection_field_cases(text, uuid, uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['web_protection_field_pull(text, jsonb)', 'web_protection_field_submit(text, uuid, uuid, integer, text, uuid, jsonb, timestamptz)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
