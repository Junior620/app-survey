-- 033 — ADG on every site, agents on their whole site.
--
-- Applied to the production project on 2026-12-29, with the user's agreement.
-- Needs 025 and 031 first.
--
-- Decided by the user on 2026-12-29:
--   * the « agent chef » is now called « ADG » and records and changes data on EVERY site, sector
--     and cooperative, also those created later;
--   * an ordinary agent records and changes data on the whole site he is assigned to: his sector
--     and his cooperatives no longer limit him. Elsewhere he only reads (migration 019).
-- The sector of an agent stays: it is proposed first for a new planter, and « Mon équipe » counts
-- by sector. An ADG has no site and no sector.
-- Unchanged: only the administrator and the site manager create sites (016); an agent without an
-- assignment keeps the sites of profile_sites.
--
-- The column stays is_chef and the reply isChef: the phones already installed read that name.
-- agent_assignment_cooperatives is no longer read nor written.
-- Re-runnable. To undo: give a site and a sector to every ADG, put NOT NULL back on both columns,
-- re-run can_see_site of 011, 025, then field_team of 031.

alter table public.agent_assignments alter column site_id drop not null;
alter table public.agent_assignments alter column secteur_id drop not null;
alter table public.agent_assignments drop constraint if exists agent_assignments_place_check;
alter table public.agent_assignments add constraint agent_assignments_place_check
  check (is_chef or (site_id is not null and secteur_id is not null));

-- 1. Rules ---------------------------------------------------------------------------------------

create or replace function public.is_adg()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.my_role() = 'AGENT_TERRAIN'
    and exists (
      select 1 from public.agent_assignments a
      where a.profile_id = auth.uid() and a.is_chef and a.cooperative_id = public.my_cooperative_id()
    );
$$;
-- Only for can_see_site below, which runs with full rights.
revoke all on function public.is_adg() from public, anon, authenticated;

-- Same as 011, plus the ADG: every site.
create or replace function public.can_see_site(target_site text)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select not public.is_site_scoped()
    or exists (
      select 1 from public.profile_sites ps
      where ps.profile_id = auth.uid() and ps.site_id = target_site
    )
    or coalesce(public.is_adg(), false);
$$;

-- Now only the site counts. The arguments stay: the policies of 025 pass them. Asking for the site
-- here too also refuses to move a planter to a site where the agent does not work, or to attach a
-- plot, a survey or a consent to a planter of such a site.
create or replace function public.can_act_on_cooperative(p_site text, p_secteur text, p_site_coop text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.can_see_site(p_site);
$$;

-- A training without cooperative follows its site too (before: its sessions were open to everyone).
create or replace function public.can_act_on_formation(p_formation text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select f.site_id is null or public.can_see_site(f.site_id)
    from public.formations f
    where f.id = p_formation and f.cooperative_id = public.my_cooperative_id()
  ), true);
$$;

-- 2. Saving an assignment --------------------------------------------------------------------------

-- p_adg true: ADG, the sector is ignored. Otherwise the agent works on the site of that sector only.
create or replace function public.agent_assignment_set(p_profile uuid, p_adg boolean, p_secteur text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_coop text := public.my_cooperative_id();
  v_adg boolean := coalesce(p_adg, false);
  v_secteur text := case when coalesce(p_adg, false) then null else nullif(p_secteur, '') end;
  v_role text;
  v_site text;
begin
  if v_coop is null or not public.is_admin() then
    raise exception 'web_forbidden: reserved to an administrator' using errcode = '42501';
  end if;
  select role into v_role from public.profiles where id = p_profile and cooperative_id = v_coop;
  if v_role is null then
    raise exception 'web_forbidden: account outside your cooperative' using errcode = '42501';
  end if;
  if v_role <> 'AGENT_TERRAIN' then
    raise exception 'web_invalid: Seul un agent de terrain reçoit une affectation.' using errcode = '22023';
  end if;
  if not v_adg then
    select x.site_id into v_site from public.secteurs x
     where x.id = v_secteur and x.cooperative_id = v_coop and x.status <> 'archived';
    if v_site is null then
      raise exception 'web_invalid: Secteur inconnu.' using errcode = '22023';
    end if;
  end if;

  insert into public.agent_assignments (profile_id, cooperative_id, site_id, secteur_id, is_chef, updated_at)
  values (p_profile, v_coop, v_site, v_secteur, v_adg, now())
  on conflict (profile_id) do update
     set cooperative_id = excluded.cooperative_id, site_id = excluded.site_id, secteur_id = excluded.secteur_id,
         is_chef = excluded.is_chef, updated_at = excluded.updated_at;

  -- The agent works on the site of his sector; the ADG needs no list of sites.
  if not v_adg then
    delete from public.profile_sites where profile_id = p_profile and site_id <> v_site;
    insert into public.profile_sites (profile_id, site_id, cooperative_id)
    values (p_profile, v_site, v_coop)
    on conflict do nothing;
  end if;

  insert into public.web_access_log (cooperative_id, account_id, role, action, entity_id, detail)
  values (v_coop, auth.uid(), public.my_role(), 'agent_assigned', p_profile::text,
          jsonb_build_object('adg', v_adg, 'site', v_site, 'secteur', v_secteur));
end;
$$;
revoke all on function public.agent_assignment_set(uuid, boolean, text) from public, anon;
grant execute on function public.agent_assignment_set(uuid, boolean, text) to authenticated;

-- Kept for the phones already installed (build 7 and before): same rules, the cooperatives are
-- ignored. p_secteur null still removes the assignment.
create or replace function public.agent_assignment_save(p_profile uuid, p_secteur text, p_chef boolean, p_site_coops text[])
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_coop text := public.my_cooperative_id();
begin
  if p_secteur is not null then
    perform public.agent_assignment_set(p_profile, p_chef, p_secteur);
    return;
  end if;
  if v_coop is null or not public.is_admin() then
    raise exception 'web_forbidden: reserved to an administrator' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = p_profile and cooperative_id = v_coop) then
    raise exception 'web_forbidden: account outside your cooperative' using errcode = '42501';
  end if;
  delete from public.agent_assignments where profile_id = p_profile;
  insert into public.web_access_log (cooperative_id, account_id, role, action, entity_id, detail)
  values (v_coop, auth.uid(), public.my_role(), 'agent_assigned', p_profile::text, jsonb_build_object('secteur', null));
