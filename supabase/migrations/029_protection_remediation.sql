-- 029 — Child protection: follow-up of child-labour cases and remediation
-- (mission « Suivi des cas de travail des enfants et remédiation », 2026-12-28).
--
-- LOCAL ONLY until the user says yes: never apply to the production project without that.
-- Needs 024 to 026 first. Apply it together with the portal of the same version: it replaces
-- web_protection_queue, web_protection_counters and web_protection_followup_add.
--
-- One case per child, as before (024). What is new:
--   * statuses: A_QUALIFIER (« À confirmer »), EN_VERIFICATION, CONFIRME, EN_REMEDIATION, EN_SUIVI,
--     RESOLU, NON_CONFIRME. CLOS stays readable for old rows but nobody can choose it any more.
--     Every change goes through web_protection_decide: allowed transitions, version check, written
--     reason. The history (protection_case_events) gives the status of a case on any past day;
--   * place of the facts, chosen by a person and kept in history. Never guessed from the home of the
--     planter or from the GPS of the agent: until then the case is in « Zone à préciser »;
--   * verified facts (questions asked by the staff), measures of the individual plan, follow-up
--     visits, and the closing rule: two visits in a row, in person with the child, 3 to 6 calendar
--     months apart, without child labour, and nothing left open;
--   * restricted cases (constraint, trafficking, violence): opened only by the specialised circuit;
--   * links between two cases that may be the same child: a person decides, nothing is merged alone;
--   * web_protection_share: figures by zone with small numbers masked by the server.
-- The measures are proposed by packages/clmrs-engine/src/individual/remediation.ts and kept here only
-- when a person decides. Nothing the phones call changes. Re-runnable.

-- 1. Tables -----------------------------------------------------------------------------------------
alter table public.protection_cases
  add column if not exists version integer not null default 1,
  add column if not exists child_key uuid,
  add column if not exists merged_into uuid references public.protection_cases (id) on delete restrict,
  add column if not exists restricted boolean not null default false,
  -- Reception is created_at. The other dates are kept apart and never recomputed at sync.
  add column if not exists identified_on date,
  add column if not exists complaint_on date,
  add column if not exists audit_last_day date,
  add column if not exists confirmed_at timestamptz,
  add column if not exists confirmed_by uuid references auth.users (id) on delete set null,
  add column if not exists resolved_at timestamptz,
  add column if not exists resolved_by uuid references auth.users (id) on delete set null,
  -- A reopened case starts a new cycle: earlier visits no longer count for closing.
  add column if not exists cycle integer not null default 1,
  add column if not exists cycle_started_on date,
  add column if not exists followup_state text not null default 'NORMAL',
  add column if not exists followup_state_note text,
  add column if not exists plan_views jsonb;
update public.protection_cases set child_key = id where child_key is null;
alter table public.protection_cases drop constraint if exists protection_cases_followup_state_check;
alter table public.protection_cases add constraint protection_cases_followup_state_check
  check (followup_state in ('NORMAL', 'SUIVI_IMPOSSIBLE', 'TRANSFERE'));
alter table public.protection_cases drop constraint if exists protection_cases_status_check;
alter table public.protection_cases add constraint protection_cases_status_check
  check (status in ('A_QUALIFIER', 'EN_VERIFICATION', 'CONFIRME', 'EN_REMEDIATION', 'EN_SUIVI', 'RESOLU', 'NON_CONFIRME', 'CLOS'));

alter table public.protection_case_events drop constraint if exists protection_case_events_kind_check;
alter table public.protection_case_events add constraint protection_case_events_kind_check
  check (kind in ('ouvert', 'evaluation', 'divergence', 'qualification', 'assignation', 'suivi', 'mesure', 'zone', 'fait', 'dossier', 'lien'));

-- Place of the facts. The latest row is the current one; the others are its history.
create table if not exists public.protection_case_zones (
  id bigint generated always as identity primary key,
  case_id uuid not null references public.protection_cases (id) on delete restrict,
  cooperative_id text not null,
  -- « village:<id> », « secteur:<id> » or « site:<id> » of the reference tables; null: still to specify.
  zone_key text,
  other_places text,
  chosen_by uuid references auth.users (id) on delete set null,
  chosen_at timestamptz not null default now()
);
create index if not exists idx_protection_case_zones on public.protection_case_zones (case_id, chosen_at desc);

