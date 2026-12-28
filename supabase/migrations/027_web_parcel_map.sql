-- 027 — Web portal: the mapped plots, for the satellite map and the « sans parcelle » figure.
--
-- LOCAL ONLY until the user says yes: never apply to the production project without that.
--
-- One read-only function and its guard, reserved to an ADMIN of the caller's cooperative.
-- No table, column, policy or trigger changes: the phones already installed are not concerned.
-- Re-runnable: create or replace. To undo: drop function public.web_parcel_map(text, boolean);

-- Who may read the plots: the administrator. Migration 028 replaces this guard to add
-- « Durabilité et traçabilité »; running 027 again after it closes that access.
create or replace function public.web_require_parcel_reader()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select public.web_require_admin();
$$;
revoke all on function public.web_require_parcel_reader() from public, anon, authenticated;

-- The latest active capture of every active plot: same rule as mapping_quality_report (015), so
-- the number of plots is the same on both. measuredHa is the area computed by the server on the
-- ellipsoid; it is null for a plot known by a single GPS point. The declared area is not returned.
-- p_outlines false: the list without the contours, for the figures of the Planteurs page.
create or replace function public.web_parcel_map(p_site text default null, p_outlines boolean default true)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  v_coop text := public.web_require_parcel_reader();
begin
  perform public.web_assert_site(p_site);
  return coalesce((
    with latest as (
      select distinct on (g.parcelle_id)
        g.parcelle_id, g.geom, g.is_valid, g.area_ha_server, g.created_at
      from public.geometry_versions_remote g
      where g.cooperative_id = v_coop and g.status = 'active' and g.parcelle_id is not null
      order by g.parcelle_id, g.created_at desc
    )
    select jsonb_agg(jsonb_build_object(
      'id', p.id,
      'code', p.payload ->> 'code',
      'name', p.payload ->> 'name',
      'siteId', p.site_id,
      'siteName', coalesce(s.name, ''),
      'planterId', p.planteur_id,
      'planterCode', pl.code,
      'planterName', nullif(trim(coalesce(pl.nom, '') || ' ' || coalesce(pl.prenoms, '')), ''),
      'kind', case
        when l.geom is null then 'illisible'
        when extensions.geometrytype(l.geom) in ('POLYGON', 'MULTIPOLYGON') then 'contour'
        else 'point'
      end,
      'valid', coalesce(l.is_valid, false),
      'measuredHa', l.area_ha_server,
      'capturedAt', l.created_at,
      'geometry', case when p_outlines and l.geom is not null then extensions.st_asgeojson(l.geom, 6)::jsonb end
    ) order by p.payload ->> 'code', p.id)
    from latest l
    join public.parcelles p on p.id = l.parcelle_id and p.cooperative_id = v_coop and p.status = 'active'
    left join public.sites s on s.id = p.site_id and s.cooperative_id = v_coop
    left join public.planteurs pl on pl.id = p.planteur_id and pl.cooperative_id = v_coop
    where p_site is null or p.site_id = p_site
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.web_parcel_map(text, boolean) from public, anon;
grant execute on function public.web_parcel_map(text, boolean) to authenticated;
