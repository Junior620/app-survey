-- LOCAL TEST STUB ONLY. The bare supabase/postgres image has no storage schema (the storage
-- service creates it). Migrations 006/008/009 touch storage.buckets and storage.objects, so a
-- minimal copy is created here. Never run this file against a real project.
create schema if not exists storage;

create table if not exists storage.buckets (
  id text primary key,
  name text not null,
  public boolean default false,
  file_size_limit bigint,
  allowed_mime_types text[]
);

create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text,
  owner uuid,
  created_at timestamptz default now()
);
alter table storage.objects enable row level security;

create or replace function storage.foldername(name text)
returns text[]
language sql
immutable
as $$
  select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1];
$$;

grant usage on schema storage to authenticated, anon;

-- On Supabase the postgres role may manage these objects (migrations create policies on them).
grant usage, create on schema storage to postgres;
alter table storage.buckets owner to postgres;
alter table storage.objects owner to postgres;
alter function storage.foldername(text) owner to postgres;
