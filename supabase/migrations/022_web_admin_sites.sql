-- 022 — Web portal, administration (lot 2): sites, their cooperatives and sectors, GPS mapping
-- settings, trainings.
--
-- LOCAL ONLY until the user says yes: never apply to the production project without that.
-- Every function is reserved to an ADMIN of the caller's cooperative (web_require_admin, 021).
-- The rows written here are the ones the phones pull (same columns, same payload keys as the
-- mobile outbox, revision raised on each change), so a change made on the web reaches the
-- phones at their next synchronisation. Payloads are merged, never replaced, so keys the web
-- does not know (a sector's responsible agent, a training's place…) are kept.
-- Sessions and attendance stay on the phones (they are taken in the field).
-- Re-runnable: only create or replace.

-- 1. Audit trail: the new administration actions ----------------------------------------------

alter table public.web_access_log drop constraint if exists web_access_log_action_check;
alter table public.web_access_log add constraint web_access_log_action_check check (action in (
  'response_detail', 'export', 'targets_set',
  'user_saved', 'campaign_created', 'campaign_closed',
  'site_saved', 'site_archived', 'sector_saved', 'sector_archived', 'site_coop_saved', 'site_coop_archived',
  'mapping_settings_saved', 'formation_created', 'formation_cancelled'
))
  not valid;

create or replace function public.web_admin_log(p_action text, p_entity text, p_detail jsonb)
returns void
language sql
volatile
security definer
set search_path = public
as $$
  insert into public.web_access_log (cooperative_id, account_id, role, action, entity_id, detail)
  values (public.my_cooperative_id(), auth.uid(), public.my_role(), p_action, p_entity, coalesce(p_detail, '{}'::jsonb));
$$;

-- A site of the admin's cooperative (archived ones too when p_archived_ok).
create or replace function public.web_admin_site(p_site text, p_archived_ok boolean)
returns public.sites
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_row public.sites%rowtype;
begin
  select * into v_row from public.sites where id = p_site and cooperative_id = public.web_require_admin();
  if not found then
    raise exception 'web_forbidden: unknown site' using errcode = '42501';
  end if;
  if not p_archived_ok and v_row.status = 'archived' then
    raise exception 'web_invalid: Ce site est archivé.' using errcode = '22023';
  end if;
  return v_row;
end;
$$;

-- 2. Sites ------------------------------------------------------------------------------------

create or replace function public.web_admin_sites()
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
    select jsonb_agg(jsonb_build_object(
      'id', s.id, 'code', s.code, 'name', s.name, 'locality', s.locality, 'status', s.status,
      'planters', (select count(*) from public.planteurs p where p.cooperative_id = v_coop and p.site_id = s.id and p.status <> 'archived'),
      'agents', (select count(*) from public.profile_sites ps join public.profiles pr on pr.id = ps.profile_id
                 where ps.site_id = s.id and pr.cooperative_id = v_coop and pr.role in ('AGENT_TERRAIN', 'RESPONSABLE_SITE')),
      'sectors', (select count(*) from public.secteurs x where x.cooperative_id = v_coop and x.site_id = s.id and x.status <> 'archived'),
      'cooperatives', (select count(*) from public.site_cooperatives c where c.cooperative_id = v_coop and c.site_id = s.id and c.status = 'active'),
      'trainings', (select count(*) from public.formations f where f.cooperative_id = v_coop and f.site_id = s.id and f.status <> 'cancelled')
    ) order by s.status = 'archived', lower(s.name))
    from public.sites s
    where s.cooperative_id = v_coop
  ), '[]'::jsonb);
end;
$$;

