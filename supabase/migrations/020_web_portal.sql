-- 020_web_portal.sql — Web admin portal (read side).
--
-- NOT APPLIED TO PRODUCTION. Written and tested on a local database only
-- (apps/web/rls). Apply to the production project only after an explicit « oui ».
--
-- What it adds:
--   1. campaign_targets: the planters an administrator targets for a campaign and a site;
--   2. web_access_log: append-only trace of sensitive reads, exports and target changes;
--   3. web_sensitive_keys: which answer keys, rosters and questionnaires are sensitive;
--   4. web_* functions: the only way the portal reads survey data. They apply the
--      cooperative, the sites of the account (can_see_site) and the role, and they mask
--      sensitive answers BEFORE the data leaves the database.
--
-- The indicators, the list and the export all read web_scope_responses(), so they agree.
-- Mirror tables stay readable as before (migration 019): closing that is a separate change.

-- 1. Campaign targets --------------------------------------------------------------------

create table if not exists public.campaign_targets (
  cooperative_id text not null,
  campaign_id text not null,
  site_id text not null,
  planteur_id text not null,
  account_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (cooperative_id, campaign_id, site_id, planteur_id)
);

create index if not exists idx_campaign_targets_scope
  on public.campaign_targets (cooperative_id, campaign_id, site_id);

alter table public.campaign_targets enable row level security;

drop policy if exists "campaign_targets_select" on public.campaign_targets;
create policy "campaign_targets_select" on public.campaign_targets for select
  using (cooperative_id = public.my_cooperative_id() and public.can_see_site(site_id));

drop policy if exists "campaign_targets_admin_insert" on public.campaign_targets;
create policy "campaign_targets_admin_insert" on public.campaign_targets for insert
  with check (cooperative_id = public.my_cooperative_id() and public.is_admin() and account_id = auth.uid());

drop policy if exists "campaign_targets_admin_delete" on public.campaign_targets;
create policy "campaign_targets_admin_delete" on public.campaign_targets for delete
  using (cooperative_id = public.my_cooperative_id() and public.is_admin());

-- 2. Access log (append-only, written by the functions below) ------------------------------

create table if not exists public.web_access_log (
  id bigint generated always as identity primary key,
  cooperative_id text not null,
  account_id uuid not null,
  role text not null,
  action text not null check (action in ('response_detail', 'export', 'targets_set')),
  entity_id text,
  detail jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now()
);

create index if not exists idx_web_access_log_coop_time
  on public.web_access_log (cooperative_id, occurred_at desc);

alter table public.web_access_log enable row level security;

drop policy if exists "web_access_log_admin_read" on public.web_access_log;
create policy "web_access_log_admin_read" on public.web_access_log for select
  using (public.is_admin() and cooperative_id = public.my_cooperative_id());

revoke insert, update, delete on public.web_access_log from authenticated, anon;

-- 3. Sensitive keys -------------------------------------------------------------------------
-- kind = answer: one answer key; roster: the rows of this roster (their names and answers);
-- questionnaire: the whole response. Kept equal to apps/web/src/security/sensitiveKeys.ts
-- by a unit test.

create table if not exists public.web_sensitive_keys (
  kind text not null check (kind in ('answer', 'roster', 'questionnaire')),
  key text not null,
  category text not null check (category in ('enfant', 'revenu', 'identite', 'gps', 'photo', 'signature')),
  primary key (kind, key)
);

alter table public.web_sensitive_keys enable row level security;
drop policy if exists "web_sensitive_keys_read" on public.web_sensitive_keys;
create policy "web_sensitive_keys_read" on public.web_sensitive_keys for select to authenticated using (true);
revoke insert, update, delete on public.web_sensitive_keys from authenticated, anon;

