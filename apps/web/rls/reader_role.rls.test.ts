/**
 * Role UTILISATEUR (« Utilisateur », migration 031): sees the planters, the plots, the surveys, the
 * child-protection files and the accounts, and changes nothing, neither through the portal functions
 * nor straight from the tables. LOCAL test database, FICTIONAL data.
 *   npm run test:rls
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { asOwner, asUser, prepareDatabase, type AsUser } from './db';
import { PROFILES } from '../src/demo/fixtures';

const id = (email: string) => PROFILES.find((p) => p.email === email)!.id;
const ADMIN = id('admin@demo.test');
const DURA = id('durabilite@demo.test');
const AGENT_N = id('agent.nord@demo.test');
const AUDITOR = id('auditeur@demo.test');
const READER = '00000000-0000-4000-8000-0000000000c1';
const CASE = '00000000-0000-4000-8000-0000000000d1';
const RESTRICTED = '00000000-0000-4000-8000-0000000000d2';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const one = async (q: AsUser, sql: string): Promise<Json> => (await q<{ v: Json }>(`select ${sql} as v`))[0].v;

const removeCases = () =>
  asOwner(`do $$ begin
    if to_regclass('public.protection_case_events') is not null then
      delete from public.protection_case_events where case_id in ('${CASE}', '${RESTRICTED}');
      delete from public.protection_cases where id in ('${CASE}', '${RESTRICTED}');
      delete from public.web_access_log where account_id = '${READER}';
    end if;
  end $$;`);

/** Before 024 runs again: its role check does not know UTILISATEUR. */
const removeReader = () =>
  asOwner(
    `do $$ begin
       if to_regclass('public.profiles') is not null then
         alter table public.profiles disable trigger guard_profile_update;
         delete from public.profiles where id = '${READER}';
         alter table public.profiles enable trigger guard_profile_update;
         delete from auth.users where id = '${READER}';
       end if;
     end $$;`
  );

before(async () => {
  await removeCases();
  await removeReader();
  await prepareDatabase();
  await asOwner(
    `insert into auth.users (id, email, aud, role) values ('${READER}', 'utilisateur@demo.test', 'authenticated', 'authenticated');
     alter table public.profiles disable trigger guard_profile_update;
     insert into public.profiles (id, email, full_name, role, cooperative_id) values ('${READER}', 'utilisateur@demo.test', 'Utilisateur Démo', 'UTILISATEUR', 'coop-demo')
       on conflict (id) do update set role = excluded.role, cooperative_id = excluded.cooperative_id, full_name = excluded.full_name;
     alter table public.profiles enable trigger guard_profile_update;
     insert into public.protection_cases (id, cooperative_id, site_id, household_response_id, member_row_id, status, priority, restricted) values
       ('${CASE}', 'coop-demo', 'site-nord', 'lecteur-menage', 'm-1', 'CONFIRME', 'ELEVEE', false),
       ('${RESTRICTED}', 'coop-demo', 'site-nord', 'lecteur-menage', 'm-2', 'CONFIRME', 'ELEVEE', true);`
  );
});
after(async () => {
  await removeCases();
  await removeReader();
});

/** Every table a signed-in user has some right on. */
const reachable = () =>
  asOwner<{ t: string; policy: boolean }>(
    `select c.oid::regclass::text as t,
            exists (select 1 from pg_policy p where p.polrelid = c.oid and p.polname = 'portal_reader_closed' and not p.polpermissive and p.polcmd = '*') as policy
       from pg_class c
      where c.relnamespace in ('public'::regnamespace, 'storage'::regnamespace) and c.relkind in ('r', 'p', 'v', 'm')
        and (has_table_privilege('authenticated', c.oid, 'select, insert, update, delete')) and c.relname not in ('buckets')
      order by 1`
  );

