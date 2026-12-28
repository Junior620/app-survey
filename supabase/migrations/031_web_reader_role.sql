-- 031 — Web portal: role UTILISATEUR (« Utilisateur »), read-only.
--
-- LOCAL ONLY until the user says yes: never apply to the production project without that.
-- Needs 025, 028 and 029 first. Independent of 030.
--
-- What it may read, for its own cooperative: web_reader_me() (who am I), web_field_scope(),
-- web_planters() and web_parcel_map(). No child, no survey, no phone number, no CNI, no account.
-- Everything else is closed. The older policies only stop « AUDITEUR » by name, so any new role
-- would read almost every table and write into many: a RESTRICTIVE policy closes them all for
-- this role, whatever the other policies allow. The other roles are not concerned.
--
-- !! A later migration that creates a table a signed-in user may reach must close it too, with
--    select public.close_to_portal_reader('public.my_table'); a test checks that none is forgotten.
-- Re-runnable. To undo: give another role to these accounts, drop the policies named
-- « portal_reader_closed », then re-run 028 (guard) and 024 to 026 (web_user_save, field_team).

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in (
  'AGENT_TERRAIN', 'RESPONSABLE_SITE', 'RESPONSABLE_DURABILITE', 'REFERENT_PROTECTION', 'AUDITEUR', 'UTILISATEUR', 'ADMIN'
));

create or replace function public.is_portal_reader()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.my_role() = 'UTILISATEUR', false);
$$;
revoke all on function public.is_portal_reader() from public, anon;
grant execute on function public.is_portal_reader() to authenticated;

-- 1. Tables: closed to this role ---------------------------------------------------------------------

create or replace function public.close_to_portal_reader(p_table regclass)
returns void
language plpgsql
set search_path = public
as $$
begin
  execute format('drop policy if exists portal_reader_closed on %s', p_table);
  execute format('create policy portal_reader_closed on %s as restrictive for all to authenticated
                  using (not (select public.is_portal_reader())) with check (not (select public.is_portal_reader()))', p_table);
end;
$$;
revoke all on function public.close_to_portal_reader(regclass) from public, anon, authenticated;

do $$
declare
  t regclass;
begin
  for t in
    select c.oid::regclass from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and c.relrowsecurity
  loop
    perform public.close_to_portal_reader(t);
  end loop;
end $$;

-- Photos, signatures and documents.
drop policy if exists portal_reader_closed on storage.objects;
create policy portal_reader_closed on storage.objects as restrictive for all to authenticated
  using (not (select public.is_portal_reader())) with check (not (select public.is_portal_reader()));

-- 2. Functions that run with full rights and did not look at the role ----------------------------------

-- Writes of the phones (device_report, protection_submit): refused where they land.
create or replace function public.refuse_portal_reader()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_portal_reader() then
    raise exception 'web_forbidden: read-only account' using errcode = '42501';
  end if;
  return null;
end;
$$;
revoke all on function public.refuse_portal_reader() from public, anon, authenticated;

do $$
declare
  t text;
begin
  foreach t in array array['devices', 'protection_submissions'] loop
    execute format('drop trigger if exists refuse_portal_reader on public.%I', t);
    execute format('create trigger refuse_portal_reader before insert or update or delete on public.%I
                    for each statement execute function public.refuse_portal_reader()', t);
  end loop;
end $$;

-- Same as 025, plus the last condition.
create or replace function public.field_team()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'profileId', a.profile_id,
    'fullName', coalesce(nullif(trim(p.full_name), ''), p.email, 'Agent'),
    'siteId', a.site_id,
    'secteurId', a.secteur_id,
    'isChef', a.is_chef,
    'siteCooperativeIds', coalesce((
      select jsonb_agg(c.site_cooperative_id order by c.site_cooperative_id)
      from public.agent_assignment_cooperatives c where c.profile_id = a.profile_id
    ), '[]'::jsonb)
  ) order by a.is_chef desc, lower(coalesce(p.full_name, p.email))), '[]'::jsonb)
  from public.agent_assignments a
  join public.profiles p on p.id = a.profile_id
  where a.cooperative_id = public.my_cooperative_id() and not public.is_portal_reader();
$$;

create or replace function public.agent_assignment_json(p_profile uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'siteId', a.site_id,
    'siteName', (select s.name from public.sites s where s.id = a.site_id),
    'secteurId', a.secteur_id,
    'secteurName', (select coalesce(nullif(x.payload ->> 'name', ''), x.payload ->> 'code', 'Secteur') from public.secteurs x where x.id = a.secteur_id),
    'isChef', a.is_chef,
    'cooperatives', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by lower(c.name))
      from public.site_cooperatives c
      where c.site_id = a.site_id and c.cooperative_id = a.cooperative_id and c.status = 'active'
        and (a.is_chef or exists (select 1 from public.agent_assignment_cooperatives ac
                                  where ac.profile_id = a.profile_id and ac.site_cooperative_id = c.id))
    ), '[]'::jsonb)
  )
  from public.agent_assignments a
  where a.profile_id = p_profile and a.cooperative_id = public.my_cooperative_id() and not public.is_portal_reader();
$$;

-- 3. What it may read ----------------------------------------------------------------------------------

-- Same as 028, plus UTILISATEUR: sites and campaigns, planters, mapped plots.
create or replace function public.web_require_field_reader()
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_coop text := public.my_cooperative_id();
begin
  if v_coop is null or coalesce(public.my_role(), '') not in ('ADMIN', 'RESPONSABLE_DURABILITE', 'UTILISATEUR') then
    raise exception 'web_forbidden: reserved to administrators, sustainability and traceability, and portal readers' using errcode = '42501';
  end if;
  return v_coop;
end;
$$;

-- For the sign-in of the portal: nobody but a reader gets a row.
create or replace function public.web_reader_me()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('role', p.role, 'cooperativeId', p.cooperative_id, 'fullName', p.full_name)
    from public.profiles p
   where p.id = auth.uid() and p.cooperative_id is not null and p.role = 'UTILISATEUR';
$$;
revoke all on function public.web_reader_me() from public, anon;
grant execute on function public.web_reader_me() to authenticated;

-- 4. The administrator may give this role: same as 024, plus UTILISATEUR ---------------------------------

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
  if p_role is null or p_role not in ('AGENT_TERRAIN', 'RESPONSABLE_SITE', 'RESPONSABLE_DURABILITE', 'REFERENT_PROTECTION', 'AUDITEUR', 'UTILISATEUR', 'ADMIN') then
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