-- Create (p_id null) or change a site. The code stays unique in the cooperative.
create or replace function public.web_site_save(p_id text, p_code text, p_name text, p_locality text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_coop text := public.web_require_admin();
  v_code text := nullif(trim(coalesce(p_code, '')), '');
  v_name text := nullif(trim(coalesce(p_name, '')), '');
  v_id text := p_id;
begin
  if v_code is null then
    raise exception 'web_invalid: Indiquez le code du site.' using errcode = '22023';
  end if;
  if v_name is null then
    raise exception 'web_invalid: Indiquez le nom du site.' using errcode = '22023';
  end if;
  if exists (select 1 from public.sites s where s.cooperative_id = v_coop and lower(s.code) = lower(v_code) and s.id is distinct from p_id) then
    raise exception 'web_invalid: Ce code de site existe déjà.' using errcode = '22023';
  end if;
  if p_id is null then
    v_id := gen_random_uuid()::text;
    insert into public.sites (id, account_id, code, name, locality, cooperative_id, status, revision)
    values (v_id, auth.uid(), v_code, v_name, coalesce(trim(p_locality), ''), v_coop, 'active', 1);
  else
    perform public.web_admin_site(p_id, false);
    update public.sites
       set code = v_code, name = v_name, locality = coalesce(trim(p_locality), ''), revision = revision + 1
     where id = p_id;
  end if;
  perform public.web_admin_log('site_saved', v_id, jsonb_build_object('code', v_code, 'created', p_id is null));
  return (select jsonb_build_object('id', s.id, 'code', s.code, 'name', s.name, 'locality', s.locality, 'status', s.status)
          from public.sites s where s.id = v_id);
end;
$$;

-- Archive, never delete: planters, sectors and history stay.
create or replace function public.web_site_archive(p_id text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  perform public.web_admin_site(p_id, false);
  update public.sites set status = 'archived', revision = revision + 1 where id = p_id;
  perform public.web_admin_log('site_archived', p_id, '{}'::jsonb);
end;
$$;

-- Cooperatives and sectors of one site.
create or replace function public.web_site_detail(p_site text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_site public.sites%rowtype := public.web_admin_site(p_site, true);
begin
  return jsonb_build_object(
    'cooperatives', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'code', c.code, 'name', c.name, 'status', c.status,
        'planters', (select count(*) from public.planteurs p
                     where p.cooperative_id = v_site.cooperative_id and p.site_id = c.site_id and p.status <> 'archived'
                       and p.payload ->> 'siteCooperativeId' = c.id)
      ) order by c.status = 'archived', lower(c.name))
      from public.site_cooperatives c where c.cooperative_id = v_site.cooperative_id and c.site_id = p_site
    ), '[]'::jsonb),
    'sectors', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'code', coalesce(x.payload ->> 'code', ''), 'name', coalesce(x.payload ->> 'name', ''), 'status', x.status
      ) order by x.status = 'archived', lower(coalesce(x.payload ->> 'name', '')))
      from public.secteurs x where x.cooperative_id = v_site.cooperative_id and x.site_id = p_site
    ), '[]'::jsonb),
    'plantersWithoutCooperative', (
      select count(*) from public.planteurs p
      where p.cooperative_id = v_site.cooperative_id and p.site_id = p_site and p.status <> 'archived'
        and not exists (select 1 from public.site_cooperatives c
                        where c.id = p.payload ->> 'siteCooperativeId' and c.status = 'active')
    )
  );
end;
$$;

-- 3. Cooperatives of a site (migration 017) ---------------------------------------------------

create or replace function public.web_site_coop_save(p_id text, p_site text, p_code text, p_name text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_site public.sites%rowtype := public.web_admin_site(p_site, false);
  v_name text := nullif(trim(coalesce(p_name, '')), '');
  v_code text := upper(trim(coalesce(p_code, '')));
  v_id text := coalesce(p_id, gen_random_uuid()::text);
  v_now timestamptz := now();
begin
  if v_name is null then
    raise exception 'web_invalid: Indiquez le nom de la coopérative.' using errcode = '22023';
  end if;
  if p_id is not null and not exists (
    select 1 from public.site_cooperatives c where c.id = p_id and c.site_id = p_site and c.cooperative_id = v_site.cooperative_id
  ) then
    raise exception 'web_forbidden: unknown cooperative' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.site_cooperatives c
    where c.site_id = p_site and c.status = 'active' and lower(c.name) = lower(v_name) and c.id <> v_id
  ) then
    raise exception 'web_invalid: Une coopérative de ce site porte déjà ce nom.' using errcode = '22023';
  end if;
  insert into public.site_cooperatives (id, account_id, cooperative_id, site_id, code, name, status, payload, revision)
  values (v_id, auth.uid(), v_site.cooperative_id, p_site, v_code, v_name, 'active',
          jsonb_build_object('id', v_id, 'accountId', auth.uid(), 'siteId', p_site, 'code', v_code, 'name', v_name,
                             'status', 'active', 'revision', 1, 'createdAt', v_now, 'updatedAt', v_now), 1)
  on conflict (id) do update
     set code = excluded.code, name = excluded.name, status = 'active',
         payload = site_cooperatives.payload || jsonb_build_object('code', excluded.code, 'name', excluded.name, 'status', 'active',
                                                                   'revision', site_cooperatives.revision + 1, 'updatedAt', v_now),
         revision = site_cooperatives.revision + 1;
  perform public.web_admin_log('site_coop_saved', v_id, jsonb_build_object('site', p_site));
  return jsonb_build_object('id', v_id, 'code', v_code, 'name', v_name, 'status', 'active');
end;
$$;

