-- 025 — Field agents by sector and cooperatives.
--
-- Applied to the production project on 2026-12-20, with the user's agreement.
--
-- A field agent (AGENT_TERRAIN) is assigned to ONE sector of a site, either:
--   * as « agent chef »: every cooperative of the site, including those created later, plus the
--     follow-up of the agents of the sector in the app (field_team());
--   * as agent: the cooperatives the administrator picks. Several agents share a sector with
--     different cooperatives.
-- Agents still READ the whole cooperative (migration 019). They now WRITE only for the planters
-- of their sector and cooperatives, and for the trainings of their cooperatives: the app shows the
-- others as « Consultation seule », and the policies below refuse them.
-- An agent without an assignment keeps the site rule of migration 011, so nothing changes for
-- existing accounts until the administrator assigns them.
-- Re-runnable: create if not exists / create or replace / drop policy if exists.

-- 1. Tables --------------------------------------------------------------------------------------

create table if not exists public.agent_assignments (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  cooperative_id text not null,
  site_id text not null,
  secteur_id text not null,
  is_chef boolean not null default false,
  updated_at timestamptz not null default now()
);
create index if not exists idx_agent_assignments_secteur on public.agent_assignments (cooperative_id, secteur_id);

-- Cooperatives of a (non chef) agent. A chef has none here: all cooperatives of the site are his.
create table if not exists public.agent_assignment_cooperatives (
  profile_id uuid not null references public.agent_assignments (profile_id) on delete cascade,
  site_cooperative_id text not null,
  cooperative_id text not null,
  primary key (profile_id, site_cooperative_id)
);
create index if not exists idx_agent_assignment_coops_coop on public.agent_assignment_cooperatives (site_cooperative_id);

-- Everyone of the cooperative may read who works where (the app shows it); only the functions
-- below write (no insert / update / delete policy).
alter table public.agent_assignments enable row level security;
alter table public.agent_assignment_cooperatives enable row level security;
revoke insert, update, delete on public.agent_assignments from anon, authenticated;
revoke insert, update, delete on public.agent_assignment_cooperatives from anon, authenticated;
revoke all on public.agent_assignments from anon;
revoke all on public.agent_assignment_cooperatives from anon;

drop policy if exists "agent_assignments_select" on public.agent_assignments;
create policy "agent_assignments_select" on public.agent_assignments for select
  using (cooperative_id = public.my_cooperative_id());
drop policy if exists "agent_assignment_cooperatives_select" on public.agent_assignment_cooperatives;
create policy "agent_assignment_cooperatives_select" on public.agent_assignment_cooperatives for select
  using (cooperative_id = public.my_cooperative_id());

-- 2. Rules ---------------------------------------------------------------------------------------

-- Can the signed-in account record or change data for a planter of this site, sector and
-- cooperative (planteurs.payload: secteurId, siteCooperativeId)? The site itself is checked by
-- can_see_site() in each policy.
--   * roles not limited to sites (admin, sustainability, protection): yes;
--   * no assignment, or an assignment on another site: yes (site rule of 011);
--   * planter of another sector of the agent's site: no;
--   * agent chef: every cooperative; agent: only his cooperatives (a planter without cooperative: no).
create or replace function public.can_act_on_cooperative(p_site text, p_secteur text, p_site_coop text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when not public.is_site_scoped() then true
    else coalesce((
      select case
        when p_site is distinct from a.site_id then true
        when nullif(p_secteur, '') is not null and p_secteur <> a.secteur_id then false
        when a.is_chef then true
        else exists (
          select 1 from public.agent_assignment_cooperatives c
          where c.profile_id = a.profile_id and c.site_cooperative_id = nullif(p_site_coop, '')
        )
      end
      from public.agent_assignments a
      where a.profile_id = auth.uid()
    ), true)
  end;
$$;

-- Same question for rows attached to a planter, a plot, a training or a training session.
-- An unknown parent (not pushed yet) falls back to the site rule.
create or replace function public.can_act_on_planteur(p_planteur text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select public.can_act_on_cooperative(p.site_id, p.payload ->> 'secteurId', p.payload ->> 'siteCooperativeId')
    from public.planteurs p
    where p.id = p_planteur and p.cooperative_id = public.my_cooperative_id()
  ), true);