-- Answers of the staff to the questions of the catalogue. Append-only: the latest answer counts.
create table if not exists public.protection_case_facts (
  id bigint generated always as identity primary key,
  case_id uuid not null references public.protection_cases (id) on delete restrict,
  cooperative_id text not null,
  key text not null check (key ~ '^[a-z_]{3,40}$'),
  value text not null check (value in ('OUI', 'NON', 'INCONNU')),
  fact_on date not null,
  origin text not null check (origin in ('ENFANT', 'ADULTE', 'ECOLE', 'OBSERVATION', 'DOCUMENT', 'COMITE', 'AUTRE')),
  note text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists idx_protection_case_facts on public.protection_case_facts (case_id, key, created_at desc);

-- Individual plan. A proposal is not a row: it exists here once a person keeps it or sets it aside.
create table if not exists public.protection_measures (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.protection_cases (id) on delete restrict,
  cooperative_id text not null,
  cycle integer not null default 1,
  code text not null check (code = 'AUTRE' or code ~ '^[A-Z][0-9]{2}$'),
  -- Text as it was shown that day: a later catalogue never rewrites the file.
  title text not null,
  reasons jsonb not null default '[]'::jsonb,
  policy_version text not null,
  essential boolean not null default false,
  status text not null check (status in ('PLANIFIEE', 'EN_COURS', 'BLOQUEE', 'REALISEE', 'VERIFIEE', 'ECARTEE')),
  owner_id uuid references auth.users (id) on delete set null,
  owner_name text,
  beneficiary text,
  objective text,
  provider text,
  due_on date,
  next_check_on date,
  effective_on date,
  -- FCFA. Unknown stays null, never 0.
  cost_estimated numeric check (cost_estimated >= 0),
  cost_actual numeric check (cost_actual >= 0),
  result text,
  block_reason text,
  set_aside_reason text,
  replacement text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
create index if not exists idx_protection_measures_case on public.protection_measures (case_id, created_at);
create unique index if not exists uq_protection_measures_open
  on public.protection_measures (case_id, code) where status in ('PLANIFIEE', 'EN_COURS', 'BLOQUEE', 'REALISEE') and code <> 'AUTRE';

-- Follow-up visits: the table of 024 with what a visit must record.
alter table public.protection_followups
  add column if not exists cycle integer not null default 1,
  add column if not exists in_person boolean,
  add column if not exists child_interviewed boolean,
  add column if not exists finding text,
  add column if not exists work_elsewhere boolean,
  add column if not exists danger_now boolean,
  add column if not exists needs_open boolean,
  add column if not exists contradiction boolean,
  add column if not exists schooling text,
  add column if not exists support text,
  add column if not exists next_steps text,
  add column if not exists updated_at timestamptz;
alter table public.protection_followups drop constraint if exists protection_followups_kind_check;
alter table public.protection_followups add constraint protection_followups_kind_check
  check (kind in ('VISITE', 'SECURITE', 'ORIENTATION', 'SOUTIEN_SCOLAIRE', 'AUTRE'));
alter table public.protection_followups drop constraint if exists protection_followups_finding_check;
alter table public.protection_followups add constraint protection_followups_finding_check
  check (finding is null or finding in ('ABSENCE', 'PERSISTE', 'INDETERMINE'));

-- Two cases of the same household head in two different household surveys: maybe the same child.
create table if not exists public.protection_case_links (
  id uuid primary key default gen_random_uuid(),
  cooperative_id text not null,
  case_id uuid not null references public.protection_cases (id) on delete restrict,
  other_id uuid not null references public.protection_cases (id) on delete restrict,
  status text not null default 'A_VERIFIER' check (status in ('A_VERIFIER', 'MEME_DOSSIER', 'AUTRE_EPISODE', 'AUTRE_ENFANT')),
  note text,
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  unique (case_id, other_id)
);

-- Services a person has really checked (health centre, civil registry, school…). Without a line here a
-- proposal says « Partenaire à rechercher » and never counts as help received.
create table if not exists public.protection_services (
  id uuid primary key default gen_random_uuid(),
  cooperative_id text not null,
  kind text not null check (kind in ('PROTECTION', 'SANTE', 'PSYCHOSOCIAL', 'ETAT_CIVIL', 'ECOLE', 'FORMATION', 'TRANSPORT', 'AIDE_SOCIALE', 'ECONOMIE', 'GARDE', 'MAIN_OEUVRE')),
  name text not null,
  area text,
  contact text,
  checked_on date not null,
  checked_by uuid references auth.users (id) on delete set null,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

-- Who may do what. Validated for SCPB on 2026-12-28; one row to add or remove, no code to change.
create table if not exists public.protection_permissions (
  action text not null check (action in ('QUALIFIER', 'ACCOMPAGNER', 'CLOTURER', 'SPECIALISE', 'AGREGE')),
  role text not null,
  primary key (action, role)
);
insert into public.protection_permissions (action, role)
select a, r from unnest(array['QUALIFIER', 'ACCOMPAGNER', 'CLOTURER', 'AGREGE']) a, unnest(array['ADMIN', 'RESPONSABLE_DURABILITE', 'REFERENT_PROTECTION']) r
 where not exists (select 1 from public.protection_permissions)
union all
select 'SPECIALISE', 'REFERENT_PROTECTION' where not exists (select 1 from public.protection_permissions);

do $$
declare t text;
begin
  foreach t in array array['protection_case_zones', 'protection_case_facts', 'protection_measures', 'protection_case_links', 'protection_services', 'protection_permissions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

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
  'agent_assigned'
))
  not valid;

-- 2. Cases decided before this migration --------------------------------------------------------------
update public.protection_cases c
   set confirmed_at = d.occurred_at, confirmed_by = d.actor
  from (
    select distinct on (e.case_id) e.case_id, e.occurred_at, e.actor, e.detail ->> 'to' as decision
      from public.protection_case_events e
     where e.kind = 'qualification' and e.detail ->> 'to' in ('CONFIRME', 'NON_CONFIRME')
     order by e.case_id, e.occurred_at desc, e.id desc
  ) d
 where d.case_id = c.id and d.decision = 'CONFIRME' and c.confirmed_at is null and c.status <> 'NON_CONFIRME';
-- « En suivi » without any confirmation meant « being looked at »: now it means a confirmed case.
with moved as (
  update public.protection_cases set status = 'EN_VERIFICATION', updated_at = now()
   where status = 'EN_SUIVI' and confirmed_at is null returning id, cooperative_id
)
insert into public.protection_case_events (case_id, cooperative_id, kind, detail)
select id, cooperative_id, 'qualification', jsonb_build_object('from', 'EN_SUIVI', 'to', 'EN_VERIFICATION', 'reason', 'Reprise de l''ancien statut (migration 029) : cas pas encore confirmé.') from moved;

-- 3. Small readers (never callable by a client) --------------------------------------------------------
create or replace function public.protection_today()
returns date language sql stable as $$ select (now() at time zone 'Africa/Douala')::date $$;

-- First instant after the given day in Douala: « à la fin de la journée ».
create or replace function public.protection_day_end(p_day date)
returns timestamptz language sql immutable as $$ select (p_day + 1)::timestamp at time zone 'Africa/Douala' $$;

-- Active answer of a stored roster row (a hidden branch is never read).
create or replace function public.protection_answer(p_row jsonb, p_key text)
returns jsonb
language sql
immutable
as $$
  select case when p_row -> 'answers' -> p_key -> 'activity' ->> 'active' is distinct from 'false'
              then p_row -> 'answers' -> p_key -> 'value' end;
$$;

-- Age in completed years; codes such as 9888 (« ne sait pas ») are unknown, never an age.
create or replace function public.protection_age(p_row jsonb)
returns integer
language sql
immutable
as $$
  select case when a.v ~ '^[0-9]{1,3}(\.[0-9]+)?$' then case when a.v::numeric < 120 then floor(a.v::numeric)::integer end end
    from (select public.protection_answer(p_row, 'age') #>> '{}' as v) a;
$$;

create or replace function public.protection_planter_name(p_nom text, p_prenoms text)
returns text language sql immutable as $$ select nullif(trim(coalesce(p_nom, '') || ' ' || coalesce(p_prenoms, '')), '') $$;

create or replace function public.protection_sector_name(p_coop text, p_planteur text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(nullif(x.payload ->> 'name', ''), nullif(x.payload ->> 'code', ''))
    from public.planteurs p join public.secteurs x on x.id = p.payload ->> 'secteurId' and x.cooperative_id = p_coop
   where p.id = p_planteur and p.cooperative_id = p_coop;
$$;

create or replace function public.protection_may(p_action text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.protection_permissions p where p.action = p_action and p.role = public.my_role());
$$;

-- A restricted case: the specialised circuit and the person it is given to. Without any referent in
-- the cooperative, the administrator, so that a child in danger is never left to nobody.
create or replace function public.protection_may_open(p_restricted boolean, p_assignee uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  -- Never null: a restricted case without anyone in charge is closed, not « unknown ».
  select not coalesce(p_restricted, true) or public.protection_may('SPECIALISE') or coalesce(p_assignee = auth.uid(), false)
      or (coalesce(public.my_role() = 'ADMIN', false) and not exists (
            select 1 from public.profiles r join public.protection_permissions p on p.action = 'SPECIALISE' and p.role = r.role
             where r.cooperative_id = public.my_cooperative_id()));
$$;

-- Places a person can choose, from the reference tables only (two villages of the same name have two ids).
create or replace function public.protection_zones(p_coop text)
returns table (zone_key text, kind text, name text, region text, department text, district text, site_id text, site_name text)
language sql
stable
security definer
set search_path = public
as $$
  select 'village:' || v.id, 'VILLAGE', coalesce(nullif(v.payload ->> 'name', ''), nullif(v.payload ->> 'nom', ''), v.id),
         coalesce(v.payload ->> 'adminRegion', v.payload ->> 'admin_region'), coalesce(v.payload ->> 'adminDepartment', v.payload ->> 'admin_department'),
         coalesce(v.payload ->> 'adminArrondissement', v.payload ->> 'admin_arrondissement'), null, null
    from public.villages v where v.cooperative_id = p_coop and v.status = 'active'
  union all
  select 'secteur:' || x.id, 'SECTEUR', coalesce(nullif(x.payload ->> 'name', ''), nullif(x.payload ->> 'code', ''), x.id), null, null, null, x.site_id, s.name
    from public.secteurs x left join public.sites s on s.id = x.site_id where x.cooperative_id = p_coop and x.status = 'active'
  union all
  select 'site:' || s.id, 'SITE', s.name, null, null, null, s.id, s.name
    from public.sites s where s.cooperative_id = p_coop and s.status = 'active';
$$;

-- 4. State of every case at the end of a day: the only source of the figures, the zones and the list --
drop function if exists public.protection_cases_at(text, date);
create or replace function public.protection_cases_at(p_coop text, p_ref date)
returns table (
  id uuid, child_key uuid, child_ref text, status text, first_confirmed_at timestamptz, status_at timestamptz,
  category text, priority text, urgent boolean, zone_key text, site_id text, site_cooperative_id text, campaign_id text,
  assignee uuid, restricted boolean, followup_state text, created_at timestamptz, has_plan boolean, measures_total integer,
  measures_verified integer, next_due date, late boolean, rules text[], review boolean
)
language sql
stable
security definer
set search_path = public
as $$
  with cut as (select public.protection_day_end(p_ref) as t),
  base as (
    select c.*, coalesce(st.to_status, 'A_QUALIFIER') as st_status, coalesce(st.occurred_at, c.created_at) as st_at, fc.first_at
      from public.protection_cases c
      cross join cut
      -- Last decision taken by the end of that day, whatever happened later.
      left join lateral (
        select e.detail ->> 'to' as to_status, e.occurred_at from public.protection_case_events e
         where e.case_id = c.id and e.kind = 'qualification' and e.occurred_at < cut.t
         order by e.occurred_at desc, e.id desc limit 1
      ) st on true
      left join lateral (
        select min(e.occurred_at) as first_at from public.protection_case_events e
         where e.case_id = c.id and e.kind = 'qualification' and e.detail ->> 'to' = 'CONFIRME' and e.occurred_at < cut.t
      ) fc on true
     where c.cooperative_id = p_coop and c.merged_into is null and c.created_at < cut.t
  ),
  facts as (
    select b.id,
           coalesce(ev.priority, b.priority) as priority, ev.last_signal_at,
           coalesce(ev.work_sign, false) as work_sign, ev.rules, z.zone_key, m.has_plan, m.total, m.verified, m.next_due as measure_due, m.danger_controlled,
           v.next_planned, v.last_visit, coalesce(v.last_danger, false) or coalesce(f.value = 'OUI', false) as danger_said
      from base b
      cross join cut
      left join lateral (
        select (array_agg(e.priorite_protection order by public.protection_priority_rank(e.priorite_protection) desc))[1] as priority,
               bool_or(e.resultat_travail = 'INDICES_A_VERIFIER') as work_sign,
               max(e.created_at) filter (where public.protection_needs_case(e.resultat_travail, e.priorite_protection) and e.priorite_protection <> 'SOUTIEN_SCOLAIRE') as last_signal_at,
               (select array_agg(distinct m ->> 'regle') from public.protection_evaluations e2, jsonb_array_elements(coalesce(coalesce(e2.server_evaluation, e2.evaluation) -> 'motifs', '[]'::jsonb)) m
                 where e2.case_id in (select g.id from public.protection_cases g where g.id = b.id or g.merged_into = b.id)
                   and e2.created_at < cut.t and m ->> 'regle' not in ('PE08', 'PE10')) as rules
          from public.protection_evaluations e
         where e.case_id in (select g.id from public.protection_cases g where g.id = b.id or g.merged_into = b.id) and e.created_at < cut.t
      ) ev on true
      left join lateral (
        select x.zone_key from public.protection_case_zones x where x.case_id = b.id and x.chosen_at < cut.t order by x.chosen_at desc, x.id desc limit 1
      ) z on true
      left join lateral (
        select bool_or(x.status <> 'ECARTEE') as has_plan, count(*) filter (where x.status <> 'ECARTEE')::integer as total,
               count(*) filter (where x.status = 'VERIFIEE')::integer as verified,
               min(x.due_on) filter (where x.status in ('PLANIFIEE', 'EN_COURS', 'BLOQUEE')) as next_due,
               bool_or(x.code = 'P01' and x.status = 'VERIFIEE') as danger_controlled
          from public.protection_measures x where x.case_id = b.id and x.cycle = b.cycle and x.created_at < cut.t
      ) m on true
      left join lateral (
        select min(x.planned_on) filter (where x.planned_on is not null and (x.done_on is null or x.done_on > p_ref)) as next_planned,
               max(x.done_on) filter (where x.kind = 'VISITE' and x.in_person and x.child_interviewed and x.done_on <= p_ref) as last_visit,
               (array_agg(x.danger_now order by x.done_on desc, x.created_at desc) filter (where x.finding is not null and x.done_on <= p_ref))[1] as last_danger
          from public.protection_followups x
         where x.case_id = b.id and x.cycle = b.cycle and x.kind in ('VISITE', 'SECURITE') and x.created_at < cut.t
      ) v on true
      left join lateral (
        select x.value from public.protection_case_facts x where x.case_id = b.id and x.key = 'danger_en_cours' and x.created_at < cut.t order by x.created_at desc, x.id desc limit 1
      ) f on true
  ),
  state as (
    select b.*, f.priority as prio, f.rules as rule_codes, f.zone_key as zkey, f.work_sign, f.last_signal_at, f.has_plan as planned, f.total, f.verified, f.measure_due,
           f.next_planned, f.danger_said, f.danger_controlled,
           b.st_status in ('CONFIRME', 'EN_REMEDIATION', 'EN_SUIVI') as open_confirmed,
           -- ICI: a visit every 3 to 6 months after the identification, then after each visit.
           (greatest(coalesce(b.cycle_started_on, b.identified_on, b.created_at::date), f.last_visit) + interval '6 months')::date as visit_limit
      from base b join facts f on f.id = b.id
  )
  select s.id, coalesce(s.child_key, s.id), public.protection_child_ref(s.household_response_id, s.member_row_id), s.st_status, s.first_at, s.st_at,
         -- TRAVAIL: a sign of work was established, or a person confirmed it. PROTECTION: a danger, but the
         -- child's part in the task (or the age) is not established. SOCIAL: a need without sign of work.
         case when s.work_sign or s.st_status in ('CONFIRME', 'EN_REMEDIATION', 'EN_SUIVI', 'RESOLU') then 'TRAVAIL'
              when s.prio in ('IMMEDIATE', 'ELEVEE') then 'PROTECTION' else 'SOCIAL' end,
         s.prio,
         s.st_status not in ('RESOLU', 'NON_CONFIRME', 'CLOS') and (s.danger_said or (s.prio = 'IMMEDIATE' and not coalesce(s.danger_controlled, false))),
         s.zkey, s.site_id, pl.payload ->> 'siteCooperativeId', coalesce(h.campaign_id, r.campaign_id),
         s.assignee, s.restricted, s.followup_state, s.created_at, coalesce(s.planned, false), coalesce(s.total, 0), coalesce(s.verified, 0),
         case when s.open_confirmed then least(s.next_planned, s.measure_due, s.due_on, s.visit_limit)
              when s.st_status in ('A_QUALIFIER', 'EN_VERIFICATION') then s.due_on end,
         s.open_confirmed and (coalesce(s.next_planned < p_ref, false) or s.visit_limit < p_ref),
         coalesce(s.rule_codes, '{}'),
         -- A new sign after « résolu » or « non confirmé »: a person must look again.
         s.st_status in ('RESOLU', 'NON_CONFIRME', 'CLOS') and coalesce(s.last_signal_at > s.st_at, false)
    from state s
    left join public.survey_responses_remote h on h.id = s.household_response_id
    left join lateral (select x.campaign_id, x.target_id from public.protection_evaluations e join public.survey_responses_remote x on x.id = e.response_id
                        where e.case_id = s.id order by e.created_at limit 1) r on true
    left join public.planteurs pl on pl.id = coalesce(h.target_id, r.target_id) and pl.cooperative_id = p_coop;
$$;

-- 5. Dashboard: figures, flows, zones and one page of the list, all from the same filtered cases -------
-- p_filters: { zone, siteId, siteCooperativeId, campaignId, status, rule, assigneeId, late, q }.
--   zone: « AUCUNE » for « Zone à préciser »; assigneeId: « AUCUN » for nobody.
-- p_view: the list to show; its total is always the figure of the same name.
drop function if exists public.web_protection_queue(text, text, text, text);
drop function if exists public.web_protection_counters(text);
create or replace function public.web_protection_board(p_ref date, p_from date, p_to date, p_filters jsonb, p_view text, p_page integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_coop text := public.web_require_protection();
  v_ref date := least(coalesce(p_ref, public.protection_today()), public.protection_today());
  v_to date := least(coalesce(p_to, v_ref), v_ref);
  v_from date := least(coalesce(p_from, date_trunc('month', v_to)::date), v_to);
  f jsonb := coalesce(p_filters, '{}'::jsonb);
  v_size constant integer := 50;
  v_site text := nullif(f ->> 'siteId', '');
  v_result jsonb;
begin
  with rows as materialized (
    select a.*, public.protection_may_open(a.restricted, a.assignee) as may_open from public.protection_cases_at(v_coop, v_ref) a
  ),
  scoped as materialized (
    select * from rows a
     where (nullif(f ->> 'zone', '') is null or (f ->> 'zone' = 'AUCUNE' and a.zone_key is null) or a.zone_key = f ->> 'zone')
       and (v_site is null or a.site_id = v_site)
       and (nullif(f ->> 'siteCooperativeId', '') is null or a.site_cooperative_id = f ->> 'siteCooperativeId')
       and (nullif(f ->> 'campaignId', '') is null or a.campaign_id = f ->> 'campaignId')
       and (nullif(f ->> 'status', '') is null or a.status = f ->> 'status')
       -- A restricted case never answers a filter on its reason to someone who cannot open it.
       and (nullif(f ->> 'rule', '') is null or (a.may_open and f ->> 'rule' = any (a.rules)))
       and (nullif(f ->> 'assigneeId', '') is null or (f ->> 'assigneeId' = 'AUCUN' and a.assignee is null) or a.assignee::text = f ->> 'assigneeId')
       and (f ->> 'late' is distinct from 'true' or a.late)
       and (nullif(trim(f ->> 'q'), '') is null or a.child_ref ilike '%' || replace(replace(trim(f ->> 'q'), '%', ''), '_', '') || '%')
  ),
  tagged as materialized (
    select s.*,
           s.category = 'TRAVAIL' and s.status in ('A_QUALIFIER', 'EN_VERIFICATION') as v_to_confirm,
           s.status in ('CONFIRME', 'EN_REMEDIATION', 'EN_SUIVI') as v_open,
           s.status = 'RESOLU' as v_resolved
      from scoped s
  ),
  viewed as materialized (
    select * from tagged t
     where case coalesce(p_view, 'OUVERTS')
             when 'A_CONFIRMER' then t.v_to_confirm
             when 'OUVERTS' then t.v_open
             when 'RESOLUS' then t.v_resolved
             when 'TOUS_CONFIRMES' then t.v_open or t.v_resolved
             when 'URGENCES' then t.urgent
             when 'SANS_PLAN' then t.v_open and not t.has_plan
             when 'RETARD' then t.late
             when 'PROTECTION' then t.category = 'PROTECTION' and t.status not in ('NON_CONFIRME', 'CLOS')
             when 'SOCIAL' then t.category = 'SOCIAL' and t.status not in ('NON_CONFIRME', 'CLOS')
             when 'A_REVOIR' then t.review
             when 'REPRISE' then t.followup_state <> 'NORMAL' and t.v_open
             when 'NON_CONFIRMES' then t.status in ('NON_CONFIRME', 'CLOS')
             else true end
  ),
  kids as (
    select distinct on (e.cooperative_id, coalesce(e.household_response_id, e.response_id), e.member_row_id)
           e.site_id, e.resultat_travail, e.completude, e.priorite_protection
      from public.protection_evaluations e
     where e.cooperative_id = v_coop and e.created_at < public.protection_day_end(v_ref) and (v_site is null or e.site_id = v_site)
     order by e.cooperative_id, coalesce(e.household_response_id, e.response_id), e.member_row_id, e.created_at desc, e.response_revision desc
  )
  select jsonb_build_object(
    'referenceDate', v_ref, 'periodFrom', v_from, 'periodTo', v_to, 'today', public.protection_today(),
    -- No child survey was ever evaluated: the figures are unknown, not zero.
    'available', exists (select 1 from public.protection_submissions x where x.cooperative_id = v_coop) or exists (select 1 from rows),
    'lastReceivedAt', (select max(x.received_at) from public.protection_submissions x where x.cooperative_id = v_coop),
    'stock', (select jsonb_build_object(
        'toConfirm', count(*) filter (where v_to_confirm), 'open', count(*) filter (where v_open), 'resolved', count(*) filter (where v_resolved),
        'unassigned', count(*) filter (where v_to_confirm and assignee is null),
        'urgent', count(*) filter (where urgent), 'noPlan', count(*) filter (where v_open and not has_plan), 'late', count(*) filter (where late),
        'protection', count(*) filter (where category = 'PROTECTION' and status not in ('NON_CONFIRME', 'CLOS')),
        'social', count(*) filter (where category = 'SOCIAL' and status not in ('NON_CONFIRME', 'CLOS')),
        'notConfirmed', count(*) filter (where status in ('NON_CONFIRME', 'CLOS')),
        'review', count(*) filter (where review), 'recovery', count(*) filter (where followup_state <> 'NORMAL' and v_open),
        'confirmedChildren', count(distinct child_key) filter (where v_open or v_resolved),
        'children', count(distinct child_key)) from tagged),
    'flows', (select jsonb_build_object(
        'confirmed', count(*) filter (where s.first_confirmed_at >= public.protection_day_end(v_from - 1) and s.first_confirmed_at < public.protection_day_end(v_to)),
        'resolved', count(*) filter (where exists (select 1 from public.protection_case_events e where e.case_id = s.id and e.kind = 'qualification' and e.detail ->> 'to' = 'RESOLU'
                                       and e.occurred_at >= public.protection_day_end(v_from - 1) and e.occurred_at < public.protection_day_end(v_to))),
        'reopened', count(*) filter (where exists (select 1 from public.protection_case_events e where e.case_id = s.id and e.kind = 'qualification' and e.detail ->> 'from' = 'RESOLU' and e.detail ->> 'to' <> 'RESOLU'
                                       and e.occurred_at >= public.protection_day_end(v_from - 1) and e.occurred_at < public.protection_day_end(v_to)))) from tagged s),
    'children', jsonb_build_object(
        'evaluated', (select count(*) from kids where resultat_travail = 'INDICES_A_VERIFIER' or priorite_protection in ('IMMEDIATE', 'ELEVEE') or (resultat_travail <> 'NON_EVALUE' and completude <> 'NON_EVALUABLE')),
        'notEvaluable', (select count(*) from kids where not (resultat_travail = 'INDICES_A_VERIFIER' or priorite_protection in ('IMMEDIATE', 'ELEVEE')) and (resultat_travail = 'NON_EVALUE' or completude = 'NON_EVALUABLE'))),
    'zones', coalesce((
      select jsonb_agg(jsonb_build_object('zoneKey', z.zone_key, 'kind', n.kind, 'name', n.name, 'siteName', n.site_name, 'region', n.region, 'department', n.department, 'district', n.district,
               'toConfirm', z.to_confirm, 'open', z.open, 'resolved', z.resolved, 'noPlan', z.no_plan, 'late', z.late)
             order by z.zone_key is null, z.open desc, z.to_confirm desc, n.name)
        from (select zone_key, count(*) filter (where v_to_confirm) as to_confirm, count(*) filter (where v_open) as open, count(*) filter (where v_resolved) as resolved,
                     count(*) filter (where v_open and not has_plan) as no_plan, count(*) filter (where late) as late
                from tagged group by zone_key having bool_or(v_to_confirm or v_open or v_resolved)
              union all
              -- « Zone à préciser » is always shown once there are cases, even at zero.
              select null, 0, 0, 0, 0, 0
               where exists (select 1 from tagged where v_to_confirm or v_open or v_resolved)
                 and not exists (select 1 from tagged where zone_key is null and (v_to_confirm or v_open or v_resolved))) z
        left join public.protection_zones(v_coop) n on n.zone_key = z.zone_key), '[]'::jsonb),
    -- By collection site: « no case recorded » is not « no survey available » nor « survey not evaluated ».
    'coverage', coalesce((
      select jsonb_agg(jsonb_build_object('siteId', s.id, 'siteName', s.name, 'evaluated', (select count(*) from kids k where k.site_id = s.id),
               'cases', (select count(*) from tagged t where t.site_id = s.id and (t.v_to_confirm or t.v_open or t.v_resolved)),
               'notEvaluated', (select count(*) from public.survey_responses_remote r where r.cooperative_id = v_coop and r.site_id = s.id and r.template_key = 'protection-enfant-travail'
                                   and r.business_status = 'submitted' and not exists (select 1 from public.protection_submissions x where x.response_id = r.id))) order by s.name)
        from public.sites s where s.cooperative_id = v_coop and s.status = 'active' and (v_site is null or s.id = v_site)), '[]'::jsonb),
    'total', (select count(*) from viewed), 'page', greatest(coalesce(p_page, 1), 1), 'pageSize', v_size,
    'items', coalesce((
      select jsonb_agg(x.item order by x.rn) from (
        select row_number() over (order by v.urgent desc, v.late desc, v.created_at, v.id) as rn,
               case when v.may_open then jsonb_build_object(
                 'id', v.id, 'childRef', v.child_ref, 'canOpen', true, 'restricted', v.restricted, 'status', v.status, 'priority', v.priority, 'urgent', v.urgent, 'category', v.category,
                 'zoneName', n.name, 'zoneSite', n.site_name, 'siteName', s.name, 'confirmedAt', v.first_confirmed_at, 'statusAt', v.status_at, 'rules', to_jsonb(v.rules),
                 'assigneeName', p.full_name, 'followupState', v.followup_state, 'measuresTotal', v.measures_total, 'measuresVerified', v.measures_verified,
                 'nextDue', v.next_due, 'late', v.late, 'review', v.review, 'createdAt', v.created_at)
               else jsonb_build_object('id', v.id, 'childRef', v.child_ref, 'canOpen', false, 'restricted', true, 'status', v.status, 'priority', null, 'urgent', v.urgent, 'category', v.category,
                 'zoneName', null, 'zoneSite', null, 'siteName', null, 'confirmedAt', null, 'statusAt', null, 'rules', '[]'::jsonb, 'assigneeName', p.full_name, 'followupState', 'NORMAL',
                 'measuresTotal', 0, 'measuresVerified', 0, 'nextDue', null, 'late', v.late, 'review', v.review, 'createdAt', v.created_at) end as item
          from viewed v
          left join public.protection_zones(v_coop) n on n.zone_key = v.zone_key
          left join public.sites s on s.id = v.site_id
          left join public.profiles p on p.id = v.assignee
         order by rn limit v_size offset (greatest(coalesce(p_page, 1), 1) - 1) * v_size) x), '[]'::jsonb),
    'options', jsonb_build_object(
      'sites', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by s.name) from public.sites s where s.cooperative_id = v_coop and s.status = 'active'), '[]'::jsonb),
      'cooperatives', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by s.name) from public.site_cooperatives s where s.cooperative_id = v_coop and s.status = 'active'), '[]'::jsonb),
      'campaigns', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by s.name desc) from public.campaigns s where s.cooperative_id = v_coop), '[]'::jsonb)),
    'pending', jsonb_build_object(
      'identities', (select count(*) from public.protection_identity_checks i where i.cooperative_id = v_coop and i.status = 'A_VERIFIER' and (v_site is null or i.site_id = v_site)),
      'links', (select count(*) from public.protection_case_links l where l.cooperative_id = v_coop and l.status = 'A_VERIFIER'),
      'divergences', (select count(*) from public.protection_evaluations e where e.cooperative_id = v_coop and e.divergence and (v_site is null or e.site_id = v_site)))
  ) into v_result;
  return v_result;