insert into public.web_sensitive_keys (kind, key, category) values
  ('answer', 'hhlist', 'enfant'),
  ('answer', 'hunting_rev', 'revenu'),
  ('answer', 'min_inc', 'revenu'),
  ('answer', 'tree_rev', 'revenu'),
  ('answer', 'worker_cash', 'revenu'),
  ('answer', 'worker_inkind', 'revenu'),
  ('answer', 'worker_list', 'identite'),
  ('answer', 'worker_othvalue', 'revenu'),
  ('roster', 'hh_roster', 'enfant'),
  ('roster', 'worker_roster', 'identite'),
  ('questionnaire', 'protection-enfant-education', 'enfant'),
  ('questionnaire', 'protection-enfant-travail', 'enfant')
on conflict (kind, key) do update set category = excluded.category;

-- 4. Profile and rights ---------------------------------------------------------------------

-- The web portal is reserved to the administrator (decision of 17/12/2026).
-- Every other role gets null, so every web_* function refuses it (web_require_profile)
-- and web_scope_responses returns nothing. The rights table below (web_may_read) still
-- applies to the administrator: photos and signatures are never returned.
create or replace function public.web_profile()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case public.my_role()
    when 'ADMIN' then 'admin'
    else null
  end
  where public.my_cooperative_id() is not null;
$$;

-- Same table as ALLOWED_CATEGORIES in sensitiveKeys.ts. Photos and signatures: never.
create or replace function public.web_may_read(p_profile text, p_category text)
returns boolean
language sql
immutable
as $$
  select case p_profile
    when 'admin' then p_category in ('enfant', 'revenu', 'identite', 'gps')
    when 'durabilite' then p_category in ('enfant', 'revenu', 'identite')
    when 'agent' then p_category in ('identite')
    else false
  end;
$$;

create or replace function public.web_require_profile()
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_profile text := public.web_profile();
begin
  if v_profile is null then
    raise exception 'web_forbidden: no portal profile' using errcode = '42501';
  end if;
  return v_profile;
end;
$$;

-- A site asked by the portal must be one the account may see.
create or replace function public.web_assert_site(p_site text)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_site is null then
    return;
  end if;
  if not exists (
    select 1 from public.sites s
    where s.id = p_site and s.cooperative_id = public.my_cooperative_id() and public.can_see_site(s.id)
  ) then
    raise exception 'web_forbidden: site not visible' using errcode = '42501';
  end if;
end;
$$;

-- 5. Masking --------------------------------------------------------------------------------