end;
$$;

-- 3. Reading assignments ----------------------------------------------------------------------------

-- 'cooperatives' stays for a portal page opened before this migration, which reads it: all those
-- of the agent's site.
create or replace function public.agent_assignment_json(p_profile uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'isChef', a.is_chef,
    'siteId', case when a.is_chef then null else a.site_id end,
    'siteName', case when a.is_chef then null else (select s.name from public.sites s where s.id = a.site_id) end,
    'secteurId', case when a.is_chef then null else a.secteur_id end,
    'secteurName', case when a.is_chef then null else (
      select coalesce(nullif(x.payload ->> 'name', ''), x.payload ->> 'code', 'Secteur') from public.secteurs x where x.id = a.secteur_id) end,
    'cooperatives', case when a.is_chef then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by lower(c.name))
      from public.site_cooperatives c
      where c.site_id = a.site_id and c.cooperative_id = a.cooperative_id and c.status = 'active'
    ), '[]'::jsonb) end
  )
  from public.agent_assignments a
  where a.profile_id = p_profile and a.cooperative_id = public.my_cooperative_id();
$$;

-- Same as 031, except siteCooperativeIds: every active cooperative of the agent's site, so the
-- phones already installed stop refusing the others.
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
    'siteCooperativeIds', case when a.is_chef then '[]'::jsonb else coalesce((
      select jsonb_agg(c.id order by c.id)
      from public.site_cooperatives c
      where c.site_id = a.site_id and c.cooperative_id = a.cooperative_id and c.status = 'active'
    ), '[]'::jsonb) end
  ) order by a.is_chef desc, lower(coalesce(p.full_name, p.email))), '[]'::jsonb)
  from public.agent_assignments a
  join public.profiles p on p.id = a.profile_id
  where a.cooperative_id = public.my_cooperative_id() and not public.is_portal_reader();
$$;

-- Same as 025, except the agents: those of the site for each cooperative (they work on all of them),
-- those of the sector for each sector. The ADG is on every one: he is not repeated.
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
                       and p.payload ->> 'siteCooperativeId' = c.id),
        'agents', coalesce((
          select jsonb_agg(jsonb_build_object('id', a.profile_id, 'fullName', coalesce(nullif(trim(pr.full_name), ''), pr.email))
                           order by lower(coalesce(pr.full_name, pr.email)))
          from public.agent_assignments a
          join public.profiles pr on pr.id = a.profile_id
          where a.site_id = p_site and a.cooperative_id = v_site.cooperative_id and not a.is_chef
        ), '[]'::jsonb)
      ) order by c.status = 'archived', lower(c.name))
      from public.site_cooperatives c where c.cooperative_id = v_site.cooperative_id and c.site_id = p_site
    ), '[]'::jsonb),
    'sectors', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'code', coalesce(x.payload ->> 'code', ''), 'name', coalesce(x.payload ->> 'name', ''), 'status', x.status,
        'planters', (select count(*) from public.planteurs p
                     where p.cooperative_id = v_site.cooperative_id and p.site_id = p_site and p.status <> 'archived'
                       and p.payload ->> 'secteurId' = x.id),
        'agents', coalesce((
          select jsonb_agg(jsonb_build_object('id', a.profile_id, 'fullName', coalesce(nullif(trim(pr.full_name), ''), pr.email))
                           order by lower(coalesce(pr.full_name, pr.email)))
          from public.agent_assignments a
          join public.profiles pr on pr.id = a.profile_id
          where a.secteur_id = x.id and a.cooperative_id = v_site.cooperative_id and not a.is_chef
        ), '[]'::jsonb)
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