end;
$$;

-- 6. Figures that may be shared: small numbers masked here, never in the browser ------------------------
-- A cell from 1 to 4 children is hidden. When the hidden cells of a column could still be found by
-- subtraction from its total, the next smallest cells are hidden too. No filter on purpose: comparing
-- two filtered tables would give the hidden numbers back.
create or replace function public.protection_mask(p_values integer[], p_min integer)
returns integer[]
language plpgsql
immutable
as $$
declare
  v integer[] := p_values;
  v_hidden integer := 0;
  v_sum integer := 0;
  i integer;
begin
  for i in 1 .. coalesce(array_length(v, 1), 0) loop
    if v[i] > 0 and v[i] < p_min then
      v_hidden := v_hidden + 1; v_sum := v_sum + v[i]; v[i] := -1;
    end if;
  end loop;
  while v_hidden > 0 and (v_hidden = 1 or v_sum < p_min) loop
    select o into i from unnest(v) with ordinality as t(n, o) where n > 0 order by n, o limit 1;
    exit when not found;
    v_hidden := v_hidden + 1; v_sum := v_sum + v[i]; v[i] := -1;
  end loop;
  return v; -- -1: hidden
end;
$$;

create or replace function public.web_protection_share(p_ref date)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_coop text := public.my_cooperative_id();
  v_ref date := least(coalesce(p_ref, public.protection_today()), public.protection_today());
  v_min constant integer := 5;
  v_names text[]; a integer[]; b integer[]; c integer[]; ta integer; tb integer; tc integer;