$$;

create or replace function public.can_act_on_parcelle(p_parcelle text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select public.can_act_on_planteur(x.planteur_id)
    from public.parcelles x
    where x.id = p_parcelle and x.cooperative_id = public.my_cooperative_id()
  ), true);
$$;

-- A training without cooperative stays on the site rule.
create or replace function public.can_act_on_formation(p_formation text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select case
      when nullif(f.payload ->> 'siteCooperativeId', '') is null then true
      else public.can_act_on_cooperative(f.site_id, null, f.payload ->> 'siteCooperativeId')
    end
    from public.formations f
    where f.id = p_formation and f.cooperative_id = public.my_cooperative_id()
  ), true);
$$;

create or replace function public.can_act_on_seance(p_seance text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select public.can_act_on_formation(s.formation_id)
    from public.seances s
    where s.id = p_seance and s.cooperative_id = public.my_cooperative_id()
  ), true);
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.can_act_on_cooperative(text, text, text)',
    'public.can_act_on_planteur(text)',
    'public.can_act_on_parcelle(text)',
    'public.can_act_on_formation(text)',
    'public.can_act_on_seance(text)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;

-- 3. Write policies: the rules of 009 / 011 / 012 / 013 / 014, plus the cooperative check -------
-- (insert: the new row; update: the stored row and the new one, so a planter cannot be moved
-- out of or into a cooperative the agent does not work on).

do $$
declare
  t text;
  site_rule text;
  coop_old text;
  coop_new text;
begin
  for t, site_rule, coop_old, coop_new in
    select * from (values
      ('planteurs', 'public.can_see_site(site_id)',
        $r$public.can_act_on_cooperative(site_id, payload ->> 'secteurId', payload ->> 'siteCooperativeId')$r$,
        $r$public.can_act_on_cooperative(site_id, payload ->> 'secteurId', payload ->> 'siteCooperativeId')$r$),
      ('parcelles', 'public.can_see_site(site_id)',
        'public.can_act_on_planteur(planteur_id)', 'public.can_act_on_planteur(planteur_id)'),
      ('survey_consents_remote', 'public.can_see_site(site_id)',
        'public.can_act_on_planteur(planteur_id)', 'public.can_act_on_planteur(planteur_id)'),
      ('survey_responses_remote', 'public.can_see_site(site_id)',
        $r$(case target_type when 'planteur' then public.can_act_on_planteur(target_id) when 'parcelle' then public.can_act_on_parcelle(target_id) else true end)$r$,
        $r$(case target_type when 'planteur' then public.can_act_on_planteur(target_id) when 'parcelle' then public.can_act_on_parcelle(target_id) else true end)$r$),
      ('geometry_versions_remote', 'public.can_see_site(site_id)',
        'public.can_act_on_parcelle(parcelle_id)', 'public.can_act_on_parcelle(parcelle_id)'),
      ('map_features', 'public.can_see_site(site_id)',
        '(planteur_id is null or public.can_act_on_planteur(planteur_id))', '(planteur_id is null or public.can_act_on_planteur(planteur_id))'),
      ('formations', 'public.can_see_site(site_id)',
        $r$(nullif(payload ->> 'siteCooperativeId', '') is null or public.can_act_on_cooperative(site_id, null, payload ->> 'siteCooperativeId'))$r$,
        $r$(nullif(payload ->> 'siteCooperativeId', '') is null or public.can_act_on_cooperative(site_id, null, payload ->> 'siteCooperativeId'))$r$),
      ('seances', 'true',
        'public.can_act_on_formation(formation_id)', 'public.can_act_on_formation(formation_id)'),
      ('participations', 'true',
        'public.can_act_on_seance(seance_id)', 'public.can_act_on_seance(seance_id)')
    ) as v(t, site_rule, coop_old, coop_new)
  loop
    if to_regclass('public.' || t) is null then
      continue;
    end if;
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format(
      'create policy %I on public.%I for insert
         with check (
           cooperative_id = public.my_cooperative_id()
           and account_id = auth.uid()
           and public.my_role() <> ''AUDITEUR''
           and %s
           and %s
         )',
      t || '_insert', t, site_rule, coop_new);
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format(
      'create policy %I on public.%I for update
         using (
           cooperative_id = public.my_cooperative_id()
           and public.my_role() <> ''AUDITEUR''
           and %s
           and %s
         )
         with check (cooperative_id = public.my_cooperative_id() and %s)',
      t || '_update', t, site_rule, coop_old, coop_new);
  end loop;
