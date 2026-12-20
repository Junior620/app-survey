-- 021 — Web portal, administration (lot 1): accounts, campaigns, activity log, reports.
--
-- LOCAL ONLY until the user says yes: never apply to the production project without that.
-- Same rules as the mobile admin screens, enforced here instead of in the client:
--   * every function is reserved to an ADMIN of the caller's cooperative (web_require_admin);
--   * an account is read or changed only inside that cooperative (or a fresh account without
--     cooperative yet, right after its creation by the admin-users function);
--   * an admin cannot take the ADMIN role away from their own account;
--   * campaigns written here are pulled by the phones like the ones created on a phone
--     (same columns, payload and revision);
--   * each change is written to web_access_log (migration 020).
-- Re-runnable: only create or replace.

-- 1. Guard and audit ----------------------------------------------------------------------------

-- The portal's audit trail (020) now also records the administration changes.
alter table public.web_access_log drop constraint if exists web_access_log_action_check;
alter table public.web_access_log add constraint web_access_log_action_check check (action in (
  'response_detail', 'export', 'targets_set',
  'user_saved', 'campaign_created', 'campaign_closed'
))
  not valid;

create or replace function public.web_require_admin()
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_coop text := public.my_cooperative_id();
begin
  if public.web_require_profile() <> 'admin' or v_coop is null then
    raise exception 'web_forbidden: reserved to an administrator' using errcode = '42501';
  end if;
  return v_coop;
end;
$$;

-- 2. Accounts ---------------------------------------------------------------------------------

create or replace function public.web_user_json(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', p.id,
    'email', coalesce(p.email, ''),
    'fullName', coalesce(nullif(trim(p.full_name), ''), p.email, 'Utilisateur'),
    'role', p.role,
    'region', p.region,
    'siteIds', coalesce((select jsonb_agg(ps.site_id order by ps.site_id) from public.profile_sites ps where ps.profile_id = p.id), '[]'::jsonb),
    'createdAt', p.created_at
  )
  from public.profiles p
  where p.id = p_id;
$$;

create or replace function public.web_users()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_coop text := public.web_require_admin();
begin
  return coalesce((
    select jsonb_agg(public.web_user_json(p.id) order by lower(coalesce(p.full_name, p.email)))
    from public.profiles p
    where p.cooperative_id = v_coop
  ), '[]'::jsonb);
end;
$$;

-- Name, role, region and sites of an account. Same reach as the mobile app (RLS of migration
-- 009): an account of the admin's cooperative, or one without cooperative, which joins it here.
-- A new account is first created by the admin-users function, then saved here.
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
  if p_role is null or p_role not in ('AGENT_TERRAIN', 'RESPONSABLE_SITE', 'RESPONSABLE_DURABILITE', 'AUDITEUR', 'ADMIN') then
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

-- 3. Campaigns --------------------------------------------------------------------------------

create or replace function public.web_campaign_create(p_name text, p_starts date, p_ends date)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_coop text := public.web_require_admin();
  v_id text := gen_random_uuid()::text;
  v_name text := nullif(trim(coalesce(p_name, '')), '');
  v_now timestamptz := now();
begin
  if v_name is null then
    raise exception 'web_invalid: Indiquez le nom de la campagne.' using errcode = '22023';
  end if;
  if p_starts is null or p_ends is null then
    raise exception 'web_invalid: Indiquez les dates de début et de fin.' using errcode = '22023';
  end if;
  if p_ends < p_starts then
    raise exception 'web_invalid: La date de fin doit suivre la date de début.' using errcode = '22023';
  end if;
  insert into public.campaigns (id, account_id, cooperative_id, name, starts_on, ends_on, status, payload, revision, created_at, updated_at)
  values (v_id, auth.uid(), v_coop, v_name, p_starts, p_ends, 'active',
          jsonb_build_object('id', v_id, 'name', v_name, 'startsOn', p_starts, 'endsOn', p_ends, 'status', 'active',
                             'cooperativeId', v_coop, 'createdAt', v_now),
          1, v_now, v_now);
  insert into public.web_access_log (cooperative_id, account_id, role, action, entity_id, detail)
  values (v_coop, auth.uid(), public.my_role(), 'campaign_created', v_id, jsonb_build_object('name', v_name));
  return jsonb_build_object('id', v_id, 'name', v_name, 'startsOn', p_starts, 'endsOn', p_ends, 'status', 'active');
end;
$$;

-- Closing is final, as on the phone. The revision goes up so the phones take the change.
create or replace function public.web_campaign_close(p_id text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_coop text := public.web_require_admin();
  v_row public.campaigns%rowtype;
begin
  select * into v_row from public.campaigns where id = p_id and cooperative_id = v_coop;
  if not found then
    raise exception 'web_forbidden: unknown campaign' using errcode = '42501';
  end if;
  if v_row.status <> 'closed' then
    update public.campaigns
       set status = 'closed',
           payload = coalesce(payload, '{}'::jsonb) || jsonb_build_object('status', 'closed'),
           revision = revision + 1
     where id = p_id;
    insert into public.web_access_log (cooperative_id, account_id, role, action, entity_id, detail)
    values (v_coop, auth.uid(), public.my_role(), 'campaign_closed', p_id, jsonb_build_object('name', v_row.name));
  end if;
  return jsonb_build_object('id', v_row.id, 'name', v_row.name, 'startsOn', v_row.starts_on, 'endsOn', v_row.ends_on, 'status', 'closed');
end;
$$;

-- 4. Activity log (written by the phones, migration 018) ---------------------------------------

create or replace function public.web_activity(p_account uuid, p_limit integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_coop text := public.web_require_admin();
begin
  return coalesce((
    select jsonb_agg(line order by (line ->> 'occurredAt') desc)
    from (
      select jsonb_build_object(
        'id', a.id, 'accountId', a.account_id, 'agentName', a.agent_name, 'entityType', a.entity_type,
        'entityId', a.entity_id, 'operation', a.operation, 'summary', a.summary, 'occurredAt', a.occurred_at
      ) as line
      from public.activity_log a
      where a.cooperative_id = v_coop and (p_account is null or a.account_id = p_account)
      order by a.occurred_at desc
      limit least(greatest(coalesce(p_limit, 300), 1), 1000)
    ) recent
  ), '[]'::jsonb);
end;
$$;

-- 5. Reports: the four figures of the mobile « Rapports » screen --------------------------------

create or replace function public.web_report()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_coop text := public.web_require_admin();
begin
  return jsonb_build_object(
    'sitesActive', (select count(*) from public.sites s where s.cooperative_id = v_coop and coalesce(s.status, 'active') = 'active'),
    'agents', (select count(*) from public.profiles p where p.cooperative_id = v_coop and p.role = 'AGENT_TERRAIN'),
    'responses', (select count(*) from public.survey_responses_remote r where r.cooperative_id = v_coop),
    'questionnairesPublished', (select count(*) from public.questionnaires_remote q where q.cooperative_id = v_coop and q.status = 'published')
  );
end;
$$;

-- 6. Grants -----------------------------------------------------------------------------------

do $$
declare
  f text;
begin
  foreach f in array array['public.web_require_admin()', 'public.web_user_json(uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'public.web_users()',
    'public.web_user_save(uuid, text, text, text, text[])',
    'public.web_campaign_create(text, date, date)',
    'public.web_campaign_close(text)',
    'public.web_activity(uuid, integer)',
    'public.web_report()'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