create or replace function public.web_mask_value(p_key text, p_value jsonb, p_in_child boolean, p_profile text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_category text;
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then
    return p_value;
  end if;
  select category into v_category from public.web_sensitive_keys where kind = 'answer' and key = p_key;
  if v_category is null and p_in_child then
    v_category := 'enfant';
  end if;
  -- GPS answers are GeoJSON serialised in a string (geoAnswer.ts).
  if v_category is null
     and jsonb_typeof(p_value) = 'string'
     and (p_value #>> '{}') ~ '^\s*\{\s*"type"\s*:'
     and position('"coordinates"' in (p_value #>> '{}')) > 0 then
    v_category := 'gps';
  end if;
  if v_category is not null and not public.web_may_read(p_profile, v_category) then
    return jsonb_build_object('masked', v_category);
  end if;
  return p_value;
end;
$$;

create or replace function public.web_mask_answers(p_answers jsonb, p_in_child boolean, p_profile text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    jsonb_object_agg(
      e.key,
      case
        when jsonb_typeof(e.value) = 'object' and e.value ? 'value'
          then jsonb_set(e.value, '{value}', public.web_mask_value(e.key, e.value -> 'value', p_in_child, p_profile))
        else public.web_mask_value(e.key, e.value, p_in_child, p_profile)
      end
    ),
    '{}'::jsonb
  )
  from jsonb_each(case when jsonb_typeof(p_answers) = 'object' then p_answers else '{}'::jsonb end) as e;
$$;

create or replace function public.web_mask_rosters(p_rosters jsonb, p_in_child boolean, p_profile text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  r record;
  v_out jsonb := '{}'::jsonb;
  v_rows jsonb;
  v_row jsonb;
  v_child boolean;
  v_name_category text;
  v_hide boolean;
begin
  if p_rosters is null or jsonb_typeof(p_rosters) <> 'object' then
    return coalesce(p_rosters, '{}'::jsonb);
  end if;
  for r in select key, value from jsonb_each(p_rosters) loop
    select category into v_name_category from public.web_sensitive_keys where kind = 'roster' and key = r.key;
    v_child := p_in_child or v_name_category = 'enfant';
    if p_in_child then
      v_name_category := 'enfant';
    end if;
    if jsonb_typeof(r.value) <> 'array' then
      v_out := v_out || jsonb_build_object(r.key, r.value);
      continue;
    end if;
    v_rows := '[]'::jsonb;
    for v_row in select value from jsonb_array_elements(r.value) loop
      if jsonb_typeof(v_row) = 'object' then
        v_hide := v_name_category is not null and not public.web_may_read(p_profile, v_name_category);
        -- The row id is kept as stored: nothing is invented for a row.
        v_row := v_row || jsonb_build_object(
          'sourceValue', case when v_hide then 'null'::jsonb else coalesce(v_row -> 'sourceValue', 'null'::jsonb) end,
          'answers', public.web_mask_answers(coalesce(v_row -> 'answers', '{}'::jsonb), v_child, p_profile),
          'rosters', public.web_mask_rosters(coalesce(v_row -> 'rosters', '{}'::jsonb), v_child, p_profile)
        );
        if v_hide then
          v_row := v_row || jsonb_build_object('nameMasked', v_name_category);
        end if;
      end if;
      v_rows := v_rows || jsonb_build_array(v_row);
    end loop;
    v_out := v_out || jsonb_build_object(r.key, v_rows);
  end loop;
  return v_out;
end;
$$;

create or replace function public.web_mask_payload(p_payload jsonb, p_template text, p_profile text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_category text;
  v_meta jsonb := p_payload -> 'meta';
  v_out jsonb;
begin
  select category into v_category from public.web_sensitive_keys where kind = 'questionnaire' and key = p_template;
  if v_category is not null and not public.web_may_read(p_profile, v_category) then
    return '{}'::jsonb;
  end if;
  if coalesce(v_meta ->> 'responseShape', '') = 'hierarchical' then
    v_out := p_payload || jsonb_build_object(
      'answers', public.web_mask_answers(coalesce(p_payload -> 'answers', '{}'::jsonb), false, p_profile),
      'rosters', public.web_mask_rosters(coalesce(p_payload -> 'rosters', '{}'::jsonb), false, p_profile)
    );
    if jsonb_typeof(v_meta -> 'answers') = 'object' or jsonb_typeof(v_meta -> 'rosters') = 'object' then
      v_out := v_out || jsonb_build_object('meta', v_meta || jsonb_build_object(
        'answers', public.web_mask_answers(coalesce(v_meta -> 'answers', '{}'::jsonb), false, p_profile),
        'rosters', public.web_mask_rosters(coalesce(v_meta -> 'rosters', '{}'::jsonb), false, p_profile)
      ));
    end if;
    return v_out;
  end if;
  -- Flat legacy payload { key: value, meta }.
  select coalesce(jsonb_object_agg(e.key, case when e.key = 'meta' then e.value else public.web_mask_value(e.key, e.value, false, p_profile) end), '{}'::jsonb)
    into v_out
  from jsonb_each(case when jsonb_typeof(p_payload) = 'object' then p_payload else '{}'::jsonb end) as e;
  return v_out;
end;
$$;

-- Categories actually removed from a masked payload.
create or replace function public.web_masked_categories(p_masked jsonb, p_template text, p_profile text)
returns text[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(distinct c order by c), '{}'::text[])
  from (
    select jsonb_path_query(p_masked, '$.**.masked') #>> '{}' as c
    union all
    select jsonb_path_query(p_masked, '$.**.nameMasked') #>> '{}'
    union all
    select k.category from public.web_sensitive_keys k
    where k.kind = 'questionnaire' and k.key = p_template and not public.web_may_read(p_profile, k.category)
  ) as x
  where c is not null;
$$;

-- 6. Scope (internal: never granted to clients) ---------------------------------------------

create or replace function public.web_scope_responses(
  p_site text,
  p_campaign text,
  p_status text default 'toutes',
  p_questionnaire text default null,
  p_older_than_days integer default null
)
returns setof public.survey_responses_remote
language sql
stable
security definer
set search_path = public
as $$
  select r.*
  from public.survey_responses_remote r
  where public.web_profile() is not null
    and r.cooperative_id = public.my_cooperative_id()
    and public.can_see_site(r.site_id)
    and r.business_status <> 'preview'
    and (p_site is null or r.site_id = p_site)
    and (p_campaign is null or r.campaign_id = p_campaign)
    and (p_questionnaire is null or r.template_key = p_questionnaire)
    and (
      coalesce(p_status, 'toutes') = 'toutes'
      or (p_status = 'finalisee' and r.business_status = 'submitted')
      or (p_status = 'en_cours' and r.business_status in ('draft', 'in_progress'))
    )
    and (
      p_older_than_days is null
      or (r.business_status in ('draft', 'in_progress') and r.updated_at < now() - make_interval(days => p_older_than_days))
    );
$$;

create or replace function public.web_response_rows(
  p_site text,
  p_campaign text,
  p_status text default 'toutes',
  p_questionnaire text default null,
  p_older_than_days integer default null
)
returns table (
  id text,
  site_id text,
  site_name text,
  campaign_id text,
  template_key text,
  template_version text,
  status text,
  target_id text,
  planter_code text,
  planter_name text,
  agent_name text,
  received_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    r.id,
    r.site_id,
    coalesce(s.name, ''),
    r.campaign_id,
    r.template_key,
    r.template_version,
    r.business_status,
    r.target_id,
    p.code,
    case
      when public.web_profile() = 'auditeur' then null
      else nullif(trim(coalesce(p.nom, '') || ' ' || coalesce(p.prenoms, '')), '')
    end,
    pr.full_name,
    r.updated_at
  from public.web_scope_responses(p_site, p_campaign, p_status, p_questionnaire, p_older_than_days) r
  left join public.sites s on s.id = r.site_id and s.cooperative_id = r.cooperative_id
  left join public.planteurs p on p.id = r.target_id and p.cooperative_id = r.cooperative_id
  left join public.profiles pr on pr.id = r.account_id;
$$;

create or replace function public.web_row_json(
  id text, site_id text, site_name text, campaign_id text, template_key text, template_version text,
  status text, target_id text, planter_code text, planter_name text, agent_name text, received_at timestamptz
)
returns jsonb
language sql
immutable
as $$
  select jsonb_build_object(
    'id', id, 'siteId', site_id, 'siteName', site_name, 'campaignId', campaign_id,
    'templateKey', template_key, 'templateVersion', template_version, 'status', status,
    'targetId', target_id, 'planterCode', planter_code, 'planterName', planter_name,
    'agentName', agent_name, 'receivedAt', received_at
  );
$$;

-- 7. Portal functions (granted to authenticated) ---------------------------------------------

create or replace function public.web_session()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_profile text := public.web_require_profile();
begin
  return (
    select jsonb_build_object('userId', p.id, 'fullName', p.full_name, 'role', p.role, 'profile', v_profile)
    from public.profiles p where p.id = auth.uid()
  );
end;
$$;

create or replace function public.web_sites()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.web_require_profile();
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'code', s.code, 'name', s.name) order by s.name)
    from public.sites s
    where s.cooperative_id = public.my_cooperative_id()
      and public.can_see_site(s.id)
      and coalesce(s.status, 'active') <> 'archived'
  ), '[]'::jsonb);
end;
$$;

create or replace function public.web_campaigns()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.web_require_profile();
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'startsOn', c.starts_on, 'endsOn', c.ends_on, 'status', c.status)
                     order by c.starts_on desc)
    from public.campaigns c
    where c.cooperative_id = public.my_cooperative_id()
  ), '[]'::jsonb);
