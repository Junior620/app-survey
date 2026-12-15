-- Field agents and site managers now READ every site of their cooperative, but still WRITE only
-- on the sites the administrator assigned to them (profile_sites).
-- Before: the select policies used public.can_see_site(), so an agent saw only its own sites.
-- After: select = same cooperative; insert / update policies are unchanged and keep
-- public.can_see_site(), so a row of another site cannot be created or changed by the agent.
-- The app shows the other sites as « Consultation seule ».

do $$
declare
  t text;
begin
  foreach t in array array[
    'sites',
    'secteurs',
    'planteurs',
    'parcelles',
    'formations',
    'missions',
    'survey_responses_remote',
    'questionnaire_assignments_remote',
    'survey_consents_remote',
    'geometry_versions_remote',
    'map_features',
    'site_cooperatives'
  ]
  loop
    if to_regclass('public.' || t) is null then
      continue;
    end if;
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format(
      'create policy %I on public.%I for select
         using (cooperative_id = public.my_cooperative_id())',
      t || '_select', t);
  end loop;
end;
$$;

drop policy if exists "attachments_meta_select" on public.attachments_meta;
create policy "attachments_meta_select" on public.attachments_meta for select
  using (cooperative_id = public.my_cooperative_id());