end;
$$;

-- 4. Saving an assignment (administrator, from the portal or the phone) --------------------------

alter table public.web_access_log drop constraint if exists web_access_log_action_check;
alter table public.web_access_log add constraint web_access_log_action_check check (action in (
  'response_detail', 'export', 'targets_set',
  'user_saved', 'campaign_created', 'campaign_closed',
  'site_saved', 'site_archived', 'sector_saved', 'sector_archived', 'site_coop_saved', 'site_coop_archived',
  'mapping_settings_saved', 'formation_created', 'formation_cancelled',
  'device_forgotten',
  'protection_case_viewed', 'protection_case_qualified', 'protection_case_assigned', 'protection_followup_added',
  'protection_identity_resolved',
  'agent_assigned'
))
  not valid;

-- p_secteur null: the assignment is removed (the agent keeps the sites of profile_sites).
-- Otherwise the agent works on that sector, and on its site only (profile_sites is set to it).
-- A chef needs no cooperative; an agent needs at least one active cooperative of the site.
create or replace function public.agent_assignment_save(p_profile uuid, p_secteur text, p_chef boolean, p_site_coops text[])
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_coop text := public.my_cooperative_id();
  v_role text;
  v_site text;
  v_coops text[] := array(select distinct x from unnest(coalesce(p_site_coops, '{}'::text[])) as x where nullif(x, '') is not null);
begin
  if v_coop is null or not public.is_admin() then
    raise exception 'web_forbidden: reserved to an administrator' using errcode = '42501';
  end if;
  select role into v_role from public.profiles where id = p_profile and cooperative_id = v_coop;
  if v_role is null then
    raise exception 'web_forbidden: account outside your cooperative' using errcode = '42501';
  end if;

  if p_secteur is null then
    delete from public.agent_assignments where profile_id = p_profile;
    insert into public.web_access_log (cooperative_id, account_id, role, action, entity_id, detail)
    values (v_coop, auth.uid(), public.my_role(), 'agent_assigned', p_profile::text, jsonb_build_object('secteur', null));
    return;
  end if;

  if v_role <> 'AGENT_TERRAIN' then
    raise exception 'web_invalid: Seul un agent de terrain est affecté à un secteur.' using errcode = '22023';
  end if;
  select x.site_id into v_site from public.secteurs x
   where x.id = p_secteur and x.cooperative_id = v_coop and x.status <> 'archived';
  if v_site is null then
    raise exception 'web_invalid: Secteur inconnu.' using errcode = '22023';
  end if;
  if exists (
    select 1 from unnest(v_coops) as wanted(id)
    where not exists (select 1 from public.site_cooperatives c
                      where c.id = wanted.id and c.site_id = v_site and c.cooperative_id = v_coop and c.status = 'active')
  ) then
    raise exception 'web_invalid: Coopérative inconnue sur ce site.' using errcode = '22023';
  end if;
  if not coalesce(p_chef, false) and cardinality(v_coops) = 0 then
    raise exception 'web_invalid: Choisissez au moins une coopérative pour cet agent.' using errcode = '22023';
  end if;

  insert into public.agent_assignments (profile_id, cooperative_id, site_id, secteur_id, is_chef, updated_at)
  values (p_profile, v_coop, v_site, p_secteur, coalesce(p_chef, false), now())
  on conflict (profile_id) do update
     set cooperative_id = excluded.cooperative_id, site_id = excluded.site_id, secteur_id = excluded.secteur_id,
         is_chef = excluded.is_chef, updated_at = excluded.updated_at;
  delete from public.agent_assignment_cooperatives where profile_id = p_profile;
  if not coalesce(p_chef, false) then
    insert into public.agent_assignment_cooperatives (profile_id, site_cooperative_id, cooperative_id)
    select p_profile, id, v_coop from unnest(v_coops) as wanted(id);
  end if;

  -- The agent works on the site of his sector.
  delete from public.profile_sites where profile_id = p_profile and site_id <> v_site;
  insert into public.profile_sites (profile_id, site_id, cooperative_id)
  values (p_profile, v_site, v_coop)
  on conflict do nothing;

  insert into public.web_access_log (cooperative_id, account_id, role, action, entity_id, detail)
  values (v_coop, auth.uid(), public.my_role(), 'agent_assigned', p_profile::text,
          jsonb_build_object('secteur', p_secteur, 'chef', coalesce(p_chef, false), 'cooperatives', v_coops));