-- Refused while planters still belong to it (same rule as the phone).
create or replace function public.web_site_coop_archive(p_id text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_coop text := public.web_require_admin();
  v_row public.site_cooperatives%rowtype;
begin
  select * into v_row from public.site_cooperatives where id = p_id and cooperative_id = v_coop;
  if not found then
    raise exception 'web_forbidden: unknown cooperative' using errcode = '42501';
  end if;
  if exists (select 1 from public.planteurs p
             where p.cooperative_id = v_coop and p.site_id = v_row.site_id and p.status <> 'archived'
               and p.payload ->> 'siteCooperativeId' = p_id) then
    raise exception 'web_invalid: Des planteurs appartiennent encore à cette coopérative : changez-les de coopérative avant de la retirer.' using errcode = '22023';
  end if;
  update public.site_cooperatives
     set status = 'archived', payload = payload || jsonb_build_object('status', 'archived', 'revision', revision + 1),
         revision = revision + 1
   where id = p_id;
  perform public.web_admin_log('site_coop_archived', p_id, jsonb_build_object('site', v_row.site_id));
end;
$$;

-- 4. Sectors (payload as written by the phone: id, accountId, siteId, code, name, status) -----

create or replace function public.web_sector_save(p_id text, p_site text, p_code text, p_name text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_site public.sites%rowtype := public.web_admin_site(p_site, false);
  v_code text := trim(coalesce(p_code, ''));
  v_name text := nullif(trim(coalesce(p_name, '')), '');
  v_id text := coalesce(p_id, gen_random_uuid()::text);
begin
  if v_name is null then
    raise exception 'web_invalid: Indiquez le nom du secteur.' using errcode = '22023';
  end if;
  if p_id is not null and not exists (
    select 1 from public.secteurs x where x.id = p_id and x.site_id = p_site and x.cooperative_id = v_site.cooperative_id
  ) then
    raise exception 'web_forbidden: unknown sector' using errcode = '42501';
  end if;
  insert into public.secteurs (id, account_id, cooperative_id, site_id, payload, status, revision)
  values (v_id, auth.uid(), v_site.cooperative_id, p_site,
          jsonb_build_object('id', v_id, 'accountId', auth.uid(), 'siteId', p_site, 'code', v_code, 'name', v_name,
                             'status', 'active', 'revision', 1), 'active', 1)
  on conflict (id) do update
     set payload = secteurs.payload || jsonb_build_object('code', v_code, 'name', v_name, 'revision', secteurs.revision + 1),
         revision = secteurs.revision + 1;
  perform public.web_admin_log('sector_saved', v_id, jsonb_build_object('site', p_site));
  return jsonb_build_object('id', v_id, 'code', v_code, 'name', v_name, 'status', 'active');
end;
$$;

create or replace function public.web_sector_archive(p_id text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_coop text := public.web_require_admin();
begin
  update public.secteurs
     set status = 'archived', payload = payload || jsonb_build_object('status', 'archived', 'revision', revision + 1),
         revision = revision + 1
   where id = p_id and cooperative_id = v_coop;
  if not found then
    raise exception 'web_forbidden: unknown sector' using errcode = '42501';
  end if;
  perform public.web_admin_log('sector_archived', p_id, '{}'::jsonb);
end;
$$;

-- 5. GPS mapping settings (one row per cooperative, migration 014) ----------------------------

create or replace function public.web_mapping_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_coop text := public.web_require_admin();
begin
  return coalesce((select payload from public.mapping_settings where id = v_coop), '{}'::jsonb);
end;
$$;

-- Only the known keys are kept; the phones clamp every value again when they read them.
create or replace function public.web_mapping_settings_save(p_settings jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_coop text := public.web_require_admin();
  v_clean jsonb;
begin
  if jsonb_typeof(p_settings) <> 'object' then
    raise exception 'web_invalid: Réglages illisibles.' using errcode = '22023';
  end if;
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into v_clean
  from jsonb_each(p_settings)
  where key in ('accuracyExcellentM', 'accuracyAcceptableM', 'accuracyWeakM', 'autoKind', 'autoDistanceM',
                'autoIntervalS', 'pointMinS', 'overlapTolerancePct', 'areaGapPct', 'allowExternalGnss');
  insert into public.mapping_settings (id, account_id, cooperative_id, payload, revision)
  values (v_coop, auth.uid(), v_coop, v_clean, 1)
  on conflict (id) do update set payload = excluded.payload, revision = mapping_settings.revision + 1;
  perform public.web_admin_log('mapping_settings_saved', v_coop, v_clean);
  return v_clean;
end;
$$;

-- 6. Trainings --------------------------------------------------------------------------------

-- Everything the trainings page needs for one site: the trainings, the site's planters with
-- their cooperative, who was present at which theme, and the cooperatives (for the rates).
create or replace function public.web_trainings(p_site text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_site public.sites%rowtype := public.web_admin_site(p_site, true);
  v_coop text := v_site.cooperative_id;
begin
  return jsonb_build_object(
    'formations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', f.id,
        'title', coalesce(f.payload ->> 'title', f.payload ->> 'theme', 'Formation'),
        'theme', coalesce(f.payload ->> 'theme', ''),
        'status', f.status,
        'siteCooperativeId', f.payload ->> 'siteCooperativeId',
        'lieu', f.payload ->> 'lieu',
        'formateur', f.payload ->> 'formateur',
        'createdAt', f.created_at,
        'sessions', (select count(*) from public.seances se where se.cooperative_id = v_coop and se.formation_id = f.id and se.status <> 'cancelled'),
        'present', (select count(distinct pa.planteur_id) from public.participations pa
                    join public.seances se on se.id = pa.seance_id
                    where pa.cooperative_id = v_coop and se.formation_id = f.id and pa.status <> 'archived'
                      and pa.payload ->> 'attendance' = 'present')
      ) order by f.created_at desc)
      from public.formations f where f.cooperative_id = v_coop and f.site_id = p_site
    ), '[]'::jsonb),
    'planters', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'cooperativeId', p.payload ->> 'siteCooperativeId'))
      from public.planteurs p where p.cooperative_id = v_coop and p.site_id = p_site and p.status <> 'archived'
    ), '[]'::jsonb),
    'attendances', coalesce((
      select jsonb_agg(distinct jsonb_build_object('planteurId', pa.planteur_id, 'theme', coalesce(f.payload ->> 'theme', '')))
      from public.participations pa
      join public.seances se on se.id = pa.seance_id
      join public.formations f on f.id = se.formation_id
      where pa.cooperative_id = v_coop and f.site_id = p_site and f.status <> 'cancelled'
        and pa.status <> 'archived' and pa.payload ->> 'attendance' = 'present'
    ), '[]'::jsonb),
    'cooperatives', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by lower(c.name))
      from public.site_cooperatives c where c.cooperative_id = v_coop and c.site_id = p_site and c.status = 'active'
    ), '[]'::jsonb)
  );