begin
  if v_coop is null or not public.protection_may('AGREGE') then
    raise exception 'web_forbidden: reserved to child protection staff' using errcode = '42501';
  end if;
  select array_agg(x.label order by x.last, x.label), array_agg(x.n1 order by x.last, x.label), array_agg(x.n2 order by x.last, x.label), array_agg(x.n3 order by x.last, x.label),
         sum(x.n1), sum(x.n2), sum(x.n3)
    into v_names, a, b, c, ta, tb, tc
    from (
      select r.zone_key is null as last, coalesce(max(n.name) || coalesce(' (' || max(n.site_name) || ')', ''), 'Zone à préciser') as label,
             count(distinct r.child_key) filter (where r.category = 'TRAVAIL' and r.status in ('A_QUALIFIER', 'EN_VERIFICATION'))::integer as n1,
             count(distinct r.child_key) filter (where r.status in ('CONFIRME', 'EN_REMEDIATION', 'EN_SUIVI'))::integer as n2,
             count(distinct r.child_key) filter (where r.status = 'RESOLU')::integer as n3
        from public.protection_cases_at(v_coop, v_ref) r left join public.protection_zones(v_coop) n on n.zone_key = r.zone_key
       group by r.zone_key
    ) x where x.n1 + x.n2 + x.n3 > 0;
  a := public.protection_mask(a, v_min); b := public.protection_mask(b, v_min); c := public.protection_mask(c, v_min);
  insert into public.web_access_log (cooperative_id, account_id, role, action, entity_id, detail)
  values (v_coop, auth.uid(), public.my_role(), 'protection_share_viewed', null, jsonb_build_object('referenceDate', v_ref));
  return jsonb_build_object(
    'referenceDate', v_ref, 'threshold', v_min,
    -- null: hidden. The total is hidden as well when it is itself a small number.
    'zones', coalesce((select jsonb_agg(jsonb_build_object('name', v_names[i], 'toConfirm', nullif(a[i], -1), 'open', nullif(b[i], -1), 'resolved', nullif(c[i], -1)) order by i)
                         from generate_series(1, array_length(v_names, 1)) i), '[]'::jsonb),
    'total', jsonb_build_object(
      'toConfirm', case when coalesce(ta, 0) = 0 or ta >= v_min then coalesce(ta, 0) end,
      'open', case when coalesce(tb, 0) = 0 or tb >= v_min then coalesce(tb, 0) end,
      'resolved', case when coalesce(tc, 0) = 0 or tc >= v_min then coalesce(tc, 0) end));
end;
$$;

create or replace function public.web_protection_zone_options()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('key', z.zone_key, 'kind', z.kind, 'name', z.name, 'siteName', z.site_name, 'region', z.region, 'department', z.department, 'district', z.district)
                            order by z.kind desc, z.site_name nulls first, z.name), '[]'::jsonb)
    from public.protection_zones(public.web_require_protection()) z;
$$;

-- 7. Closing rule -----------------------------------------------------------------------------------------
-- What still prevents « résolu ». Empty: a person may decide it. Nothing is ever closed automatically.
create or replace function public.protection_resolution_blockers(p_id uuid)
returns text[]
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  c public.protection_cases%rowtype;
  v_last public.protection_followups%rowtype;
  v_prev public.protection_followups%rowtype;
  v_any public.protection_followups%rowtype;
  v_out text[] := '{}';
  v_from date;
begin
  select * into c from public.protection_cases where id = p_id;
  -- The last two follow-up visits of the cycle, not two old favourable ones picked from the list.
  select * into v_last from public.protection_followups
   where case_id = p_id and cycle = c.cycle and kind = 'VISITE' and done_on is not null order by done_on desc, created_at desc limit 1;
  select * into v_prev from public.protection_followups
   where case_id = p_id and cycle = c.cycle and kind = 'VISITE' and done_on is not null and id is distinct from v_last.id order by done_on desc, created_at desc limit 1;
  if v_prev.id is null or not (v_last.finding is not distinct from 'ABSENCE' and v_prev.finding is not distinct from 'ABSENCE'
      and coalesce(v_last.in_person and v_last.child_interviewed and v_prev.in_person and v_prev.child_interviewed, false)) then
    v_out := v_out || 'Il faut deux visites de suivi de suite, en personne avec l''enfant, sans travail constaté.'::text;
  else
    -- Calendar months, both limits included. The end of a month is kept (30/11 + 3 months = 28/02).
    if v_last.done_on < (v_prev.done_on + interval '3 months')::date then
      v_out := v_out || format('Les deux dernières visites sont trop proches : la seconde est possible à partir du %s.', to_char(v_prev.done_on + interval '3 months', 'DD/MM/YYYY'));
    elsif v_last.done_on > (v_prev.done_on + interval '6 months')::date then
      v_out := v_out || 'Les deux dernières visites ont plus de 6 mois d''écart : une nouvelle visite est à prévoir.'::text;
    end if;
  end if;
  v_from := coalesce(v_prev.done_on, c.cycle_started_on, c.identified_on, c.created_at::date);
  if exists (select 1 from public.protection_followups x where x.case_id = p_id and x.cycle = c.cycle and x.kind = 'SECURITE' and x.done_on >= v_from and x.finding in ('PERSISTE', 'INDETERMINE')) then
    v_out := v_out || 'Une visite de sécurité défavorable ou indéterminée interrompt la série.'::text;
  end if;
  select * into v_any from public.protection_followups
   where case_id = p_id and cycle = c.cycle and kind in ('VISITE', 'SECURITE') and finding is not null order by done_on desc, created_at desc limit 1;
  if coalesce(v_any.danger_now, false)
     or (select x.value from public.protection_case_facts x where x.case_id = p_id and x.key = 'danger_en_cours' order by x.created_at desc, x.id desc limit 1) = 'OUI' then
    v_out := v_out || 'Un danger actuel est encore signalé.'::text;
  end if;
  if coalesce(v_any.needs_open, false) then v_out := v_out || 'La dernière visite signale un besoin non traité.'::text; end if;
  if coalesce(v_any.contradiction, false) then v_out := v_out || 'La dernière visite signale une contradiction importante.'::text; end if;
  if exists (select 1 from public.protection_evaluations e join public.protection_submissions s on s.key = e.submission_key
              where e.case_id in (select g.id from public.protection_cases g where g.id = p_id or g.merged_into = p_id)
                and e.priorite_protection in ('IMMEDIATE', 'ELEVEE')
                -- Earlier surveys were examined during the visit (question « contradiction »).
                and coalesce(s.visit_date, e.created_at) >= public.protection_day_end(coalesce(v_any.done_on, v_from))) then
    v_out := v_out || 'Une enquête plus récente signale encore un travail ou un danger.'::text;
  end if;
  if exists (select 1 from public.protection_measures m where m.case_id = p_id and m.cycle = c.cycle and m.essential and m.status not in ('VERIFIEE', 'ECARTEE')) then
    v_out := v_out || 'Une action essentielle du plan n''est pas encore vérifiée.'::text;
  end if;
  if exists (select 1 from public.protection_case_links l where p_id in (l.case_id, l.other_id) and l.status = 'A_VERIFIER') then
    v_out := v_out || 'Un rapprochement avec un autre dossier attend une décision.'::text;
  end if;
  return v_out;
end;
$$;

