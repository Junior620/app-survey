/**
 * Role UTILISATEUR (« Utilisateur », migration 031): reads the planters and the plots, and nothing
 * else, neither through the portal functions nor straight from the tables. LOCAL test database.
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

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const one = async (q: AsUser, sql: string): Promise<Json> => (await q<{ v: Json }>(`select ${sql} as v`))[0].v;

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
  await removeReader();
  await prepareDatabase();
  await asOwner(
    `insert into auth.users (id, email, aud, role) values ('${READER}', 'utilisateur@demo.test', 'authenticated', 'authenticated');
     alter table public.profiles disable trigger guard_profile_update;
     insert into public.profiles (id, email, full_name, role, cooperative_id) values ('${READER}', 'utilisateur@demo.test', 'Utilisateur Démo', 'UTILISATEUR', 'coop-demo')
       on conflict (id) do update set role = excluded.role, cooperative_id = excluded.cooperative_id, full_name = excluded.full_name;
     alter table public.profiles enable trigger guard_profile_update;`
  );
});
after(removeReader);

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

  it('toute autre fonction refuse, ou ne rend rien', async () => {
    const open = new Set(['web_reader_me', 'web_field_scope', 'web_planters', 'web_parcel_map']);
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
      // With real arguments, for the ones that show children, surveys or people.
      for (const call of [
        `web_response_detail('rep-01')`, `web_responses(null, null, 'toutes', null, null, 500, 0)`, `web_export_responses(null, 'camp-2026', 'toutes', null, null)`,
        `web_dashboard(null, 'camp-2026')`, `web_users()`, `web_user_save('${READER}', 'X', 'ADMIN', null, null)`, `web_protection_identities()`, `web_protection_share(null)`,
        `web_protection_board(null, null, null, '{}'::jsonb, 'A_CONFIRMER', 1)`, `web_protection_services()`,
      ]) await assert.rejects(() => q(`select public.${call}`), /web_forbidden/, call);
      assert.deepEqual(await one(q, 'public.field_team()'), []);
      assert.equal(await one(q, `public.agent_assignment_json('${AGENT_N}')`), null);
    });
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
