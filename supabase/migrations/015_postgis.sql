-- Server-side geography checks with PostGIS: every geometry version and point of interest gets
-- a real geometry column (filled by trigger from the GeoJSON the phones push), the plot area is
-- recomputed on the ellipsoid, and an RPC reports invalid shapes, overlaps between plots and
-- gaps with the declared area. Read by the admin screen "Contrôles géographiques".

create extension if not exists postgis with schema extensions;

-- 1. GeoJSON geometry -> PostGIS (null when unreadable instead of failing the phone's push).
create or replace function public.geojson_geometry(g jsonb)
returns extensions.geometry
language plpgsql
immutable
set search_path = public, extensions
as $$
begin
  if g is null or jsonb_typeof(g) <> 'object' or g ->> 'type' is null then
    return null;
  end if;
  return extensions.st_setsrid(extensions.st_geomfromgeojson(g::text), 4326);
exception when others then
  return null;
end;
$$;

-- 2. Geometry versions: geometry, validity and server area.
alter table public.geometry_versions_remote add column if not exists geom extensions.geometry(Geometry, 4326);
alter table public.geometry_versions_remote add column if not exists is_valid boolean;
alter table public.geometry_versions_remote add column if not exists area_ha_server numeric;

create or replace function public.set_geometry_version_geom()
returns trigger
language plpgsql
set search_path = public, extensions
as $$
begin
  new.geom := public.geojson_geometry(new.payload -> 'geojson' -> 'geometry');
  if new.geom is null then
    new.is_valid := null;
    new.area_ha_server := null;
  else
    new.is_valid := extensions.st_isvalid(new.geom);
    new.area_ha_server := case
      when extensions.geometrytype(new.geom) in ('POLYGON', 'MULTIPOLYGON')
        then round((extensions.st_area(new.geom::extensions.geography) / 10000)::numeric, 4)
      else null
    end;
  end if;
  return new;
end;
$$;

drop trigger if exists set_geometry_version_geom on public.geometry_versions_remote;
create trigger set_geometry_version_geom before insert or update of payload on public.geometry_versions_remote
  for each row execute function public.set_geometry_version_geom();

create index if not exists idx_geometry_remote_geom on public.geometry_versions_remote using gist (geom);

-- 3. Points of interest: geometry only.
alter table public.map_features add column if not exists geom extensions.geometry(Geometry, 4326);

create or replace function public.set_map_feature_geom()
returns trigger
language plpgsql
set search_path = public, extensions
as $$
begin
  new.geom := public.geojson_geometry(new.geojson);
  return new;
end;
$$;

drop trigger if exists set_map_feature_geom on public.map_features;
create trigger set_map_feature_geom before insert or update of geojson on public.map_features
  for each row execute function public.set_map_feature_geom();

create index if not exists idx_map_features_geom on public.map_features using gist (geom);

-- 4. Backfill existing rows without touching updated_at (phones would pull everything again).
alter table public.geometry_versions_remote disable trigger guard_mirror_write;
alter table public.geometry_versions_remote disable trigger guard_mapping_validation;
update public.geometry_versions_remote set payload = payload;
alter table public.geometry_versions_remote enable trigger guard_mapping_validation;
alter table public.geometry_versions_remote enable trigger guard_mirror_write;

alter table public.map_features disable trigger guard_mirror_write;
update public.map_features set geojson = geojson;
alter table public.map_features enable trigger guard_mirror_write;

-- 5. Quality report for the cooperative (admin, or site manager on his sites).
create or replace function public.mapping_quality_report()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  coop text := public.my_cooperative_id();
  gap_pct numeric;
  overlap_tol numeric;
  result jsonb;
begin
  if coop is null or coalesce(public.my_role(), '') not in ('ADMIN', 'RESPONSABLE_SITE') then
    raise exception 'mapping_report_forbidden' using errcode = '42501';
  end if;

  select
    coalesce((payload ->> 'areaGapPct')::numeric, 30),
    coalesce((payload ->> 'overlapTolerancePct')::numeric, 2)
  into gap_pct, overlap_tol
  from public.mapping_settings
  where id = coop;
  gap_pct := coalesce(gap_pct, 30);
  overlap_tol := coalesce(overlap_tol, 2);

  with latest as (
    select distinct on (g.parcelle_id)
      g.id, g.parcelle_id, g.site_id, g.geom, g.is_valid, g.area_ha_server,
      g.payload ->> 'mode' as mode, g.created_at
    from public.geometry_versions_remote g
    where g.cooperative_id = coop
      and g.status = 'active'
      and g.parcelle_id is not null
      and public.can_see_site(g.site_id)
    order by g.parcelle_id, g.created_at desc
  ),
  plots as (
    select l.*, p.payload ->> 'code' as code, p.payload ->> 'name' as name,
      nullif(p.payload ->> 'superficieDeclareeHa', '')::numeric as declared_ha
    from latest l
    join public.parcelles p on p.id = l.parcelle_id and p.cooperative_id = coop and p.status = 'active'
  ),
  polygons as (
    select * from plots
    where geom is not null and is_valid and extensions.geometrytype(geom) in ('POLYGON', 'MULTIPOLYGON')
  ),
  plot_overlaps as (
    select a.parcelle_id as a_id, a.code as a_code, b.parcelle_id as b_id, b.code as b_code,
      round((extensions.st_area(extensions.st_intersection(a.geom, b.geom)::extensions.geography) / 10000)::numeric, 4) as overlap_ha,
      least(a.area_ha_server, b.area_ha_server) as smaller_ha
    from polygons a
    join polygons b on a.parcelle_id < b.parcelle_id and extensions.st_intersects(a.geom, b.geom)
  )
  select jsonb_build_object(
    'generated_at', now(),
    'plots_mapped', (select count(*) from plots),
    'polygons', (select count(*) from polygons),
    'invalid', coalesce((
      select jsonb_agg(jsonb_build_object('parcelle_id', parcelle_id, 'code', code, 'name', name,
        'reason', case when geom is null then 'unreadable' else extensions.st_isvalidreason(geom) end))
      from plots where geom is null or not is_valid), '[]'::jsonb),
    'overlaps', coalesce((
      select jsonb_agg(jsonb_build_object('a_id', a_id, 'a_code', a_code, 'b_id', b_id, 'b_code', b_code,
        'overlap_ha', overlap_ha,
        'overlap_pct', case when smaller_ha > 0 then round(overlap_ha / smaller_ha * 100, 1) else null end)
        order by overlap_ha desc)
      from plot_overlaps
      where overlap_ha > 0
        and (smaller_ha is null or smaller_ha = 0 or overlap_ha / smaller_ha * 100 >= overlap_tol)), '[]'::jsonb),
    'area_gaps', coalesce((
      select jsonb_agg(jsonb_build_object('parcelle_id', parcelle_id, 'code', code, 'name', name,
        'declared_ha', declared_ha, 'measured_ha', area_ha_server,
        'gap_pct', round((area_ha_server - declared_ha) / declared_ha * 100, 1))
        order by abs(area_ha_server - declared_ha) / declared_ha desc)
      from polygons
      where declared_ha > 0 and abs(area_ha_server - declared_ha) / declared_ha * 100 > gap_pct), '[]'::jsonb),
    'area_gap_pct', gap_pct
  ) into result;

  return result;
end;
$$;

revoke all on function public.mapping_quality_report() from public;
revoke all on function public.mapping_quality_report() from anon;
grant execute on function public.mapping_quality_report() to authenticated;