-- 8. One case ---------------------------------------------------------------------------------------------
create or replace function public.web_protection_case(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_coop text := public.web_require_protection();
  c public.protection_cases%rowtype;
  v_ids uuid[];
  v_member jsonb;
  v_child jsonb;
  v_child_visit date;
  v_child_response text;
  v_planter record;
  a record;
begin
  select * into c from public.protection_cases where id = p_id and cooperative_id = v_coop;
  if found and c.merged_into is not null then
    select * into c from public.protection_cases where id = c.merged_into and cooperative_id = v_coop;
  end if;
  if c.id is null then
    raise exception 'web_forbidden: unknown case' using errcode = '42501';
  end if;
  if not public.protection_may_open(c.restricted, c.assignee) then
    raise exception 'web_forbidden: restricted case' using errcode = '42501';
  end if;
  select array_agg(g.id) into v_ids from public.protection_cases g where g.id = c.id or g.merged_into = c.id;
  select row into v_member
    from public.survey_responses_remote h, jsonb_array_elements(coalesce(h.payload -> 'meta' -> 'rosters' -> 'hh_roster', '[]'::jsonb)) as row
   where h.id = c.household_response_id and row ->> 'rowId' = c.member_row_id
   limit 1;
  -- Latest child survey of this case: school answers used by the proposals.
  select row, s.visit_date::date, r.id into v_child, v_child_visit, v_child_response
    from public.protection_evaluations e
    join public.protection_submissions s on s.key = e.submission_key
    join public.survey_responses_remote r on r.id = e.response_id,
         jsonb_array_elements(coalesce(r.payload -> 'meta' -> 'rosters' -> 'hh_roster', '[]'::jsonb)) as row
   where e.case_id = any (v_ids) and row ->> 'rowId' = e.member_row_id
   order by e.created_at desc limit 1;
  select p.code, public.protection_planter_name(p.nom, p.prenoms) as name, public.protection_sector_name(v_coop, p.id) as secteur into v_planter
    from public.survey_responses_remote h join public.planteurs p on p.id = h.target_id and p.cooperative_id = v_coop
   where h.id = c.household_response_id;

  select x.category, x.urgent, x.late, x.next_due, x.review into a from public.protection_cases_at(v_coop, public.protection_today()) x where x.id = c.id;

  insert into public.web_access_log (cooperative_id, account_id, role, action, entity_id, detail)
  values (v_coop, auth.uid(), public.my_role(), 'protection_case_viewed', c.id::text, '{}'::jsonb);

  return jsonb_build_object(
    'id', c.id, 'version', c.version, 'today', public.protection_today(),
    'childRef', public.protection_child_ref(c.household_response_id, c.member_row_id),
    'memberRowId', c.member_row_id, 'householdResponseId', c.household_response_id,
    'firstName', case when jsonb_typeof(v_member -> 'sourceValue') = 'string' then v_member ->> 'sourceValue' end,
    'sex', public.protection_answer(v_member, 'sex') #>> '{}', 'ageAtHouseholdVisit', public.protection_age(v_member),
    'siteId', c.site_id, 'siteName', (select name from public.sites where id = c.site_id),
    'secteurName', v_planter.secteur, 'planterCode', v_planter.code, 'planterName', v_planter.name,
    'status', c.status, 'priority', c.priority, 'restricted', c.restricted,
    'may', jsonb_build_object('qualify', public.protection_may('QUALIFIER'), 'support', public.protection_may('ACCOMPAGNER'), 'close', public.protection_may('CLOTURER')),
    'qualificationReason', c.qualification_reason, 'qualifiedBy', (select full_name from public.profiles where id = c.qualified_by), 'qualifiedAt', c.qualified_at,
    'confirmedAt', c.confirmed_at, 'confirmedBy', (select full_name from public.profiles where id = c.confirmed_by),
    'resolvedAt', c.resolved_at, 'resolvedBy', (select full_name from public.profiles where id = c.resolved_by),
    'identifiedOn', c.identified_on, 'complaintOn', c.complaint_on, 'auditLastDay', c.audit_last_day, 'cycle', c.cycle, 'cycleStartedOn', c.cycle_started_on,
    'followupState', c.followup_state, 'followupStateNote', c.followup_state_note, 'planViews', c.plan_views,
    'assigneeId', c.assignee, 'assigneeName', (select full_name from public.profiles where id = c.assignee), 'dueOn', c.due_on, 'createdAt', c.created_at,
    'category', a.category, 'urgent', a.urgent, 'late', a.late, 'nextDue', a.next_due, 'review', a.review
  ) || jsonb_build_object(
    'blockers', case when c.status = 'EN_SUIVI' then to_jsonb(public.protection_resolution_blockers(c.id)) else '[]'::jsonb end,
    'answers', jsonb_build_object('responseId', v_child_response, 'visitDate', v_child_visit, 'values', coalesce((
       select jsonb_object_agg(k, public.protection_answer(v_child, k)) from unnest(array['cl_school_now', 'cl_noschool_why', 'cl_missed', 'cl_missed_why', 'cl_items', 'cl_parents']) k
        where public.protection_answer(v_child, k) is not null), '{}'::jsonb)),
    'zones', coalesce((select jsonb_agg(jsonb_build_object('zoneKey', z.zone_key, 'name', n.name, 'siteName', n.site_name, 'otherPlaces', z.other_places, 'by', p.full_name, 'at', z.chosen_at) order by z.chosen_at desc, z.id desc)
       from public.protection_case_zones z left join public.protection_zones(v_coop) n on n.zone_key = z.zone_key left join public.profiles p on p.id = z.chosen_by where z.case_id = c.id), '[]'::jsonb),
    'facts', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'key', x.key, 'value', x.value, 'factOn', x.fact_on, 'origin', x.origin, 'note', x.note, 'by', p.full_name, 'at', x.created_at) order by x.created_at desc, x.id desc)
       from public.protection_case_facts x left join public.profiles p on p.id = x.created_by where x.case_id = c.id), '[]'::jsonb),
    'measures', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'code', x.code, 'title', x.title, 'reasons', x.reasons, 'policyVersion', x.policy_version, 'essential', x.essential, 'cycle', x.cycle,
         'status', x.status, 'ownerId', x.owner_id, 'ownerName', coalesce(o.full_name, x.owner_name), 'beneficiary', x.beneficiary, 'objective', x.objective, 'provider', x.provider, 'dueOn', x.due_on,
         'nextCheckOn', x.next_check_on, 'effectiveOn', x.effective_on, 'costEstimated', x.cost_estimated, 'costActual', x.cost_actual, 'result', x.result, 'blockReason', x.block_reason,
         'setAsideReason', x.set_aside_reason, 'replacement', x.replacement, 'by', p.full_name, 'createdAt', x.created_at, 'updatedAt', x.updated_at) order by x.created_at, x.code)
       from public.protection_measures x left join public.profiles p on p.id = x.created_by left join public.profiles o on o.id = x.owner_id where x.case_id = c.id), '[]'::jsonb),
    'followups', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'cycle', f.cycle, 'plannedOn', f.planned_on, 'doneOn', f.done_on, 'inPerson', f.in_person, 'childInterviewed', f.child_interviewed,
         'finding', f.finding, 'workElsewhere', f.work_elsewhere, 'dangerNow', f.danger_now, 'needsOpen', f.needs_open, 'contradiction', f.contradiction, 'schooling', f.schooling, 'support', f.support,
         'nextSteps', f.next_steps, 'note', f.note, 'by', p.full_name, 'createdAt', f.created_at) order by coalesce(f.done_on, f.planned_on) desc, f.created_at desc)
       from public.protection_followups f left join public.profiles p on p.id = f.created_by where f.case_id = c.id), '[]'::jsonb),
    'links', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'status', l.status, 'note', l.note, 'otherId', o.id, 'otherRef', public.protection_child_ref(o.household_response_id, o.member_row_id),
         'otherStatus', o.status, 'canOpen', public.protection_may_open(o.restricted, o.assignee), 'createdAt', l.created_at) order by l.created_at desc)
       from public.protection_case_links l join public.protection_cases o on o.id = case when l.case_id = any (v_ids) then l.other_id else l.case_id end
      where l.case_id = any (v_ids) or l.other_id = any (v_ids)), '[]'::jsonb),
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
      where e.case_id = any (v_ids)), '[]'::jsonb),
    'householdSignals', coalesce((
      select jsonb_agg(distinct h.code) from public.protection_household_signals h
       where h.cooperative_id = v_coop and h.household_response_id = c.household_response_id), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('kind', ev.kind, 'by', p.full_name, 'detail', ev.detail, 'at', ev.occurred_at) order by ev.occurred_at desc, ev.id desc)
        from public.protection_case_events ev left join public.profiles p on p.id = ev.actor
       where ev.case_id = any (v_ids)), '[]'::jsonb)
  );
end;
$$;

-- 9. Writes: one door ---------------------------------------------------------------------------------------
-- Locks the case after every check: signed-in staff, right to do this action, cooperative, restricted
-- circuit, and the version the person was looking at (two people never overwrite each other).
create or replace function public.protection_lock(p_id uuid, p_version integer, p_action text)
returns public.protection_cases
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_coop text := public.web_require_protection();
  c public.protection_cases%rowtype;
begin
  if not public.protection_may(p_action) then
    raise exception 'web_forbidden: action not allowed for this role' using errcode = '42501';
  end if;
  select * into c from public.protection_cases where id = p_id and cooperative_id = v_coop and merged_into is null for update;
  if not found or not public.protection_may_open(c.restricted, c.assignee) then
    raise exception 'web_forbidden: unknown case' using errcode = '42501';
  end if;
  if p_version is distinct from c.version then
    raise exception 'web_invalid: Ce dossier a été modifié entre-temps. Rechargez la page avant de recommencer.' using errcode = '22023';
  end if;
  return c;
end;
$$;

create or replace function public.protection_done(p_case public.protection_cases, p_kind text, p_detail jsonb, p_log text)
returns void
language sql
volatile
security definer
set search_path = public
as $$
  update public.protection_cases set version = version + 1, updated_at = now() where id = p_case.id;
  insert into public.protection_case_events (case_id, cooperative_id, kind, actor, detail) values (p_case.id, p_case.cooperative_id, p_kind, auth.uid(), p_detail);
  -- The journal says who did what on which case, never what the case says.
  insert into public.web_access_log (cooperative_id, account_id, role, action, entity_id, detail)
  values (p_case.cooperative_id, auth.uid(), public.my_role(), p_log, p_case.id::text, jsonb_strip_nulls(jsonb_build_object('to', p_detail ->> 'to')));
$$;

create or replace function public.protection_text(p_data jsonb, p_key text, p_max integer)
returns text language sql immutable as $$ select left(nullif(trim(coalesce(p_data ->> p_key, '')), ''), p_max) $$;