end;
$$;

create or replace function public.web_dashboard(p_site text, p_campaign text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  perform public.web_require_profile();
  perform public.web_assert_site(p_site);
  with sc as (
    select * from public.web_scope_responses(p_site, p_campaign, 'toutes', null, null)
  ),
  annual as (
    select * from sc where template_key = 'enquete-annuelle-exploitation'
  ),
  fin as (
    select * from annual where business_status = 'submitted'
  ),
  vis_sites as (
    select s.id, s.name
    from public.sites s
    where s.cooperative_id = public.my_cooperative_id()
      and public.can_see_site(s.id)
      and coalesce(s.status, 'active') <> 'archived'
      and (p_site is null or s.id = p_site)
  ),
  tg as (
    select t.site_id, t.planteur_id
    from public.campaign_targets t
    join vis_sites v on v.id = t.site_id
    where t.cooperative_id = public.my_cooperative_id() and t.campaign_id = p_campaign
  ),
  totals as (
    select
      (select count(distinct planteur_id) from tg) as target_count,
      (select count(distinct f.target_id) from fin f where f.target_id in (select planteur_id from tg)) as covered,
      (select count(*) from fin) as finalized,
      (select count(*) from annual where business_status in ('draft', 'in_progress')) as in_progress
  ),
  per_day as (
    select to_char(f.updated_at at time zone 'Africa/Douala', 'YYYY-MM-DD') as day, count(*) as n
    from fin f group by 1
  ),
  series as (
    select day, sum(n) over (order by day) as cumulative from per_day
  ),
  bars as (
    select
      v.id, v.name,
      (select count(distinct t.planteur_id) from tg t where t.site_id = v.id) as target_count,
      (select count(distinct f.target_id) from fin f
         where f.site_id = v.id and f.target_id in (select t.planteur_id from tg t where t.site_id = v.id)) as covered,
      (select count(*) from fin f where f.site_id = v.id) as finalized
    from vis_sites v
  ),
  versions as (
    select template_key, template_version, count(*) as n from sc group by 1, 2
  )
  select jsonb_build_object(
    'coverage', jsonb_build_object(
      'targetCount', case when t.target_count = 0 then null else t.target_count end,
      'covered', case when t.target_count = 0 then null else t.covered end,
      'remaining', case when t.target_count = 0 then null else t.target_count - t.covered end,
      'rate', case when t.target_count = 0 then null else t.covered::numeric / t.target_count end,
      'finalized', t.finalized,
      'inProgress', t.in_progress
    ),
    'series', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'cumulative', cumulative) order by day) from series), '[]'::jsonb),
    'bySite', coalesce((select jsonb_agg(jsonb_build_object(
        'siteId', b.id, 'siteName', b.name,
        'targetCount', case when b.target_count = 0 then null else b.target_count end,
        'covered', case when b.target_count = 0 then null else b.covered end,
        'finalized', b.finalized) order by b.name) from bars b), '[]'::jsonb),
    'versions', coalesce((select jsonb_agg(jsonb_build_object('templateKey', template_key, 'templateVersion', template_version, 'count', n)
        order by template_key, template_version) from versions), '[]'::jsonb),
    'staleInProgress', (select count(*) from public.web_scope_responses(p_site, p_campaign, 'en_cours', null, 7)),
    'lastReceivedAt', (select max(updated_at) from sc)
  )
  into v_result
  from totals t;
  return v_result;