end;
$$;

revoke all on function public.agent_assignment_save(uuid, text, boolean, text[]) from public, anon;
grant execute on function public.agent_assignment_save(uuid, text, boolean, text[]) to authenticated;

-- An account that stops being a field agent loses its sector.
create or replace function public.drop_assignment_on_role_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role is distinct from 'AGENT_TERRAIN' then
    delete from public.agent_assignments where profile_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists drop_assignment_on_role_change on public.profiles;
create trigger drop_assignment_on_role_change after update of role on public.profiles
  for each row when (old.role is distinct from new.role)
  execute function public.drop_assignment_on_role_change();

-- 5. Reading assignments -------------------------------------------------------------------------

-- The assignment of one account, with names, for the portal and the phone's admin screens.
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
  where a.profile_id = p_profile and a.cooperative_id = public.my_cooperative_id();
$$;

revoke all on function public.agent_assignment_json(uuid) from public, anon;
grant execute on function public.agent_assignment_json(uuid) to authenticated;

-- Every assigned field agent of the cooperative, for the phone: its own rights, and the team of
-- an agent chef. Same reach as the profiles policy (any member of the cooperative).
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
  where a.cooperative_id = public.my_cooperative_id();
$$;

revoke all on function public.field_team() from public, anon;
grant execute on function public.field_team() to authenticated;

-- 6. Portal: accounts and sites show the assignments ----------------------------------------------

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
    'assignment', public.agent_assignment_json(p.id),
    'createdAt', p.created_at
  )
  from public.profiles p
  where p.id = p_id;
$$;

-- Site detail of 022, plus who works on each sector and each cooperative.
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
          select jsonb_agg(jsonb_build_object('id', a.profile_id, 'fullName', coalesce(nullif(trim(pr.full_name), ''), pr.email), 'isChef', a.is_chef)
                           order by a.is_chef desc, lower(coalesce(pr.full_name, pr.email)))
          from public.agent_assignments a
          join public.profiles pr on pr.id = a.profile_id
          where a.cooperative_id = v_site.cooperative_id and a.site_id = p_site
            and (a.is_chef or exists (select 1 from public.agent_assignment_cooperatives ac
                                      where ac.profile_id = a.profile_id and ac.site_cooperative_id = c.id))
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
          select jsonb_agg(jsonb_build_object('id', a.profile_id, 'fullName', coalesce(nullif(trim(pr.full_name), ''), pr.email), 'isChef', a.is_chef)
                           order by a.is_chef desc, lower(coalesce(pr.full_name, pr.email)))
          from public.agent_assignments a
          join public.profiles pr on pr.id = a.profile_id
          where a.secteur_id = x.id and a.cooperative_id = v_site.cooperative_id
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