end;
$$;

-- As on the phone, the chosen theme is the training's title.
create or replace function public.web_formation_create(p_site text, p_theme text, p_site_coop text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_site public.sites%rowtype := public.web_admin_site(p_site, false);
  v_theme text := nullif(trim(coalesce(p_theme, '')), '');
  v_id text := gen_random_uuid()::text;
begin
  if v_theme is null or length(v_theme) > 160 then
    raise exception 'web_invalid: Choisissez le thème de la formation.' using errcode = '22023';
  end if;
  if p_site_coop is not null and not exists (
    select 1 from public.site_cooperatives c where c.id = p_site_coop and c.site_id = p_site and c.status = 'active'
  ) then
    raise exception 'web_invalid: Coopérative inconnue sur ce site.' using errcode = '22023';
  end if;
  insert into public.formations (id, account_id, cooperative_id, site_id, payload, status, revision)
  values (v_id, auth.uid(), v_site.cooperative_id, p_site,
          jsonb_build_object('id', v_id, 'siteId', p_site, 'title', v_theme, 'theme', v_theme,
                             'siteCooperativeId', p_site_coop, 'status', 'planned', 'revision', 1),
          'planned', 1);
  perform public.web_admin_log('formation_created', v_id, jsonb_build_object('site', p_site, 'theme', v_theme));
  return jsonb_build_object('id', v_id, 'theme', v_theme, 'status', 'planned');
end;
$$;

create or replace function public.web_formation_cancel(p_id text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_coop text := public.web_require_admin();
begin
  update public.formations
     set status = 'cancelled', payload = payload || jsonb_build_object('status', 'cancelled', 'revision', revision + 1),
         revision = revision + 1
   where id = p_id and cooperative_id = v_coop and status <> 'cancelled';
  if not found then
    raise exception 'web_forbidden: unknown or already cancelled training' using errcode = '42501';
  end if;
  perform public.web_admin_log('formation_cancelled', p_id, '{}'::jsonb);
end;
$$;

-- 7. Grants -----------------------------------------------------------------------------------

do $$
declare
  f text;
begin
  foreach f in array array['public.web_admin_log(text, text, jsonb)', 'public.web_admin_site(text, boolean)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'public.web_admin_sites()',
    'public.web_site_save(text, text, text, text)',
    'public.web_site_archive(text)',
    'public.web_site_detail(text)',
    'public.web_site_coop_save(text, text, text, text)',
    'public.web_site_coop_archive(text)',
    'public.web_sector_save(text, text, text, text)',
    'public.web_sector_archive(text)',
    'public.web_mapping_settings()',
    'public.web_mapping_settings_save(jsonb)',
    'public.web_trainings(text)',
    'public.web_formation_create(text, text, text)',
    'public.web_formation_cancel(text)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