end;
$$;

create or replace function public.web_responses(
  p_site text,
  p_campaign text,
  p_status text default 'toutes',
  p_questionnaire text default null,
  p_older_than_days integer default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.web_require_profile();
  perform public.web_assert_site(p_site);
  return jsonb_build_object(
    'total', (select count(*) from public.web_scope_responses(p_site, p_campaign, p_status, p_questionnaire, p_older_than_days)),
    'rows', coalesce((
      select jsonb_agg(public.web_row_json(x.id, x.site_id, x.site_name, x.campaign_id, x.template_key, x.template_version,
                                           x.status, x.target_id, x.planter_code, x.planter_name, x.agent_name, x.received_at)
                       order by x.received_at desc, x.id)
      from (
        select * from public.web_response_rows(p_site, p_campaign, p_status, p_questionnaire, p_older_than_days)
        order by received_at desc, id
        limit least(greatest(coalesce(p_limit, 50), 1), 500) offset greatest(coalesce(p_offset, 0), 0)
      ) x
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.web_export_responses(
  p_site text,
  p_campaign text,
  p_status text default 'toutes',
  p_questionnaire text default null,
  p_older_than_days integer default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_profile text := public.web_require_profile();
  v_rows jsonb;
begin
  if v_profile not in ('admin', 'durabilite', 'auditeur') then
    raise exception 'web_forbidden: export not allowed' using errcode = '42501';
  end if;
  perform public.web_assert_site(p_site);
  select coalesce(jsonb_agg(public.web_row_json(x.id, x.site_id, x.site_name, x.campaign_id, x.template_key, x.template_version,
                                                x.status, x.target_id, x.planter_code, x.planter_name, x.agent_name, x.received_at)
                            order by x.received_at desc, x.id), '[]'::jsonb)
    into v_rows
  from public.web_response_rows(p_site, p_campaign, p_status, p_questionnaire, p_older_than_days) x;
  insert into public.web_access_log (cooperative_id, account_id, role, action, entity_id, detail)
  values (public.my_cooperative_id(), auth.uid(), public.my_role(), 'export', null,
          jsonb_build_object('site', p_site, 'campaign', p_campaign, 'status', p_status,
                             'questionnaire', p_questionnaire, 'rows', jsonb_array_length(v_rows)));
  return v_rows;
end;
$$;

create or replace function public.web_response_detail(p_id text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_profile text := public.web_require_profile();
  v_row record;
  v_payload jsonb;
  v_masked jsonb;
  v_categories text[];
begin
  select * into v_row from public.web_response_rows(null, null, 'toutes', null, null) x where x.id = p_id;
  if not found then
    raise exception 'web_forbidden: response not found or not visible' using errcode = '42501';
  end if;
  select r.payload into v_payload from public.survey_responses_remote r where r.id = p_id;
  v_masked := public.web_mask_payload(coalesce(v_payload, '{}'::jsonb), v_row.template_key, v_profile);
  v_categories := public.web_masked_categories(v_masked, v_row.template_key, v_profile);
  insert into public.web_access_log (cooperative_id, account_id, role, action, entity_id, detail)
  values (public.my_cooperative_id(), auth.uid(), public.my_role(), 'response_detail', p_id,
          jsonb_build_object('masked', to_jsonb(v_categories)));
  return jsonb_build_object(
    'row', public.web_row_json(v_row.id, v_row.site_id, v_row.site_name, v_row.campaign_id, v_row.template_key,
                               v_row.template_version, v_row.status, v_row.target_id, v_row.planter_code,
                               v_row.planter_name, v_row.agent_name, v_row.received_at),
    'payload', v_masked,
    'maskedCategories', to_jsonb(v_categories)
  );
end;
$$;

create or replace function public.web_remaining_planters(p_site text, p_campaign text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_profile text := public.web_require_profile();
begin
  perform public.web_assert_site(p_site);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.id, 'code', p.code,
      'name', case when v_profile = 'auditeur' then null else nullif(trim(coalesce(p.nom, '') || ' ' || coalesce(p.prenoms, '')), '') end,
      'siteName', s.name) order by s.name, p.code)
    from public.campaign_targets t
    join public.sites s on s.id = t.site_id and s.cooperative_id = t.cooperative_id
    join public.planteurs p on p.id = t.planteur_id and p.cooperative_id = t.cooperative_id
    where t.cooperative_id = public.my_cooperative_id()
      and t.campaign_id = p_campaign
      and public.can_see_site(t.site_id)
      and (p_site is null or t.site_id = p_site)
      and not exists (
        select 1 from public.web_scope_responses(t.site_id, p_campaign, 'finalisee', 'enquete-annuelle-exploitation', null) f
        where f.target_id = t.planteur_id
      )
  ), '[]'::jsonb);
end;
$$;

create or replace function public.web_target_candidates(p_campaign text, p_site text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if public.web_require_profile() <> 'admin' then
    raise exception 'web_forbidden: targets are managed by an administrator' using errcode = '42501';
  end if;
  perform public.web_assert_site(p_site);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.id, 'code', p.code,
      'name', nullif(trim(coalesce(p.nom, '') || ' ' || coalesce(p.prenoms, '')), ''),
      'targeted', exists (
        select 1 from public.campaign_targets t
        where t.cooperative_id = p.cooperative_id and t.campaign_id = p_campaign and t.site_id = p_site and t.planteur_id = p.id
      )) order by p.code)
    from public.planteurs p
    where p.cooperative_id = public.my_cooperative_id() and p.site_id = p_site and coalesce(p.status, 'active') <> 'archived'
  ), '[]'::jsonb);
