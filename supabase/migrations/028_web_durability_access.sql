-- 028 — Web portal: « Durabilité et traçabilité » (role RESPONSABLE_DURABILITE) also reads the
-- planters and the mapped plots, besides child protection (024).
--
-- LOCAL ONLY until the user says yes: never apply to the production project without that.
-- Needs 027 first.
--
-- What it opens, read-only, for the person's own cooperative:
--   * web_field_scope(): the sites and campaigns of the header;
--   * web_planters(): planters with the state of their annual survey, never the survey itself;
--   * web_parcel_map() (027), through its guard web_require_parcel_reader().
-- What stays closed to this role: web_profile() is unchanged (null), so surveys, their export,
-- the dashboard, accounts, campaigns, settings and the log refuse it as before. The role
-- REFERENT_PROTECTION keeps child protection only.
-- No table, column, policy or trigger changes: the phones already installed are not concerned.
-- Re-runnable: create or replace. To undo: drop web_planters and web_field_scope, re-run 027.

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
  if v_coop is null or coalesce(public.my_role(), '') not in ('ADMIN', 'RESPONSABLE_DURABILITE') then
    raise exception 'web_forbidden: reserved to administrators and to sustainability and traceability' using errcode = '42501';
  end if;
  return v_coop;
end;
$$;

create or replace function public.web_require_parcel_reader()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select public.web_require_field_reader();
$$;

-- Same rows as web_sites() and web_campaigns() (020), which stay reserved to the administrator.
create or replace function public.web_field_scope()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_coop text := public.web_require_field_reader();
begin
  return jsonb_build_object(
    'sites', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'code', s.code, 'name', s.name) order by s.name)
      from public.sites s
      where s.cooperative_id = v_coop and public.can_see_site(s.id) and coalesce(s.status, 'active') <> 'archived'
    ), '[]'::jsonb),
    'campaigns', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'startsOn', c.starts_on, 'endsOn', c.ends_on, 'status', c.status)
                       order by c.starts_on desc)
      from public.campaigns c
      where c.cooperative_id = v_coop
    ), '[]'::jsonb)
  );
end;
$$;

-- One row per active planter. Same rules as buildPlanterRows (apps/web/src/domain/planters.ts),
-- which builds the administrator's list from the surveys: a test compares both. No survey id,
-- answer, phone number or CNI is returned.
create or replace function public.web_planters(p_site text, p_campaign text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_coop text := public.web_require_field_reader();
begin
  perform public.web_assert_site(p_site);
  return coalesce((
    with annual as (
      select
        r.target_id,
        bool_or(r.business_status = 'submitted') as finalized,
        max(r.updated_at) as last_at,
        -- The agent of the latest finalized survey, else of the latest received.
        (array_agg(pr.full_name order by (r.business_status = 'submitted') desc, r.updated_at desc))[1] as agent
      from public.survey_responses_remote r
      left join public.profiles pr on pr.id = r.account_id
      where r.cooperative_id = v_coop
        and public.can_see_site(r.site_id)
        and r.business_status <> 'preview'
        and r.template_key = 'enquete-annuelle-exploitation'
        and r.target_id is not null
        and (p_site is null or r.site_id = p_site)
        and (p_campaign is null or r.campaign_id = p_campaign)
      group by r.target_id
    )
    select jsonb_agg(jsonb_build_object(
      'id', p.id,
      'code', p.code,
      'name', nullif(trim(coalesce(p.nom, '') || ' ' || coalesce(p.prenoms, '')), ''),
      'siteId', s.id,
      'siteName', s.name,
      'annual', case when a.target_id is null then 'aucune' when a.finalized then 'finalisee' else 'en_cours' end,
      'lastReceivedAt', a.last_at,
      'agentName', a.agent
    ) order by s.name, p.code)
    from public.planteurs p
    join public.sites s on s.id = p.site_id and s.cooperative_id = v_coop and coalesce(s.status, 'active') <> 'archived'
    left join annual a on a.target_id = p.id
    where p.cooperative_id = v_coop
      and coalesce(p.status, 'active') <> 'archived'
      and public.can_see_site(s.id)
      and (p_site is null or p.site_id = p_site)
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.web_require_field_reader() from public, anon, authenticated;
revoke all on function public.web_require_parcel_reader() from public, anon, authenticated;
revoke all on function public.web_field_scope() from public, anon;
revoke all on function public.web_planters(text, text) from public, anon;
grant execute on function public.web_field_scope() to authenticated;
grant execute on function public.web_planters(text, text) to authenticated;
