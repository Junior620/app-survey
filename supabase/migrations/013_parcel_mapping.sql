-- Parcel mapping: GPS point / walked contour versions shared with the agents of the site,
-- and validation reserved to RESPONSABLE_SITE / ADMIN.

-- 1. Geometry versions carry the site of their plot (filled on push), so migration 011's
--    site sharing covers them.
alter table public.geometry_versions_remote add column if not exists site_id text;

update public.geometry_versions_remote g
set site_id = p.site_id
from public.parcelles p
where p.id = g.parcelle_id and g.site_id is null;

create index if not exists idx_geometry_remote_parcelle
  on public.geometry_versions_remote (cooperative_id, parcelle_id);

drop policy if exists "geometry_versions_remote_select" on public.geometry_versions_remote;
create policy "geometry_versions_remote_select" on public.geometry_versions_remote for select
  using (cooperative_id = public.my_cooperative_id() and public.can_see_site(site_id));

drop policy if exists "geometry_versions_remote_insert" on public.geometry_versions_remote;
create policy "geometry_versions_remote_insert" on public.geometry_versions_remote for insert
  with check (
    cooperative_id = public.my_cooperative_id()
    and account_id = auth.uid()
    and public.my_role() <> 'AUDITEUR'
    and public.can_see_site(site_id)
  );

drop policy if exists "geometry_versions_remote_update" on public.geometry_versions_remote;
create policy "geometry_versions_remote_update" on public.geometry_versions_remote for update
  using (
    cooperative_id = public.my_cooperative_id()
    and public.my_role() <> 'AUDITEUR'
    and public.can_see_site(site_id)
  )
  with check (cooperative_id = public.my_cooperative_id());

-- 2. Only a site manager or an admin can mark a plot or a geometry as validated.
--    A validated plot stays validated until a new capture replaces its geometry: an edit
--    made on a phone that has not pulled the validation yet must not undo it.
create or replace function public.guard_mapping_validation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  key text := case when tg_table_name = 'parcelles' then 'mappingStatus' else 'reviewStatus' end;
  new_status text := new.payload ->> key;
  old_status text;
begin
  if tg_op = 'UPDATE' then
    old_status := old.payload ->> key;
  end if;

  if new_status = 'validated'
     and old_status is distinct from 'validated'
     and coalesce(public.my_role(), '') not in ('RESPONSABLE_SITE', 'ADMIN') then
    raise exception 'mapping_validation_forbidden: role % cannot validate', public.my_role()
      using errcode = '42501';
  end if;

  if tg_table_name = 'parcelles'
     and tg_op = 'UPDATE'
     and old_status = 'validated'
     and new_status is distinct from 'validated'
     and (new.payload ->> 'geometryVersionId') is not distinct from (old.payload ->> 'geometryVersionId') then
    new.payload := jsonb_set(new.payload, '{mappingStatus}', to_jsonb('validated'::text));
  end if;

  return new;
end;
$$;

drop trigger if exists guard_mapping_validation on public.parcelles;
create trigger guard_mapping_validation before insert or update on public.parcelles
  for each row execute function public.guard_mapping_validation();

drop trigger if exists guard_mapping_validation on public.geometry_versions_remote;
create trigger guard_mapping_validation before insert or update on public.geometry_versions_remote
  for each row execute function public.guard_mapping_validation();