end;
$$;

create or replace function public.web_set_targets(p_campaign text, p_site text, p_planteurs text[])
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_coop text := public.my_cooperative_id();
  v_count integer;
begin
  if public.web_require_profile() <> 'admin' then
    raise exception 'web_forbidden: targets are managed by an administrator' using errcode = '42501';
  end if;
  perform public.web_assert_site(p_site);
  if not exists (select 1 from public.campaigns c where c.id = p_campaign and c.cooperative_id = v_coop) then
    raise exception 'web_forbidden: unknown campaign' using errcode = '42501';
  end if;
  if exists (
    select 1 from unnest(coalesce(p_planteurs, '{}'::text[])) as wanted(id)
    where not exists (
      select 1 from public.planteurs p where p.id = wanted.id and p.cooperative_id = v_coop and p.site_id = p_site
    )
  ) then
    raise exception 'web_invalid: planter outside this site' using errcode = '22023';
  end if;
  delete from public.campaign_targets where cooperative_id = v_coop and campaign_id = p_campaign and site_id = p_site;
  insert into public.campaign_targets (cooperative_id, campaign_id, site_id, planteur_id, account_id)
  select distinct v_coop, p_campaign, p_site, wanted.id, auth.uid()
  from unnest(coalesce(p_planteurs, '{}'::text[])) as wanted(id);
  get diagnostics v_count = row_count;
  insert into public.web_access_log (cooperative_id, account_id, role, action, entity_id, detail)
  values (v_coop, auth.uid(), public.my_role(), 'targets_set', p_campaign,
          jsonb_build_object('site', p_site, 'count', v_count));
  return v_count;
