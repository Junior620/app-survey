-- Field mapping, like GPS Waypoints: points of interest and tracks (house, plantation entrance,
-- store, water point, path...) shared with the agents of the site, and the cooperative's mapping
-- settings (accuracy levels, automatic points, overlap tolerance), set by the admin.

-- 1. Points of interest and tracks
create table if not exists public.map_features (
  id text primary key,
  account_id uuid not null references auth.users (id) on delete cascade,
  cooperative_id text not null,
  site_id text,
  planteur_id text,
  parcelle_id text,
  feature_type text not null,
  label text not null default '',
  -- GeoJSON geometry (Point or LineString, WGS84)
  geojson jsonb not null,
  accuracy_m double precision,
  altitude_m double precision,
  captured_at timestamptz,
  status text not null default 'active',
  payload jsonb not null default '{}'::jsonb,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint map_features_status check (status in ('active', 'archived')),
  constraint map_features_geojson check (geojson ->> 'type' in ('Point', 'LineString'))
);

create index if not exists idx_map_features_coop_cursor on public.map_features (cooperative_id, updated_at, id);
create index if not exists idx_map_features_site on public.map_features (cooperative_id, site_id);

alter table public.map_features enable row level security;

drop trigger if exists guard_mirror_write on public.map_features;
create trigger guard_mirror_write before insert or update on public.map_features
  for each row execute function public.guard_mirror_write();

drop policy if exists "map_features_select" on public.map_features;
create policy "map_features_select" on public.map_features for select
  using (cooperative_id = public.my_cooperative_id() and public.can_see_site(site_id));

drop policy if exists "map_features_insert" on public.map_features;
create policy "map_features_insert" on public.map_features for insert
  with check (
    cooperative_id = public.my_cooperative_id()
    and account_id = auth.uid()
    and public.my_role() <> 'AUDITEUR'
    and public.can_see_site(site_id)
  );

drop policy if exists "map_features_update" on public.map_features;
create policy "map_features_update" on public.map_features for update
  using (
    cooperative_id = public.my_cooperative_id()
    and public.my_role() <> 'AUDITEUR'
    and public.can_see_site(site_id)
  )
  with check (cooperative_id = public.my_cooperative_id());

-- 2. Mapping settings: one row per cooperative (id = cooperative id), written by the admin.
create table if not exists public.mapping_settings (
  id text primary key,
  account_id uuid not null references auth.users (id) on delete cascade,
  cooperative_id text not null,
  payload jsonb not null default '{}'::jsonb,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint mapping_settings_one_per_coop check (id = cooperative_id)
);

create index if not exists idx_mapping_settings_coop_cursor on public.mapping_settings (cooperative_id, updated_at, id);

alter table public.mapping_settings enable row level security;

drop trigger if exists guard_mirror_write on public.mapping_settings;
create trigger guard_mirror_write before insert or update on public.mapping_settings
  for each row execute function public.guard_mirror_write();

drop policy if exists "mapping_settings_select" on public.mapping_settings;
create policy "mapping_settings_select" on public.mapping_settings for select
  using (cooperative_id = public.my_cooperative_id());

drop policy if exists "mapping_settings_insert" on public.mapping_settings;
create policy "mapping_settings_insert" on public.mapping_settings for insert
  with check (
    cooperative_id = public.my_cooperative_id()
    and account_id = auth.uid()
    and public.is_admin()
  );

drop policy if exists "mapping_settings_update" on public.mapping_settings;
create policy "mapping_settings_update" on public.mapping_settings for update
  using (cooperative_id = public.my_cooperative_id() and public.is_admin())
  with check (cooperative_id = public.my_cooperative_id());