describe('Utilisateur (031)', () => {
  it('se connecte au portail ; personne d’autre ne passe par cette porte', async () => {
    assert.deepEqual(await asUser(READER, (q) => one(q, 'public.web_reader_me()')), { role: 'UTILISATEUR', cooperativeId: 'coop-demo', fullName: 'Utilisateur Démo' });
    for (const u of [ADMIN, DURA, AGENT_N, AUDITOR]) assert.equal(await asUser(u, (q) => one(q, 'public.web_reader_me()')), null);
  });

  it('lit les mêmes sites, planteurs et parcelles que Durabilité et traçabilité, sans téléphone ni CNI', async () => {
    for (const sql of ['public.web_field_scope()', `public.web_planters(null, 'camp-2026')`, `public.web_planters('site-nord', null)`, 'public.web_parcel_map(null, true)']) {
      const mine = await asUser(READER, (q) => one(q, sql));
      assert.deepEqual(mine, await asUser(DURA, (q) => one(q, sql)), sql);
      assert.ok(!/\+237|CNI-TEST/i.test(JSON.stringify(mine)), sql);
    }
    await assert.rejects(() => asUser(READER, (q) => q(`select public.web_planters('site-autre', null)`)), /web_forbidden/);
  });

  it('aucune table ne lui est ouverte, même en direct, et aucune n’a été oubliée', async () => {
    const tables = await reachable();
    assert.ok(tables.length > 20);
    assert.deepEqual(tables.filter((t) => !t.policy).map((t) => t.t), [], 'close_to_portal_reader() manque sur ces tables');
    let filled = 0;
    for (const { t } of tables) {
      const [{ n }] = await asOwner<{ n: number }>(`select count(*)::int as n from ${t}`);
      if (n > 0) filled++;
      await asUser(READER, async (q) => {
        // No right to read at all is as good as zero rows.
        const rows = await q<{ n: number }>(`select count(*)::int as n from ${t}`).catch((e: Error) => (/permission denied/.test(e.message) ? [{ n: 0 }] : Promise.reject(e)));
        assert.equal(rows[0]!.n, 0, t);
        const gone = await q(`delete from ${t} returning 1`).catch((e: Error) => (/permission denied/.test(e.message) ? [] : Promise.reject(e)));
        assert.equal(gone.length, 0, t);
      });
    }
    assert.ok(filled >= 8, `le jeu de test remplit assez de tables (${filled})`);
  });

  it('ne modifie ni n’ajoute rien, pas même son profil', async () => {
    await asUser(READER, async (q) => {
      assert.equal((await q(`update public.planteurs set updated_at = now() returning 1`)).length, 0);
      assert.equal((await q(`update public.profiles set full_name = 'X' where id = '${READER}' returning 1`)).length, 0);
      assert.equal((await q(`update public.profiles set role = 'ADMIN' where id = '${READER}' returning 1`)).length, 0);
      // The same row an administrator could copy: refused by the policy, not by a missing column.
      for (const t of ['planteurs', 'sites', 'survey_responses_remote', 'activity_log']) {
        const [row] = await asOwner<{ r: Json }>(`select to_jsonb(x) as r from public.${t} x limit 1`);
        const values = row ? JSON.stringify({ ...row.r, id: '00000000-0000-4000-8000-0000000000ff' }).replace(/'/g, "''") : '{}';
        await assert.rejects(() => q(`insert into public.${t} select * from jsonb_populate_record(null::public.${t}, '${values}'::jsonb)`), /row-level security/, t);
      }
      await assert.rejects(() => q(`select public.device_report('abcdefgh-1234', '{}'::jsonb, true)`), /web_forbidden/);
    });
  });

  it('voit les enquêtes et leur détail comme l’administrateur ; chaque ouverture est notée', async () => {
    const list = `public.web_responses(null, 'camp-2026', 'toutes', null, null, 500, 0)`;
    const mine = await asUser(READER, (q) => one(q, list));
    assert.ok(mine.total > 0);
    assert.deepEqual(mine, await asUser(ADMIN, (q) => one(q, list)));
    for (const row of mine.rows as Json[]) {
      const sql = `public.web_response_detail('${row.id}')`;
      assert.deepEqual(await asUser(READER, (q) => one(q, sql)), await asUser(ADMIN, (q) => one(q, sql)));
    }
    const other = await asOwner<{ id: string }>(`select id from public.survey_responses_remote where cooperative_id = 'coop-autre' limit 1`);
    assert.ok(other[0]);
    await assert.rejects(() => asUser(READER, (q) => q(`select public.web_response_detail('${other[0]!.id}')`)), /web_forbidden/);
  });

  it('voit les comptes de sa coopérative comme l’administrateur', async () => {
    const mine = (await asUser(READER, (q) => one(q, 'public.web_users()'))) as unknown as Json[];
    assert.ok(mine.length >= 5);
    assert.deepEqual(mine, await asUser(ADMIN, (q) => one(q, 'public.web_users()')));
    assert.ok(!mine.some((u) => u.email === 'admin@autre.test'));
  });

  it('voit la protection de l’enfant sans aucun droit d’action ; un dossier restreint reste fermé', async () => {
    await asUser(READER, async (q) => {
      const board = await one(q, `public.web_protection_board(null, null, null, '{}'::jsonb, 'TOUS', 1)`);
      const items = board.items as Json[];
      assert.equal(items.find((i) => i.id === CASE)?.canOpen, true);
      assert.equal(items.find((i) => i.id === RESTRICTED)?.canOpen, false);
      const c = await one(q, `public.web_protection_case('${CASE}')`);
      assert.deepEqual(c.may, { qualify: false, support: false, close: false });
      await one(q, 'public.web_protection_identities()');
      await one(q, 'public.web_protection_share(null)');
      for (const f of ['services', 'staff', 'zone_options']) assert.ok(Array.isArray(await one(q, `public.web_protection_${f}()`)), f);
    });
    await assert.rejects(() => asUser(READER, (q) => q(`select public.web_protection_case('${RESTRICTED}')`)), /restricted case/);
  });

  it('ouvrir une enquête ou un dossier laisse une trace avec son rôle', async () => {
    await asOwner(
      `begin;
       select set_config('request.jwt.claim.sub', '${READER}', true), set_config('request.jwt.claims', '{"sub":"${READER}","role":"authenticated"}', true);
       set local role authenticated;
       select public.web_protection_case('${CASE}');
       select public.web_response_detail((public.web_responses(null, null, 'toutes', null, null, 1, 0) -> 'rows' -> 0 ->> 'id'));
       commit;`
    );
    const log = await asOwner<{ action: string; role: string }>(`select action, role from public.web_access_log where account_id = '${READER}' order by action`);
    assert.deepEqual(log, [{ action: 'protection_case_viewed', role: 'UTILISATEUR' }, { action: 'response_detail', role: 'UTILISATEUR' }]);
  });

  it('toute autre fonction refuse, ou ne rend rien', async () => {
    const open = new Set([
      'web_reader_me', 'web_field_scope', 'web_planters', 'web_parcel_map', 'web_responses', 'web_response_detail', 'web_users', 'agent_assignment_json',
      'web_protection_board', 'web_protection_case', 'web_protection_identities', 'web_protection_share', 'web_protection_services', 'web_protection_staff', 'web_protection_zone_options',
    ]);
    // Who am I, and small checks that return no data of the cooperative.
    const harmless = new Set(['my_role', 'my_cooperative_id', 'is_admin', 'is_portal_reader', 'is_site_scoped', 'can_see_site', 'can_act_on_cooperative', 'can_act_on_planteur', 'can_act_on_parcelle', 'can_act_on_formation', 'can_act_on_seance']);
    const all = await asOwner<{ name: string; args: string }>(
      `select p.proname as name, coalesce((select string_agg('null::' || format_type(t, null), ', ' order by o) from unnest(p.proargtypes) with ordinality as a(t, o)), '') as args
         from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.prorettype <> 'trigger'::regtype
          and has_function_privilege('authenticated', p.oid, 'execute')`
    );
    assert.ok(all.length > 60);
    await asUser(READER, async (q) => {
      for (const f of all.filter((x) => !open.has(x.name) && !harmless.has(x.name))) {
        const got = await q<{ v: unknown }>(`select public.${f.name}(${f.args}) as v`).then((r) => r[0]?.v ?? null, (e: Error) => e);
        const empty = got === null || got === '' || (Array.isArray(got) && got.length === 0);
        assert.ok(got instanceof Error || empty, `${f.name} rend ${JSON.stringify(got)}`);
      }
      // With real arguments: every change, and what stays closed.
      for (const call of [
        `web_user_save('${READER}', 'X', 'ADMIN', null, null)`, `web_campaign_create('X', '2027-01-01', '2027-12-31')`, `web_campaign_close('camp-2026')`,
        `web_set_targets('camp-2026', 'site-nord', '{}')`, `web_site_save(null, 'X', 'X', 'X')`, `web_site_archive('site-nord')`, `web_mapping_settings_save('{}'::jsonb)`,
        `web_protection_decide('${CASE}', 1, 'EN_REMEDIATION', 'Une raison assez longue.', '{}'::jsonb)`, `web_protection_assign('${CASE}', 1, '${ADMIN}', null)`,
        `web_protection_zone_set('${CASE}', 1, null, null)`, `web_protection_fact_save('${CASE}', 1, '{}'::jsonb)`, `web_protection_details_save('${CASE}', 1, '{}'::jsonb)`,
        `web_protection_measure_save('${CASE}', 1, null, '{}'::jsonb)`, `web_protection_visit_save('${CASE}', 1, null, '{}'::jsonb)`, `web_protection_link_resolve('${CASE}', 1, '${CASE}', 'DISTINCT', 'Note')`,
        `web_protection_service_save(null, '{}'::jsonb)`, `web_protection_identity_resolve('${CASE}', 'Une note assez longue')`,
        `web_export_responses(null, 'camp-2026', 'toutes', null, null)`, `web_dashboard(null, 'camp-2026')`, `web_activity(null, 50)`, `web_devices()`, `web_report()`, `web_admin_sites()`, `web_session()`,
      ]) await assert.rejects(() => q(`select public.${call}`), /web_forbidden/, call);
      assert.deepEqual(await one(q, 'public.field_team()'), []);
    });
    const [{ v }] = await asOwner<{ v: number }>(`select version as v from public.protection_cases where id = '${CASE}'`);
    assert.equal(v, 1);
  });

  it('l’administrateur donne et retire ce rôle ; un autre profil ne peut pas', async () => {
    await asUser(ADMIN, async (q) => {
      assert.equal((await one(q, `public.web_user_save('${AUDITOR}', 'Test', 'UTILISATEUR', null, null)`)).role, 'UTILISATEUR');
      assert.equal((await one(q, `public.web_user_save('${AUDITOR}', 'Test', 'AUDITEUR', null, null)`)).role, 'AUDITEUR');
      await assert.rejects(() => q(`select public.web_user_save('${ADMIN}', 'Test', 'UTILISATEUR', null, null)`), /propre rôle/);
    });
    await asUser(DURA, (q) => assert.rejects(() => q(`select public.web_user_save('${AUDITOR}', 'X', 'UTILISATEUR', null, null)`), /web_forbidden/));
  });

  it('les autres rôles gardent leurs lectures directes (téléphones)', async () => {
    for (const u of [ADMIN, AGENT_N, DURA]) {
      const [{ n }] = await asUser(u, (q) => q<{ n: number }>('select count(*)::int as n from public.planteurs'));
      assert.ok(n > 0, u);
    }
  });
});
