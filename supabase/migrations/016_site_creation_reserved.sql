-- Only the administrator and the site manager create sites.
-- Until now any role except AUDITEUR could insert a site, and the assign_site_creator
-- trigger (migration 011) then gave the new site to its creator: a field agent could
-- open a site of their own and work outside the sites chosen by the administrator.
-- Field agents now work only on the sites assigned to them in profile_sites.
-- Matches the app permissions: 'site.write' belongs to ADMIN and RESPONSABLE_SITE only.

drop policy if exists "sites_insert" on public.sites;
create policy "sites_insert" on public.sites for insert
  with check (
    cooperative_id = public.my_cooperative_id()
    and account_id = auth.uid()
    and coalesce(public.my_role(), '') in ('ADMIN', 'RESPONSABLE_SITE')
  );
