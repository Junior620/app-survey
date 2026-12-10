-- Activity log: one line per operation an agent made in the app (create / update of a
-- planter, plot, survey, consent…), with the date and time on the phone when it was made.
-- The phone writes the line when it syncs the operation. Only the administrator of the
-- cooperative can read the log; nobody can change or delete a line.

create table if not exists public.activity_log (
  id text primary key,                       -- the phone's outbox row id (one line per operation)
  cooperative_id text not null default 'scpb-default',
  account_id uuid not null references auth.users (id) on delete cascade,
  agent_name text not null default '',
  entity_type text not null,
  entity_id text not null,
  operation text not null,
  summary text not null default '',           -- e.g. the planter's name
  occurred_at timestamptz not null,           -- phone time of the operation (works offline)
  received_at timestamptz not null default now()
);

create index if not exists idx_activity_log_coop_time
  on public.activity_log (cooperative_id, occurred_at desc);
create index if not exists idx_activity_log_account
  on public.activity_log (account_id, occurred_at desc);

alter table public.activity_log enable row level security;

drop policy if exists "activity_log_insert_own" on public.activity_log;
create policy "activity_log_insert_own"
  on public.activity_log for insert
  to authenticated
  with check (
    account_id = auth.uid()
    and cooperative_id = public.my_cooperative_id()
  );

drop policy if exists "activity_log_admin_read" on public.activity_log;
create policy "activity_log_admin_read"
  on public.activity_log for select
  to authenticated
  using (
    public.my_role() = 'ADMIN'
    and cooperative_id = public.my_cooperative_id()
  );

-- No update or delete policy: lines cannot be changed once written.
revoke update, delete on public.activity_log from authenticated, anon;