-- A person's decision. p_data: { identifiedOn } to confirm, { childView, adultView } to validate the plan.
create or replace function public.web_protection_decide(p_id uuid, p_version integer, p_status text, p_reason text, p_data jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  c public.protection_cases%rowtype;
  v_reason text := left(nullif(trim(coalesce(p_reason, '')), ''), 2000);
  v_today date := public.protection_today();
  v_identified date;
  v_blockers text[];
begin
  c := public.protection_lock(p_id, p_version, case when p_status = 'RESOLU' then 'CLOTURER' when p_status in ('EN_REMEDIATION', 'EN_SUIVI') then 'ACCOMPAGNER' else 'QUALIFIER' end);
  if not coalesce(case c.status
       when 'A_QUALIFIER' then p_status in ('EN_VERIFICATION', 'CONFIRME', 'NON_CONFIRME')
       when 'EN_VERIFICATION' then p_status in ('EN_VERIFICATION', 'CONFIRME', 'NON_CONFIRME')
       when 'CONFIRME' then p_status in ('EN_REMEDIATION', 'EN_VERIFICATION')
       when 'EN_REMEDIATION' then p_status = 'EN_SUIVI'
       when 'EN_SUIVI' then p_status in ('EN_REMEDIATION', 'RESOLU')
       when 'RESOLU' then p_status = 'CONFIRME'
       else p_status = 'EN_VERIFICATION' end, false) then
    raise exception 'web_invalid: Cette décision n''est pas possible depuis le statut actuel du dossier.' using errcode = '22023';
  end if;
  if v_reason is null or length(v_reason) < 10 then
    raise exception 'web_invalid: Expliquez la décision (au moins 10 caractères).' using errcode = '22023';
  end if;

  if p_status = 'CONFIRME' and c.status <> 'RESOLU' then
    v_identified := coalesce(nullif(p_data ->> 'identifiedOn', '')::date, c.identified_on, (
      select min(s.visit_date)::date from public.protection_evaluations e join public.protection_submissions s on s.key = e.submission_key where e.case_id = c.id), c.created_at::date);
    if v_identified > v_today then
      raise exception 'web_invalid: La date d''identification ne peut pas être dans le futur.' using errcode = '22023';
    end if;
  elsif p_status = 'EN_REMEDIATION' and c.status = 'CONFIRME' then
    if not exists (select 1 from public.protection_measures m where m.case_id = c.id and m.cycle = c.cycle and m.status <> 'ECARTEE') then
      raise exception 'web_invalid: Ajoutez au moins une mesure au plan avant de le valider.' using errcode = '22023';
    end if;
    if exists (select 1 from public.protection_measures m where m.case_id = c.id and m.cycle = c.cycle and m.status in ('PLANIFIEE', 'EN_COURS', 'BLOQUEE')
                 and ((m.owner_id is null and m.owner_name is null) or m.due_on is null)) then
      raise exception 'web_invalid: Chaque mesure du plan doit avoir un responsable et une échéance.' using errcode = '22023';
    end if;
    if public.protection_text(p_data, 'childView', 500) is null then
      raise exception 'web_invalid: Notez l''avis de l''enfant, ou pourquoi il n''a pas pu être recueilli sans risque.' using errcode = '22023';
    end if;
  elsif p_status = 'EN_SUIVI' then
    if exists (select 1 from public.protection_measures m where m.case_id = c.id and m.cycle = c.cycle and m.essential and m.status not in ('VERIFIEE', 'ECARTEE')) then
      raise exception 'web_invalid: Vérifiez d''abord les actions essentielles du plan.' using errcode = '22023';
    end if;
  elsif p_status = 'RESOLU' then
    v_blockers := public.protection_resolution_blockers(c.id);
    if cardinality(v_blockers) > 0 then
      raise exception 'web_invalid: %', array_to_string(v_blockers, ' ') using errcode = '22023';
    end if;
  end if;

  update public.protection_cases set
      status = p_status, qualification_reason = v_reason, qualified_by = auth.uid(), qualified_at = now(),
      identified_on = coalesce(v_identified, identified_on),
      confirmed_at = case when p_status = 'CONFIRME' then coalesce(confirmed_at, now()) when p_status in ('EN_VERIFICATION', 'NON_CONFIRME') then null else confirmed_at end,
      confirmed_by = case when p_status = 'CONFIRME' then coalesce(confirmed_by, auth.uid()) when p_status in ('EN_VERIFICATION', 'NON_CONFIRME') then null else confirmed_by end,
      resolved_at = case when p_status = 'RESOLU' then now() end, resolved_by = case when p_status = 'RESOLU' then auth.uid() end,
      cycle = cycle + case when c.status = 'RESOLU' then 1 else 0 end,
      cycle_started_on = case when c.status = 'RESOLU' then v_today else cycle_started_on end,
      plan_views = case when p_status = 'EN_REMEDIATION' and c.status = 'CONFIRME'
                        then jsonb_build_object('child', public.protection_text(p_data, 'childView', 500), 'adult', public.protection_text(p_data, 'adultView', 500), 'on', v_today) else plan_views end,
      -- A confirmed case always has someone in charge.
      assignee = case when p_status = 'CONFIRME' then coalesce(assignee, auth.uid()) else assignee end
   where id = c.id;
  perform public.protection_done(c, 'qualification', jsonb_build_object('from', c.status, 'to', p_status, 'reason', v_reason), 'protection_case_qualified');
  return public.web_protection_case(c.id);
end;
$$;
drop function if exists public.web_protection_qualify(uuid, text, text);

drop function if exists public.web_protection_assign(uuid, uuid, date);
create or replace function public.web_protection_assign(p_id uuid, p_version integer, p_assignee uuid, p_due date)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare c public.protection_cases%rowtype;
begin
  c := public.protection_lock(p_id, p_version, 'ACCOMPAGNER');
  if p_assignee is not null and not exists (
    select 1 from public.profiles p where p.id = p_assignee and p.cooperative_id = c.cooperative_id and p.role in ('ADMIN', 'RESPONSABLE_DURABILITE', 'REFERENT_PROTECTION')
  ) then
    raise exception 'web_invalid: Cette personne ne peut pas suivre un dossier de protection.' using errcode = '22023';
  end if;
  if p_assignee is null and c.status in ('CONFIRME', 'EN_REMEDIATION', 'EN_SUIVI') then
    raise exception 'web_invalid: Un cas confirmé doit toujours avoir un responsable.' using errcode = '22023';
  end if;
  update public.protection_cases set assignee = p_assignee, due_on = p_due where id = c.id;
  perform public.protection_done(c, 'assignation', jsonb_build_object('assignee', p_assignee, 'dueOn', p_due), 'protection_case_assigned');
  return public.web_protection_case(c.id);
end;
$$;

create or replace function public.web_protection_zone_set(p_id uuid, p_version integer, p_zone text, p_other text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  c public.protection_cases%rowtype;
  v_zone text := nullif(p_zone, '');
begin
  c := public.protection_lock(p_id, p_version, 'QUALIFIER');
  if v_zone is not null and not exists (select 1 from public.protection_zones(c.cooperative_id) z where z.zone_key = v_zone) then
    raise exception 'web_invalid: Zone inconnue.' using errcode = '22023';
  end if;
  insert into public.protection_case_zones (case_id, cooperative_id, zone_key, other_places, chosen_by)
  values (c.id, c.cooperative_id, v_zone, left(nullif(trim(coalesce(p_other, '')), ''), 500), auth.uid());
  perform public.protection_done(c, 'zone', jsonb_build_object('zone', (select z.name from public.protection_zones(c.cooperative_id) z where z.zone_key = v_zone)), 'protection_zone_set');
  return public.web_protection_case(c.id);
end;
$$;

create or replace function public.web_protection_fact_save(p_id uuid, p_version integer, p_data jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  c public.protection_cases%rowtype;
  v_on date := coalesce(nullif(p_data ->> 'factOn', '')::date, public.protection_today());
begin
  c := public.protection_lock(p_id, p_version, 'QUALIFIER');
  if coalesce(p_data ->> 'key', '') !~ '^[a-z_]{3,40}$' or coalesce(p_data ->> 'value', '') not in ('OUI', 'NON', 'INCONNU')
     or coalesce(p_data ->> 'origin', '') not in ('ENFANT', 'ADULTE', 'ECOLE', 'OBSERVATION', 'DOCUMENT', 'COMITE', 'AUTRE') then
    raise exception 'web_invalid: Indiquez la réponse et d''où elle vient.' using errcode = '22023';
  end if;
  if v_on > public.protection_today() then
    raise exception 'web_invalid: La date du constat ne peut pas être dans le futur.' using errcode = '22023';
  end if;
  insert into public.protection_case_facts (case_id, cooperative_id, key, value, fact_on, origin, note, created_by)
  values (c.id, c.cooperative_id, p_data ->> 'key', p_data ->> 'value', v_on, p_data ->> 'origin', public.protection_text(p_data, 'note', 1000), auth.uid());
  -- Suspected constraint, trafficking or violence: the specialised circuit at once.
  if p_data ->> 'key' in ('contrainte', 'exploitation_grave') and p_data ->> 'value' = 'OUI' then
    update public.protection_cases set restricted = true where id = c.id;
  end if;
  perform public.protection_done(c, 'fait', jsonb_build_object('key', p_data ->> 'key', 'value', p_data ->> 'value'), 'protection_fact_saved');
  -- The person who reported it may have just lost the right to read the case.
  if not public.protection_may_open((select restricted from public.protection_cases where id = c.id), c.assignee) then
    return null;
  end if;
  return public.web_protection_case(c.id);
end;
$$;

-- Dates, impossible follow-up, transfer, restricted circuit. p_data holds only the keys to change.
create or replace function public.web_protection_details_save(p_id uuid, p_version integer, p_data jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  c public.protection_cases%rowtype;
  v_today date := public.protection_today();
  k text;
begin
  c := public.protection_lock(p_id, p_version, 'ACCOMPAGNER');
  foreach k in array array['identifiedOn', 'complaintOn', 'auditLastDay'] loop
    if nullif(p_data ->> k, '')::date > v_today then
      raise exception 'web_invalid: Cette date ne peut pas être dans le futur.' using errcode = '22023';
    end if;
  end loop;
  if p_data ? 'followupState' and p_data ->> 'followupState' <> 'NORMAL' and length(coalesce(public.protection_text(p_data, 'followupStateNote', 1000), '')) < 10 then
    raise exception 'web_invalid: Expliquez pourquoi le suivi est impossible ou transféré (au moins 10 caractères).' using errcode = '22023';
  end if;
  if p_data ? 'restricted' and (p_data ->> 'restricted')::boolean is false and c.restricted and not public.protection_may('SPECIALISE') then
    raise exception 'web_invalid: Seul le circuit spécialisé peut lever la restriction d''accès.' using errcode = '22023';
  end if;
  update public.protection_cases set
      identified_on = case when p_data ? 'identifiedOn' then nullif(p_data ->> 'identifiedOn', '')::date else identified_on end,
      complaint_on = case when p_data ? 'complaintOn' then nullif(p_data ->> 'complaintOn', '')::date else complaint_on end,
      audit_last_day = case when p_data ? 'auditLastDay' then nullif(p_data ->> 'auditLastDay', '')::date else audit_last_day end,
      followup_state = coalesce(p_data ->> 'followupState', followup_state),
      followup_state_note = case when p_data ? 'followupState' then public.protection_text(p_data, 'followupStateNote', 1000) else followup_state_note end,
      restricted = coalesce((p_data ->> 'restricted')::boolean, restricted)
   where id = c.id;
  perform public.protection_done(c, 'dossier', p_data - 'followupStateNote', 'protection_details_saved');
  if not public.protection_may_open((select restricted from public.protection_cases where id = c.id), c.assignee) then
    return null;
  end if;
  return public.web_protection_case(c.id);
end;
$$;

-- One measure of the plan: kept, adapted, moved forward or set aside. p_measure null: a new one.
create or replace function public.web_protection_measure_save(p_id uuid, p_version integer, p_measure uuid, p_data jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  c public.protection_cases%rowtype;
  m public.protection_measures%rowtype;
  v_old text;
  v_today date := public.protection_today();
begin
  c := public.protection_lock(p_id, p_version, 'ACCOMPAGNER');
  if p_measure is null then
    m.id := gen_random_uuid(); m.case_id := c.id; m.cooperative_id := c.cooperative_id; m.cycle := c.cycle;
    m.code := p_data ->> 'code'; m.title := public.protection_text(p_data, 'title', 300);
    m.reasons := case when jsonb_typeof(p_data -> 'reasons') = 'array' then p_data -> 'reasons' else '[]'::jsonb end;
    m.policy_version := coalesce(public.protection_text(p_data, 'policyVersion', 60), '?');
    -- Safety and stopping the forbidden work are essential, whatever the browser sends.
    m.essential := coalesce((p_data ->> 'essential')::boolean, false) or coalesce(m.code, '') ~ '^(P0[1-3]|T0[1-4])$';
    m.created_by := auth.uid(); m.created_at := now();
    if m.title is null or length(m.title) < 5 or not (coalesce(m.code, '') = 'AUTRE' or coalesce(m.code, '') ~ '^[A-Z][0-9]{2}$') then
      raise exception 'web_invalid: Mesure inconnue ou sans titre.' using errcode = '22023';
    end if;
    -- Before the confirmation: only immediate protection. A purely social need has its own support.
    if c.status in ('RESOLU', 'NON_CONFIRME', 'CLOS') or (c.status in ('A_QUALIFIER', 'EN_VERIFICATION') and m.code !~ '^P'
         and exists (select 1 from public.protection_cases_at(c.cooperative_id, public.protection_today()) a where a.id = c.id and a.category <> 'SOCIAL')) then
      raise exception 'web_invalid: Confirmez d''abord le cas. Seules les mesures de protection immédiate (P) peuvent commencer avant.' using errcode = '22023';
    end if;
    if coalesce(p_data ->> 'status', 'PLANIFIEE') not in ('PLANIFIEE', 'EN_COURS', 'ECARTEE') then
      raise exception 'web_invalid: Une nouvelle mesure est planifiée, en cours ou écartée.' using errcode = '22023';
    end if;
  else
    select * into m from public.protection_measures where id = p_measure and case_id = c.id for update;
    if not found then
      raise exception 'web_forbidden: unknown measure' using errcode = '42501';
    end if;
    v_old := m.status;
    if not coalesce(case m.status
         when 'PLANIFIEE' then p_data ->> 'status' in ('PLANIFIEE', 'EN_COURS', 'BLOQUEE', 'REALISEE', 'ECARTEE')
         when 'EN_COURS' then p_data ->> 'status' in ('EN_COURS', 'BLOQUEE', 'REALISEE', 'ECARTEE')
         when 'BLOQUEE' then p_data ->> 'status' in ('PLANIFIEE', 'EN_COURS', 'BLOQUEE', 'REALISEE', 'ECARTEE')
         when 'REALISEE' then p_data ->> 'status' in ('REALISEE', 'VERIFIEE', 'EN_COURS')
         else false end, false) then
      raise exception 'web_invalid: Ce changement d''état n''est pas possible pour cette mesure.' using errcode = '22023';
    end if;
  end if;
  m.status := coalesce(p_data ->> 'status', 'PLANIFIEE');
  if p_data ? 'ownerId' then m.owner_id := nullif(p_data ->> 'ownerId', '')::uuid; end if;
  if p_data ? 'ownerName' then m.owner_name := public.protection_text(p_data, 'ownerName', 120); end if;
  if p_data ? 'beneficiary' then m.beneficiary := public.protection_text(p_data, 'beneficiary', 200); end if;
  if p_data ? 'objective' then m.objective := public.protection_text(p_data, 'objective', 1000); end if;
  if p_data ? 'provider' then m.provider := public.protection_text(p_data, 'provider', 200); end if;
  if p_data ? 'dueOn' then m.due_on := nullif(p_data ->> 'dueOn', '')::date; end if;
  if p_data ? 'nextCheckOn' then m.next_check_on := nullif(p_data ->> 'nextCheckOn', '')::date; end if;
  if p_data ? 'effectiveOn' then m.effective_on := nullif(p_data ->> 'effectiveOn', '')::date; end if;
  if p_data ? 'costEstimated' then m.cost_estimated := nullif(p_data ->> 'costEstimated', '')::numeric; end if;
  if p_data ? 'costActual' then m.cost_actual := nullif(p_data ->> 'costActual', '')::numeric; end if;
  if p_data ? 'result' then m.result := public.protection_text(p_data, 'result', 1000); end if;
  if p_data ? 'blockReason' then m.block_reason := public.protection_text(p_data, 'blockReason', 1000); end if;
  if p_data ? 'setAsideReason' then m.set_aside_reason := public.protection_text(p_data, 'setAsideReason', 1000); end if;
  if p_data ? 'replacement' then m.replacement := public.protection_text(p_data, 'replacement', 1000); end if;

  if m.owner_id is not null and not exists (select 1 from public.profiles p where p.id = m.owner_id and p.cooperative_id = c.cooperative_id) then
    raise exception 'web_invalid: Responsable inconnu.' using errcode = '22023';
  end if;
  if m.status = 'BLOQUEE' and length(coalesce(m.block_reason, '')) < 10 then
    raise exception 'web_invalid: Expliquez ce qui bloque (au moins 10 caractères).' using errcode = '22023';
  elsif m.status in ('REALISEE', 'VERIFIEE') and m.effective_on is null then
    raise exception 'web_invalid: Indiquez la date à laquelle l''action a vraiment eu lieu.' using errcode = '22023';
  elsif m.effective_on > v_today then
    raise exception 'web_invalid: La date de réalisation ne peut pas être dans le futur.' using errcode = '22023';
  elsif m.status = 'VERIFIEE' and length(coalesce(m.result, '')) < 10 then
    raise exception 'web_invalid: Décrivez le résultat constaté (au moins 10 caractères).' using errcode = '22023';
  elsif m.status = 'ECARTEE' and length(coalesce(m.set_aside_reason, '')) < 10 then
    raise exception 'web_invalid: Expliquez pourquoi la mesure est écartée (au moins 10 caractères).' using errcode = '22023';
  elsif m.status = 'ECARTEE' and m.essential and length(coalesce(m.replacement, '')) < 10 then
    raise exception 'web_invalid: Cette action est essentielle : décrivez la solution sûre qui la remplace (au moins 10 caractères).' using errcode = '22023';
  end if;
  m.updated_by := auth.uid(); m.updated_at := now();
  if p_measure is null then
    begin
      insert into public.protection_measures select m.*;
    exception when unique_violation then
      raise exception 'web_invalid: Cette mesure est déjà dans le plan.' using errcode = '22023';
    end;
  else
    update public.protection_measures x set status = m.status, owner_id = m.owner_id, owner_name = m.owner_name, beneficiary = m.beneficiary, objective = m.objective, provider = m.provider,
        due_on = m.due_on, next_check_on = m.next_check_on, effective_on = m.effective_on, cost_estimated = m.cost_estimated, cost_actual = m.cost_actual, result = m.result,
        block_reason = m.block_reason, set_aside_reason = m.set_aside_reason, replacement = m.replacement, updated_by = m.updated_by, updated_at = m.updated_at
     where x.id = m.id;
  end if;
  perform public.protection_done(c, 'mesure', jsonb_strip_nulls(jsonb_build_object('code', m.code, 'title', m.title, 'from', v_old, 'to', m.status,
    'reason', case m.status when 'ECARTEE' then m.set_aside_reason when 'BLOQUEE' then m.block_reason when 'VERIFIEE' then m.result end)), 'protection_measure_saved');
  return public.web_protection_case(c.id);
end;
$$;

-- A visit or another follow-up: planned, then done. p_followup null: a new one.
drop function if exists public.web_protection_followup_add(uuid, text, date, date, text);
create or replace function public.web_protection_visit_save(p_id uuid, p_version integer, p_followup uuid, p_data jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  c public.protection_cases%rowtype;
  v public.protection_followups%rowtype;
  v_visit boolean;
begin
  c := public.protection_lock(p_id, p_version, 'ACCOMPAGNER');
  if p_followup is not null then
    select * into v from public.protection_followups where id = p_followup and case_id = c.id for update;
    if not found then
      raise exception 'web_forbidden: unknown follow-up' using errcode = '42501';
    end if;
    -- A visit already recorded is never rewritten: a correction is a new entry.
    if v.done_on is not null then
      raise exception 'web_invalid: Cette visite est déjà enregistrée. Ajoutez une nouvelle visite.' using errcode = '22023';
    end if;
  else
    v.id := gen_random_uuid(); v.case_id := c.id; v.cooperative_id := c.cooperative_id; v.cycle := c.cycle; v.kind := p_data ->> 'kind';
    v.created_by := auth.uid(); v.created_at := now();
  end if;
  if v.kind is null or v.kind not in ('VISITE', 'SECURITE', 'ORIENTATION', 'SOUTIEN_SCOLAIRE', 'AUTRE') then
    raise exception 'web_invalid: Type de suivi inconnu.' using errcode = '22023';
  end if;
  v_visit := v.kind in ('VISITE', 'SECURITE');
  if p_data ? 'plannedOn' then v.planned_on := nullif(p_data ->> 'plannedOn', '')::date; end if;
  v.done_on := nullif(p_data ->> 'doneOn', '')::date;
  v.note := coalesce(public.protection_text(p_data, 'note', 2000), v.note);
  v.next_steps := public.protection_text(p_data, 'nextSteps', 1000);
  v.updated_at := now();
  if v.planned_on is null and v.done_on is null then
    raise exception 'web_invalid: Indiquez une date prévue ou réalisée.' using errcode = '22023';
  end if;
  if v.done_on > public.protection_today() then
    raise exception 'web_invalid: Une visite faite ne peut pas être dans le futur.' using errcode = '22023';
  end if;
  if v_visit and v.done_on < coalesce(c.cycle_started_on, c.identified_on) then
    raise exception 'web_invalid: Une visite de suivi ne peut pas être antérieure à l''identification du cas.' using errcode = '22023';
  end if;
  if v_visit and v.done_on is not null then
    v.in_person := (p_data ->> 'inPerson')::boolean; v.child_interviewed := (p_data ->> 'childInterviewed')::boolean;
    v.finding := p_data ->> 'finding'; v.work_elsewhere := (p_data ->> 'workElsewhere')::boolean; v.danger_now := (p_data ->> 'dangerNow')::boolean;
    v.needs_open := (p_data ->> 'needsOpen')::boolean; v.contradiction := (p_data ->> 'contradiction')::boolean;
    v.schooling := public.protection_text(p_data, 'schooling', 500); v.support := public.protection_text(p_data, 'support', 500);
    if v.finding is null or v.finding not in ('ABSENCE', 'PERSISTE', 'INDETERMINE') or v.in_person is null or v.child_interviewed is null
       or v.work_elsewhere is null or v.danger_now is null or v.needs_open is null or v.contradiction is null then
      raise exception 'web_invalid: Répondez à toutes les questions de la visite.' using errcode = '22023';
    end if;
    if v.finding = 'ABSENCE' and not (v.in_person and v.child_interviewed) then
      raise exception 'web_invalid: Sans entretien en personne avec l''enfant, le constat est « indéterminé ».' using errcode = '22023';
    end if;
    if v.finding = 'ABSENCE' and v.work_elsewhere then
      raise exception 'web_invalid: Un travail sur un autre site ou une autre tâche compte : le constat est « persiste ».' using errcode = '22023';
    end if;
  end if;
  delete from public.protection_followups where id = v.id;
  insert into public.protection_followups select v.*;
  perform public.protection_done(c, 'suivi', jsonb_strip_nulls(jsonb_build_object('kind', v.kind, 'plannedOn', v.planned_on, 'doneOn', v.done_on, 'finding', v.finding)), 'protection_followup_added');
  return public.web_protection_case(c.id);
end;
$$;

-- Same child or not: only a person says so, with a reason.
create or replace function public.web_protection_link_resolve(p_id uuid, p_version integer, p_link uuid, p_status text, p_note text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  c public.protection_cases%rowtype;
  o public.protection_cases%rowtype;
  l public.protection_case_links%rowtype;
  v_note text := left(nullif(trim(coalesce(p_note, '')), ''), 1000);
begin
  c := public.protection_lock(p_id, p_version, 'QUALIFIER');
  select * into l from public.protection_case_links where id = p_link and status = 'A_VERIFIER' and c.id in (case_id, other_id) for update;
  if not found then
    raise exception 'web_forbidden: unknown link' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('MEME_DOSSIER', 'AUTRE_EPISODE', 'AUTRE_ENFANT') or v_note is null or length(v_note) < 10 then
    raise exception 'web_invalid: Expliquez comment vous avez vérifié (au moins 10 caractères).' using errcode = '22023';
  end if;
  select * into o from public.protection_cases where id = case when l.case_id = c.id then l.other_id else l.case_id end for update;
  if not public.protection_may_open(o.restricted, o.assignee) then
    raise exception 'web_forbidden: restricted case' using errcode = '42501';
  end if;
  if p_status = 'MEME_DOSSIER' then
    if o.status in ('RESOLU', 'NON_CONFIRME', 'CLOS') or c.status not in ('A_QUALIFIER', 'EN_VERIFICATION') then
      raise exception 'web_invalid: Réunissez un dossier encore à confirmer avec un dossier ouvert. Sinon, choisissez « même enfant, autre épisode ».' using errcode = '22023';
    end if;
    -- This case joins the other one: its surveys and its history are read there, nothing is erased.
    update public.protection_cases set merged_into = o.id where id = c.id or merged_into = c.id;
    update public.protection_cases set version = version + 1, updated_at = now(), restricted = restricted or c.restricted,
           priority = case when public.protection_priority_rank(c.priority) > public.protection_priority_rank(priority) then c.priority else priority end where id = o.id;
    -- Its other open questions are now asked on the case it joined, unless they are already there.
    update public.protection_case_links x
       set case_id = case when x.case_id = c.id then o.id else x.case_id end, other_id = case when x.other_id = c.id then o.id else x.other_id end
     where x.status = 'A_VERIFIER' and x.id <> l.id and c.id in (x.case_id, x.other_id)
       and not exists (select 1 from public.protection_case_links y where o.id in (y.case_id, y.other_id) and (case when x.case_id = c.id then x.other_id else x.case_id end) in (y.case_id, y.other_id));
    delete from public.protection_case_links x where x.status = 'A_VERIFIER' and x.id <> l.id and c.id in (x.case_id, x.other_id);
    insert into public.protection_case_events (case_id, cooperative_id, kind, actor, detail)
    values (o.id, o.cooperative_id, 'lien', auth.uid(), jsonb_build_object('to', p_status, 'reason', v_note, 'ref', public.protection_child_ref(c.household_response_id, c.member_row_id)));
  elsif p_status = 'AUTRE_EPISODE' then
    update public.protection_cases set child_key = coalesce(o.child_key, o.id) where child_key = coalesce(c.child_key, c.id);
  end if;
  update public.protection_case_links set status = p_status, note = v_note, decided_by = auth.uid(), decided_at = now() where id = l.id;
  perform public.protection_done(c, 'lien', jsonb_build_object('to', p_status, 'reason', v_note, 'ref', public.protection_child_ref(o.household_response_id, o.member_row_id)), 'protection_link_resolved');
  return public.web_protection_case(c.id);
end;
$$;

create or replace function public.web_protection_services()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'name', x.name, 'area', x.area, 'contact', x.contact, 'checkedOn', x.checked_on, 'checkedBy', p.full_name, 'active', x.active)
                            order by x.active desc, x.kind, x.name), '[]'::jsonb)
    from public.protection_services x left join public.profiles p on p.id = x.checked_by
   where x.cooperative_id = public.web_require_protection();
$$;

create or replace function public.web_protection_service_save(p_id uuid, p_data jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_coop text := public.web_require_protection();
  v_id uuid;
  v_name text := public.protection_text(p_data, 'name', 200);
  v_on date := nullif(p_data ->> 'checkedOn', '')::date;
begin
  if not public.protection_may('ACCOMPAGNER') then
    raise exception 'web_forbidden: action not allowed for this role' using errcode = '42501';
  end if;
  if v_name is null or length(v_name) < 3 or v_on is null or v_on > public.protection_today()
     or coalesce(p_data ->> 'kind', '') not in ('PROTECTION', 'SANTE', 'PSYCHOSOCIAL', 'ETAT_CIVIL', 'ECOLE', 'FORMATION', 'TRANSPORT', 'AIDE_SOCIALE', 'ECONOMIE', 'GARDE', 'MAIN_OEUVRE') then
    raise exception 'web_invalid: Indiquez le type de service, son nom et la date à laquelle vous l''avez vérifié.' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.protection_services (cooperative_id, kind, name, area, contact, checked_on, checked_by)
    values (v_coop, p_data ->> 'kind', v_name, public.protection_text(p_data, 'area', 200), public.protection_text(p_data, 'contact', 200), v_on, auth.uid()) returning id into v_id;
  else
    update public.protection_services x set kind = p_data ->> 'kind', name = v_name, area = public.protection_text(p_data, 'area', 200), contact = public.protection_text(p_data, 'contact', 200),
           checked_on = v_on, checked_by = auth.uid(), active = coalesce((p_data ->> 'active')::boolean, x.active), updated_at = now()
     where x.id = p_id and x.cooperative_id = v_coop returning x.id into v_id;
    if v_id is null then
      raise exception 'web_forbidden: unknown service' using errcode = '42501';
    end if;
  end if;
  insert into public.web_access_log (cooperative_id, account_id, role, action, entity_id, detail)
  values (v_coop, auth.uid(), public.my_role(), 'protection_service_saved', v_id::text, '{}'::jsonb);
  return public.web_protection_services();
end;
$$;

-- 10. New signals: same function as 024, plus the identification date, the specialised circuit and the
-- possible links. A new signal never erases a human decision.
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
  v_planteur text;
begin
  select * into v from public.protection_evaluations where id = p_eval;
  if v.household_response_id is null then
    return null;
  end if;
  -- A case joined to another one (link below) passes its new signals on to it.
  select coalesce(merged_into, id) into v_case from public.protection_cases
   where cooperative_id = v.cooperative_id and household_response_id = v.household_response_id and member_row_id = v.member_row_id;
  if v_case is null then
    if not public.protection_needs_case(v.resultat_travail, v.priorite_protection) then
      return null;
    end if;
    insert into public.protection_cases (cooperative_id, site_id, household_response_id, member_row_id, priority, identified_on)
    values (v.cooperative_id, v.site_id, v.household_response_id, v.member_row_id, v.priorite_protection,
            (select s.visit_date::date from public.protection_submissions s where s.key = v.submission_key))
    returning id into v_case;
    update public.protection_cases set child_key = v_case where id = v_case;
    v_opened := true;
    insert into public.protection_case_events (case_id, cooperative_id, kind, detail)
    values (v_case, v.cooperative_id, 'ouvert', jsonb_build_object('evaluationId', v.id));
    -- Another case under the same planter but from another household survey may be the same child.
    -- The row number of a survey, a name or an age never decide it: a person does.
    select h.target_id into v_planteur from public.survey_responses_remote h where h.id = v.household_response_id;
    if v_planteur is not null then
      insert into public.protection_case_links (cooperative_id, case_id, other_id)
      select v.cooperative_id, v_case, c.id
        from public.protection_cases c join public.survey_responses_remote h on h.id = c.household_response_id
       where c.cooperative_id = v.cooperative_id and c.merged_into is null and c.id <> v_case and h.target_id = v_planteur and c.household_response_id <> v.household_response_id
      on conflict do nothing;
    end if;
  end if;
  -- The case shows the highest priority seen until a person qualifies it.
  update public.protection_cases c
     set priority = case when public.protection_priority_rank(v.priorite_protection) > public.protection_priority_rank(c.priority)
                         then v.priorite_protection else c.priority end,
         restricted = c.restricted or jsonb_path_exists(v.evaluation, '$.motifs[*] ? (@.regle == "PE03")'),
         version = c.version + 1,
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

-- 11. Identity checks: who they are, to be able to check them --------------------------------------------
-- The child's name and schooling come from the child survey; the age, sex and otherwise the schooling
-- from the household survey (the linked one, else a later one of the same planter that lists the
-- child). What was not collected stays null. « planter » is the head of the household: whether he is
-- the father or mother is what livesWith (question A16) says.
create or replace function public.web_protection_identities()
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_coop text := public.web_require_protection();
  v_list jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', i.id, 'siteId', i.site_id, 'siteName', s.name, 'secteurName', public.protection_sector_name(v_coop, p.id),
      'responseId', i.response_id, 'responseRevision', i.response_revision,
      'memberRowId', i.member_row_id, 'motif', i.motif, 'detail', i.detail, 'status', i.status,
      'resolution', i.resolution, 'resolvedBy', rb.full_name, 'resolvedAt', i.resolved_at, 'createdAt', i.created_at,
      'visitDate', sub.visit_date, 'agentName', ag.full_name,
      'planterCode', p.code, 'planterName', public.protection_planter_name(p.nom, p.prenoms),
      'childName', coalesce(ch.name, hh.name),
      'sex', public.protection_answer(hh.member, 'sex') #>> '{}',
      'age', public.protection_age(hh.member),
      'livesWith', public.protection_answer(ch.member, 'cl_parents') #>> '{}',
      'enrolled', case when ch.enrolled in ('0', '1') then ch.enrolled = '1' when hh.enrolled in ('00', '01') then hh.enrolled = '01' end,
      'classCode', case when ch.enrolled = '1' then public.protection_answer(ch.member, 'cl_class') #>> '{}' end,
      -- The same child was evaluated by a later version of this survey: the check can be closed.
      'evaluatedSince', exists (select 1 from public.protection_evaluations e
                                 where e.cooperative_id = v_coop and e.response_id = i.response_id and e.member_row_id = i.member_row_id
                                   and e.response_revision > i.response_revision)
    ) order by i.status, i.created_at desc), '[]'::jsonb)
    into v_list
    from public.protection_identity_checks i
    join public.protection_submissions sub on sub.key = i.submission_key
    left join public.survey_responses_remote r on r.id = i.response_id and r.cooperative_id = v_coop
    left join public.sites s on s.id = i.site_id
    left join public.profiles ag on ag.id = sub.account_id
    left join public.profiles rb on rb.id = i.resolved_by
    left join lateral (
      select m as member, case when jsonb_typeof(m -> 'sourceValue') = 'string' then nullif(trim(m ->> 'sourceValue'), '') end as name,
             public.protection_answer(m, 'cl_school_now') #>> '{}' as enrolled
        from jsonb_array_elements(coalesce(r.payload -> 'meta' -> 'rosters' -> 'hh_roster', '[]'::jsonb)) as m
       where m ->> 'rowId' = i.member_row_id
       limit 1
    ) ch on true
    left join lateral (
      select m as member, h.target_id, case when jsonb_typeof(m -> 'sourceValue') = 'string' then nullif(trim(m ->> 'sourceValue'), '') end as name,
             public.protection_answer(m, 'child_school') #>> '{}' as enrolled
        from public.survey_responses_remote h,
             jsonb_array_elements(coalesce(h.payload -> 'meta' -> 'rosters' -> 'hh_roster', '[]'::jsonb)) as m
       where h.cooperative_id = v_coop and h.template_key = 'enquete-menage' and m ->> 'rowId' = i.member_row_id
         -- Two members share this reference: nothing is said about either.
         and i.motif <> 'CORRESPONDANCE_AMBIGUE'
         and (h.id = sub.household_response_id or (r.target_id is not null and h.target_id = r.target_id))
       order by (h.id is not distinct from sub.household_response_id) desc, h.updated_at desc
       limit 1
    ) hh on true
    left join public.planteurs p on p.id = coalesce(r.target_id, hh.target_id) and p.cooperative_id = v_coop
   where i.cooperative_id = v_coop;

  if jsonb_array_length(v_list) > 0 then
    insert into public.web_access_log (cooperative_id, account_id, role, action, entity_id, detail)
    values (v_coop, auth.uid(), public.my_role(), 'protection_identities_viewed', null, jsonb_build_object('count', jsonb_array_length(v_list)));
  end if;
  return v_list;
end;
$$;

-- 12. Rights --------------------------------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'protection_today()', 'protection_day_end(date)', 'protection_answer(jsonb, text)', 'protection_age(jsonb)', 'protection_planter_name(text, text)',
    'protection_sector_name(text, text)', 'protection_may(text)', 'protection_may_open(boolean, uuid)', 'protection_zones(text)', 'protection_cases_at(text, date)',
    'protection_mask(integer[], integer)', 'protection_resolution_blockers(uuid)', 'protection_lock(uuid, integer, text)',
    'protection_done(public.protection_cases, text, jsonb, text)', 'protection_text(jsonb, text, integer)', 'protection_attach_case(uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'web_protection_board(date, date, date, jsonb, text, integer)', 'web_protection_share(date)', 'web_protection_zone_options()', 'web_protection_case(uuid)',
    'web_protection_decide(uuid, integer, text, text, jsonb)', 'web_protection_assign(uuid, integer, uuid, date)', 'web_protection_zone_set(uuid, integer, text, text)',
    'web_protection_fact_save(uuid, integer, jsonb)', 'web_protection_details_save(uuid, integer, jsonb)', 'web_protection_measure_save(uuid, integer, uuid, jsonb)',
    'web_protection_visit_save(uuid, integer, uuid, jsonb)', 'web_protection_link_resolve(uuid, integer, uuid, text, text)', 'web_protection_identities()',
    'web_protection_services()', 'web_protection_service_save(uuid, jsonb)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
