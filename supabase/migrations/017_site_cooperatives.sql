-- Cooperatives inside a site (e.g. the cooperatives of the Nkongsamba site).
-- The administrator adds them; agents see the cooperatives of the sites they are
-- assigned to, and each planter belongs to one of them (planteurs.payload.siteCooperativeId).
-- Not to be confused with cooperative_id, the organisation that owns all the data.

create table if not exists public.site_cooperatives (
  id text primary key,
  account_id uuid not null references auth.users (id) on delete cascade,
  cooperative_id text not null,
  site_id text not null,
  code text not null default '',
  name text not null,
  status text not null default 'active',
  payload jsonb not null default '{}'::jsonb,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint site_cooperatives_status check (status in ('active', 'archived'))
);

create index if not exists idx_site_cooperatives_coop_cursor
  on public.site_cooperatives (cooperative_id, updated_at, id);
create index if not exists idx_site_cooperatives_site
  on public.site_cooperatives (cooperative_id, site_id);

alter table public.site_cooperatives enable row level security;

drop trigger if exists guard_mirror_write on public.site_cooperatives;
create trigger guard_mirror_write before insert or update on public.site_cooperatives
  for each row execute function public.guard_mirror_write();

-- Agents read the cooperatives of their sites; admin and cooperative-wide roles read all.
drop policy if exists "site_cooperatives_select" on public.site_cooperatives;
create policy "site_cooperatives_select" on public.site_cooperatives for select
  using (cooperative_id = public.my_cooperative_id() and public.can_see_site(site_id));

-- Only the administrator adds, renames or archives a cooperative.
drop policy if exists "site_cooperatives_insert" on public.site_cooperatives;
create policy "site_cooperatives_insert" on public.site_cooperatives for insert
  with check (
    cooperative_id = public.my_cooperative_id()
    and account_id = auth.uid()
    and public.is_admin()
  );

drop policy if exists "site_cooperatives_update" on public.site_cooperatives;
create policy "site_cooperatives_update" on public.site_cooperatives for update
  using (cooperative_id = public.my_cooperative_id() and public.is_admin())
  with check (cooperative_id = public.my_cooperative_id() and public.is_admin());