end;
$$;

-- 8. Grants ---------------------------------------------------------------------------------

do $$
declare
  f text;
begin
  -- Internal helpers: no direct call from a client (they return unmasked rows or raw payloads).
  foreach f in array array[
    'public.web_scope_responses(text, text, text, text, integer)',
    'public.web_response_rows(text, text, text, text, integer)',
    'public.web_mask_value(text, jsonb, boolean, text)',
    'public.web_mask_answers(jsonb, boolean, text)',
    'public.web_mask_rosters(jsonb, boolean, text)',
    'public.web_mask_payload(jsonb, text, text)',
    'public.web_masked_categories(jsonb, text, text)',
    'public.web_require_profile()',
    'public.web_assert_site(text)',
    'public.web_row_json(text, text, text, text, text, text, text, text, text, text, text, timestamptz)',
    'public.web_may_read(text, text)',
    'public.web_profile()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  -- Portal entry points.
  foreach f in array array[
    'public.web_session()',
    'public.web_sites()',
    'public.web_campaigns()',
    'public.web_dashboard(text, text)',
    'public.web_responses(text, text, text, text, integer, integer, integer)',
    'public.web_export_responses(text, text, text, text, integer)',
    'public.web_response_detail(text)',
    'public.web_remaining_planters(text, text)',
    'public.web_target_candidates(text, text)',
    'public.web_set_targets(text, text, text[])'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
