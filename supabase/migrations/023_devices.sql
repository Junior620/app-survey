-- 023 — Devices: the phones on which the app is installed and used.
--
-- LOCAL ONLY until the user says yes: never apply to the production project without that.
--
-- The server knew the accounts, not the phones. From this migration, the app reports its
-- installation (a random id kept on the phone), the phone model, the Android and app versions,
-- the entries still waiting to be sent and the time of its last sync, through device_report().
-- Only phones running an app version that calls device_report() appear; a phone where the app
-- is installed but never opened while online stays unknown to the server.
--
--   * devices: one row per installation, in the cooperative of the account signed in on it;
--     no client reads or writes the table directly (RLS on, no policy);
--   * device_report(): called by the phone, for its own installation and its own account only;
--   * web_devices(), web_device_forget(): reserved to an ADMIN of the cooperative (021).
-- No personal data beyond what the admin already sees: account name, phone brand and model.
-- Re-runnable: only create or replace.

-- 1. Table ---------------------------------------------------------------------------------------

create table if not exists public.devices (
  installation_id text primary key,
  cooperative_id text not null,
  account_id uuid references auth.users (id) on delete set null,
  platform text,
  os_version text,
  brand text,
  model text,
  app_version text,
  build_number text,
  pending_count integer not null default 0,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  last_sync_at timestamptz,
  constraint devices_installation_id_format check (installation_id ~ '^[A-Za-z0-9-]{8,64}$')
);

create index if not exists idx_devices_cooperative on public.devices (cooperative_id, last_seen_at desc);

alter table public.devices enable row level security;
revoke all on public.devices from anon, authenticated;

-- 2. Report from the phone -----------------------------------------------------------------------

-- p_synced: true right after a successful sync (manual button or the administrator's auto sync);
-- false for a plain « online » report. Text fields are trimmed and cut to 80 characters.
-- An installation already known in another cooperative is never taken over.
create or replace function public.device_report(p_installation_id text, p_info jsonb, p_synced boolean)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_coop text := public.my_cooperative_id();
  v_info jsonb := coalesce(p_info, '{}'::jsonb);
begin
  if v_uid is null then
    raise exception 'device_report: not signed in' using errcode = '42501';
  end if;
  -- An account not yet attached to a cooperative has nothing to report into.
  if v_coop is null then
    return;
  end if;
  if p_installation_id is null or p_installation_id !~ '^[A-Za-z0-9-]{8,64}$' then
    raise exception 'device_report: invalid installation id' using errcode = '22023';
  end if;

  insert into public.devices as d (
    installation_id, cooperative_id, account_id, platform, os_version, brand, model,
    app_version, build_number, pending_count, last_seen_at, last_sync_at
  )
  values (
    p_installation_id, v_coop, v_uid,
    left(nullif(trim(v_info->>'platform'), ''), 80),
    left(nullif(trim(v_info->>'osVersion'), ''), 80),
    left(nullif(trim(v_info->>'brand'), ''), 80),
    left(nullif(trim(v_info->>'model'), ''), 80),
    left(nullif(trim(v_info->>'appVersion'), ''), 80),
    left(nullif(trim(v_info->>'buildNumber'), ''), 80),
    greatest(0, least(coalesce((v_info->>'pendingCount')::integer, 0), 1000000)),
    now(),
    case when coalesce(p_synced, false) then now() end
  )
  on conflict (installation_id) do update set
    account_id = excluded.account_id,
    platform = coalesce(excluded.platform, d.platform),
    os_version = coalesce(excluded.os_version, d.os_version),
    brand = coalesce(excluded.brand, d.brand),
    model = coalesce(excluded.model, d.model),
    app_version = coalesce(excluded.app_version, d.app_version),
    build_number = coalesce(excluded.build_number, d.build_number),
    pending_count = excluded.pending_count,
    last_seen_at = now(),
    last_sync_at = coalesce(excluded.last_sync_at, d.last_sync_at)
  where d.cooperative_id = excluded.cooperative_id;
end;
$$;

revoke all on function public.device_report(text, jsonb, boolean) from public, anon;
grant execute on function public.device_report(text, jsonb, boolean) to authenticated;

-- 3. Portal (administrator) ----------------------------------------------------------------------

alter table public.web_access_log drop constraint if exists web_access_log_action_check;
alter table public.web_access_log add constraint web_access_log_action_check check (action in (
  'response_detail', 'export', 'targets_set',
  'user_saved', 'campaign_created', 'campaign_closed',
  'site_saved', 'site_archived', 'sector_saved', 'sector_archived', 'site_coop_saved', 'site_coop_archived',
  'mapping_settings_saved', 'formation_created', 'formation_cancelled',
  'device_forgotten'
))
  not valid;

-- The phones of the cooperative, most recently seen first, with the account signed in on each
-- and the sites of that account.
create or replace function public.web_devices()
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
      'installationId', d.installation_id,
      'accountId', d.account_id,
      'fullName', case when p.id is null then null else coalesce(nullif(trim(p.full_name), ''), p.email, 'Utilisateur') end,
      'role', p.role,
      'siteNames', coalesce((
        select jsonb_agg(s.name order by s.name)
        from public.profile_sites ps
        join public.sites s on s.id = ps.site_id
        where ps.profile_id = d.account_id
      ), '[]'::jsonb),
      'platform', d.platform,
      'osVersion', d.os_version,
      'brand', d.brand,
      'model', d.model,
      'appVersion', d.app_version,
      'buildNumber', d.build_number,
      'pendingCount', d.pending_count,
      'firstSeenAt', d.first_seen_at,
      'lastSeenAt', d.last_seen_at,
      'lastSyncAt', d.last_sync_at
    ) order by d.last_seen_at desc)
    from public.devices d
    left join public.profiles p on p.id = d.account_id
    where d.cooperative_id = v_coop
  ), '[]'::jsonb);
end;
$$;

-- Take a phone off the list (lost, replaced). If the app is still used on it, it comes back
-- at its next report.
create or replace function public.web_device_forget(p_installation_id text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_coop text := public.web_require_admin();
begin
  delete from public.devices where installation_id = p_installation_id and cooperative_id = v_coop;
  if not found then
    raise exception 'web_invalid: Appareil introuvable.' using errcode = '22023';
  end if;
  perform public.web_admin_log('device_forgotten', p_installation_id, '{}'::jsonb);
end;
$$;

revoke all on function public.web_devices() from public, anon;
revoke all on function public.web_device_forget(text) from public, anon;
grant execute on function public.web_devices() to authenticated;
grant execute on function public.web_device_forget(text) to authenticated;
