/**
 * Server rights of the ADG and of the agents (migrations 025 and 033), on the LOCAL
 * test database. Each test runs as one account in a rolled-back transaction (see db.ts).
 *   npm run test:rls
 *
 * Site Nord: sector 1 and sector 2, cooperatives A and B.
 *   pl-n-1: sector 1, coop A — pl-n-2: sector 1, coop B — pl-n-3: sector 2, coop A.
 * Agent Nord (fixture): agent of site Nord, usual sector 1. ADG (added here): every site, none listed.
 * Agent Sud (fixture): no assignment, keeps the site rule.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { asOwner, asUser, prepareDatabase, type AsUser } from './db';
import { PROFILES } from '../src/demo/fixtures';

const id = (email: string) => PROFILES.find((p) => p.email === email)!.id;
const ADMIN = id('admin@demo.test');
const DURA = id('durabilite@demo.test');
const AGENT_N = id('agent.nord@demo.test');
const AGENT_S = id('agent.sud@demo.test');
const OTHER_ADMIN = id('admin@autre.test');
const ADG = '00000000-0000-4000-8000-000000000025';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const RLS = /row-level security|violates/;

const assign = (q: AsUser, profile: string, adg: boolean, secteur: string | null) =>
  q(`select public.agent_assignment_set($1::uuid, $2, $3)`, [profile, adg, secteur]);
/** What the phones already installed (build 7 and before) still call. */
const saveOldPhone = (q: AsUser, profile: string, secteur: string | null, chef: boolean, coops: string[]) =>
  q(`select public.agent_assignment_save($1::uuid, $2, $3, $4::text[])`, [profile, secteur, chef, coops]);
/** Number of planters the account could change (RLS filters the update). */
const touch = async (q: AsUser, planter: string) =>
  (await q(`update public.planteurs set revision = revision where id = $1 returning id`, [planter])).length;
const newPlanter = (q: AsUser, idValue: string, secteur: string, coop: string | null, site = 'site-nord') =>
  q(
    `insert into public.planteurs (id, account_id, cooperative_id, site_id, payload, status, code, nom, prenoms)
     values ($1, auth.uid(), 'coop-demo', $4, jsonb_build_object('secteurId', $2::text, 'siteCooperativeId', $3::text), 'active', $1, 'T', 'T')`,
    [idValue, secteur, coop, site]
  );
const newSurvey = (q: AsUser, idValue: string, planter: string) =>
  q(
    `insert into public.survey_responses_remote (id, account_id, cooperative_id, site_id, template_key, template_version, business_status, payload, target_type, target_id)
     values ($1, auth.uid(), 'coop-demo', 'site-nord', 'enquete-annuelle-exploitation', '15', 'draft', '{}', 'planteur', $2)`,
    [idValue, planter]
  );

const cleanUp = async () => {
  await asOwner(`delete from public.agent_assignments where profile_id in ($1, $2, $3)`, [AGENT_N, ADG, AGENT_S]);
  await asOwner(`delete from public.participations where id like 't5-%'`);
  await asOwner(`delete from public.seances where id like 't5-%'`);
  await asOwner(`delete from public.formations where id like 't5-%'`);
  await asOwner(`delete from public.parcelles where id like 't5-%'`);
  await asOwner(`delete from public.planteurs where id like 't5-%'`);
  await asOwner(`delete from public.secteurs where id like 't5-%'`);
  await asOwner(`delete from public.site_cooperatives where id like 't5-%'`);
  await asOwner(`delete from public.profile_sites where profile_id = $1`, [ADG]);
  await asOwner(`delete from public.profiles where id = $1`, [ADG]);
  await asOwner(`delete from auth.users where id = $1`, [ADG]);
  // The fixture agent of site Nord keeps its seed site.
  await asOwner(`insert into public.profile_sites (profile_id, site_id, cooperative_id) values ($1, 'site-nord', 'coop-demo') on conflict do nothing`, [AGENT_N]);
};

before(async () => {
  await prepareDatabase();
  await cleanUp();
  await asOwner(`insert into auth.users (id, email, aud, role) values ($1, 'adg@demo.test', 'authenticated', 'authenticated')`, [ADG]);
  // A profile is created with the user (trigger of 001): complete it, past the profile guard.
  await asOwner(`alter table public.profiles disable trigger guard_profile_update`);
  await asOwner(
    `insert into public.profiles (id, email, full_name, role, cooperative_id) values ($1, 'adg@demo.test', 'ADG Démo', 'AGENT_TERRAIN', 'coop-demo')
     on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, cooperative_id = excluded.cooperative_id`,
    [ADG]
  );
  await asOwner(`alter table public.profiles enable trigger guard_profile_update`);
  await asOwner(
    `insert into public.site_cooperatives (id, account_id, cooperative_id, site_id, code, name, status) values
       ('t5-coop-a', $1, 'coop-demo', 'site-nord', 'CA', 'Coop A', 'active'),
       ('t5-coop-b', $1, 'coop-demo', 'site-nord', 'CB', 'Coop B', 'active'),
       ('t5-coop-s', $1, 'coop-demo', 'site-sud', 'CS', 'Coop Sud', 'active')`,
    [ADMIN]
  );
  await asOwner(
    `insert into public.secteurs (id, account_id, cooperative_id, site_id, payload, status) values
       ('t5-sect-1', $1, 'coop-demo', 'site-nord', '{"code":"S1","name":"Secteur 1"}', 'active'),
       ('t5-sect-2', $1, 'coop-demo', 'site-nord', '{"code":"S2","name":"Secteur 2"}', 'active')`,
    [ADMIN]
  );
  await asOwner(`update public.planteurs set payload = payload || '{"secteurId":"t5-sect-1","siteCooperativeId":"t5-coop-a"}' where id = 'pl-n-1'`);
  await asOwner(`update public.planteurs set payload = payload || '{"secteurId":"t5-sect-1","siteCooperativeId":"t5-coop-b"}' where id = 'pl-n-2'`);
  await asOwner(`update public.planteurs set payload = payload || '{"secteurId":"t5-sect-2","siteCooperativeId":"t5-coop-a"}' where id = 'pl-n-3'`);
  await asOwner(
    `insert into public.parcelles (id, account_id, cooperative_id, site_id, planteur_id, payload, status) values
       ('t5-parc-1', $1, 'coop-demo', 'site-nord', 'pl-n-1', '{}', 'active'),
       ('t5-parc-2', $1, 'coop-demo', 'site-nord', 'pl-n-2', '{}', 'active')`,
    [ADMIN]
  );
  await asOwner(
    `insert into public.formations (id, account_id, cooperative_id, site_id, payload, status) values
       ('t5-form-a', $1, 'coop-demo', 'site-nord', '{"siteCooperativeId":"t5-coop-a"}', 'planned'),
       ('t5-form-b', $1, 'coop-demo', 'site-nord', '{"siteCooperativeId":"t5-coop-b"}', 'planned'),
       ('t5-form-all', $1, 'coop-demo', 'site-nord', '{}', 'planned'),
       ('t5-form-sud', $1, 'coop-demo', 'site-sud', '{}', 'planned')`,
    [ADMIN]
  );
  await asOwner(`insert into public.seances (id, account_id, cooperative_id, formation_id, payload, status) values ('t5-sea-b', $1, 'coop-demo', 't5-form-b', '{}', 'planned')`, [ADMIN]);
  // Assignments as the administrator would save them (kept for the whole file).
  await asOwner(`insert into public.agent_assignments (profile_id, cooperative_id, site_id, secteur_id, is_chef) values ($1, 'coop-demo', 'site-nord', 't5-sect-1', false), ($2, 'coop-demo', null, null, true)`, [AGENT_N, ADG]);
});

after(cleanUp);

describe("Affectation : enregistrement par l'administrateur", () => {
  const json = async (q: AsUser, profile: string) => (await q<{ v: Json }>(`select public.agent_assignment_json($1::uuid) as v`, [profile]))[0].v;
  const sitesOf = async (q: AsUser, profile: string) =>
    (await q<{ site_id: string }>(`select site_id from public.profile_sites where profile_id = $1`, [profile])).map((s) => s.site_id);

  it('enregistre un agent : son secteur, et le site de ce secteur seulement', async () => {
    await asUser(ADMIN, async (q) => {
      await q(`insert into public.profile_sites (profile_id, site_id, cooperative_id) values ($1, 'site-sud', 'coop-demo')`, [AGENT_N]);
      await assign(q, AGENT_N, false, 't5-sect-1');
      const a = await json(q, AGENT_N);
      assert.deepEqual([a.isChef, a.siteId, a.secteurId, a.secteurName], [false, 'site-nord', 't5-sect-1', 'Secteur 1']);
      assert.deepEqual(await sitesOf(q, AGENT_N), ['site-nord']);
      const [users] = await q<{ v: Json[] }>(`select public.web_users() as v`);
      assert.equal(users.v.find((u) => u.id === AGENT_N)!.assignment.secteurName, 'Secteur 1');
      assert.equal(users.v.find((u) => u.id === ADMIN)!.assignment, null);
    });
  });

  it('enregistre un ADG : ni site ni secteur ; il peut redevenir agent', async () => {
    await asUser(ADMIN, async (q) => {
      await assign(q, AGENT_N, true, null);
      assert.deepEqual(await json(q, AGENT_N), { isChef: true, siteId: null, siteName: null, secteurId: null, secteurName: null, cooperatives: [] });
      await assign(q, AGENT_N, false, 't5-sect-2');
      assert.equal((await json(q, AGENT_N)).secteurId, 't5-sect-2');
      assert.deepEqual(await sitesOf(q, AGENT_N), ['site-nord']);
    });
  });

  it('refuse : sans secteur, secteur inconnu, rôle non agent, non-administrateur (même un ADG)', async () => {
    await asUser(ADMIN, async (q) => {
      await assert.rejects(() => assign(q, AGENT_N, false, null), /Secteur inconnu/);
      await assert.rejects(() => assign(q, AGENT_N, false, 'secteur-inconnu'), /Secteur inconnu/);
      await assert.rejects(() => assign(q, DURA, true, null), /Seul un agent de terrain/);
    });
    for (const who of [AGENT_N, ADG, OTHER_ADMIN]) {
      await asUser(who, (q) => assert.rejects(() => assign(q, AGENT_N, true, null), /web_forbidden/));
      await asUser(who, (q) => assert.rejects(() => saveOldPhone(q, AGENT_N, null, false, []), /web_forbidden/));
    }
  });

  it("les téléphones déjà installés enregistrent encore, et retirent encore une affectation", async () => {
    await asUser(ADMIN, async (q) => {
      await saveOldPhone(q, AGENT_N, 't5-sect-1', true, []);
      assert.deepEqual([(await json(q, AGENT_N)).isChef, (await json(q, AGENT_N)).siteId], [true, null]);
      await saveOldPhone(q, AGENT_N, 't5-sect-1', false, ['t5-coop-a']);
      assert.equal((await json(q, AGENT_N)).secteurId, 't5-sect-1');
      await saveOldPhone(q, AGENT_N, null, false, []);
      assert.equal((await q(`select 1 from public.agent_assignments where profile_id = $1`, [AGENT_N])).length, 0);
    });
  });

  it('changer de rôle retire les droits d’ADG', async () => {
    await asUser(ADMIN, async (q) => {
      await q(`update public.profiles set role = 'AUDITEUR' where id = $1`, [ADG]);
      assert.equal((await q(`select 1 from public.agent_assignments where profile_id = $1`, [ADG])).length, 0);
    });
  });

  it("l'équipe du terrain est lisible par la coopérative, pas par une autre", async () => {
    const team = await asUser(AGENT_N, async (q) => (await q<{ v: Json[] }>(`select public.field_team() as v`))[0].v);
    assert.deepEqual(
      team.map((t) => [t.fullName, t.isChef, t.siteId]),
      [
        ['ADG Démo', true, null],
        ['Agent Nord Démo', false, 'site-nord'],
      ]
    );
    // Every cooperative of the site, so that an older phone refuses none of them.
    const coops = team[1].siteCooperativeIds as string[];
    assert.ok(coops.includes('t5-coop-a') && coops.includes('t5-coop-b') && !coops.includes('t5-coop-s'));
    const other = await asUser(OTHER_ADMIN, async (q) => (await q<{ v: Json[] }>(`select public.field_team() as v`))[0].v);
    assert.deepEqual(other, []);
    // No direct write on the tables, even for an admin: only the functions.
    await asUser(ADMIN, (q) => assert.rejects(() => q(`delete from public.agent_assignments where profile_id = $1`, [AGENT_N]), /permission denied/));
  });

  it('la fiche du site montre les agents de chaque secteur, sans répéter l’ADG', async () => {
    const detail = await asUser(ADMIN, async (q) => (await q<{ v: Json }>(`select public.web_site_detail('site-nord') as v`))[0].v);
    const s1 = detail.sectors.find((s: Json) => s.name === 'Secteur 1');
    assert.equal(s1.planters, 2);
    assert.deepEqual(s1.agents.map((a: Json) => a.fullName), ['Agent Nord Démo']);
    // An agent works on every cooperative of his site: both show him.
    for (const name of ['Coop A', 'Coop B']) {
      assert.deepEqual(detail.cooperatives.find((c: Json) => c.name === name).agents.map((a: Json) => a.fullName), ['Agent Nord Démo']);
    }
  });
});

describe('Ce que chacun peut enregistrer', () => {
  it('agent : tout son site, quels que soient le secteur et la coopérative', async () => {
    await asUser(AGENT_N, async (q) => {
      for (const planter of ['pl-n-1', 'pl-n-2', 'pl-n-3']) assert.equal(await touch(q, planter), 1, planter);
      await newPlanter(q, 't5-pl-b', 't5-sect-1', 't5-coop-b');
      await newPlanter(q, 't5-pl-s2', 't5-sect-2', 't5-coop-a');
      await newPlanter(q, 't5-pl-none', 't5-sect-2', null);
      await newSurvey(q, 't5-rep-b', 'pl-n-2');
      assert.equal((await q(`update public.parcelles set revision = revision where id = 't5-parc-2' returning id`)).length, 1);
      assert.equal((await q(`update public.formations set revision = revision where id in ('t5-form-a', 't5-form-all', 't5-form-b') returning id`)).length, 3);
      await q(`insert into public.participations (id, account_id, cooperative_id, seance_id, planteur_id, payload, status) values ('t5-par-b', auth.uid(), 'coop-demo', 't5-sea-b', 'pl-n-2', '{}', 'active')`);
    });
  });

  it('agent : rien dans un autre site', async () => {
    await asUser(AGENT_N, async (q) => {
      assert.equal((await q(`select 1 from public.planteurs where id = 'pl-s-1'`)).length, 1, 'il peut le lire');
      assert.equal(await touch(q, 'pl-s-1'), 0);
      await assert.rejects(() => newPlanter(q, 't5-pl-sud', 's', 't5-coop-s', 'site-sud'), RLS);
      // Nor through his own site: moving a planter away, or attaching data to a planter of the other site.
      await assert.rejects(() => q(`update public.planteurs set site_id = 'site-sud' where id = 'pl-n-1'`), RLS);
      await assert.rejects(() => newSurvey(q, 't5-rep-sud', 'pl-s-1'), RLS);
      await assert.rejects(
        () => q(`insert into public.survey_consents_remote (id, account_id, cooperative_id, site_id, planteur_id, questionnaire_id, consent_version, definition_id, language, status)
                 values ('t5-cons-sud', auth.uid(), 'coop-demo', 'site-nord', 'pl-s-1', 'q', '1', 'd', 'fr', 'accepted')`),
        RLS
      );
      await assert.rejects(
        () => q(`insert into public.parcelles (id, account_id, cooperative_id, site_id, planteur_id, payload, status) values ('t5-parc-sud', auth.uid(), 'coop-demo', 'site-nord', 'pl-s-1', '{}', 'active')`),
        RLS
      );
      assert.equal((await q(`update public.formations set revision = revision where id = 't5-form-sud' returning id`)).length, 0);
      await assert.rejects(
        () => q(`insert into public.seances (id, account_id, cooperative_id, formation_id, payload, status) values ('t5-sea-sud', auth.uid(), 'coop-demo', 't5-form-sud', '{}', 'planned')`),
        RLS
      );
      assert.equal((await q(`update public.sites set revision = revision where id = 'site-sud' returning id`)).length, 0);
    });
  });

  it('ADG : tous les sites, même un site créé après', async () => {
    await asOwner(`insert into public.sites (id, account_id, code, name, locality, cooperative_id, status, revision) values ('t5-site-new', $1, 'T5N', 'Nouveau site', '', 'coop-demo', 'active', 1)`, [ADMIN]);
    try {
      await asUser(ADG, async (q) => {
        for (const planter of ['pl-n-1', 'pl-n-3', 'pl-s-1']) assert.equal(await touch(q, planter), 1, planter);
        await newPlanter(q, 't5-pl-adg', 's', null, 't5-site-new');
        await newSurvey(q, 't5-rep-adg', 'pl-n-2');
        await q(`insert into public.seances (id, account_id, cooperative_id, formation_id, payload, status) values ('t5-sea-adg', auth.uid(), 'coop-demo', 't5-form-sud', '{}', 'planned')`);
        assert.equal((await q(`update public.sites set revision = revision where id in ('site-nord', 'site-sud') returning id`)).length, 2);
      });
    } finally {
      await asOwner(`delete from public.profile_sites where site_id = 't5-site-new'`);
      await asOwner(`delete from public.sites where id = 't5-site-new'`);
    }
  });

  it("ADG : pas les données d'une autre organisation, ni la création d'un site", async () => {
    const [other] = await asOwner<{ id: string }>(`select id from public.sites where cooperative_id <> 'coop-demo' limit 1`);
    await asUser(ADG, async (q) => {
      assert.equal((await q(`update public.sites set revision = revision where id = $1 returning id`, [other.id])).length, 0);
      await assert.rejects(
        () => q(`insert into public.sites (id, account_id, code, name, locality, cooperative_id, status, revision) values ('t5-site-x', auth.uid(), 'T5X', 'X', '', 'coop-demo', 'active', 1)`),
        RLS
      );
    });
  });

  it("sans affectation, la règle du site s'applique comme avant ; l'admin et la durabilité ne sont pas limités", async () => {
    await asUser(AGENT_S, async (q) => {
      assert.equal(await touch(q, 'pl-s-1'), 1);
      assert.equal(await touch(q, 'pl-n-1'), 0, "site Nord : l'agent Sud n'y est pas affecté");
    });
    await asUser(ADMIN, async (q) => assert.equal(await touch(q, 'pl-n-3'), 1));
    await asUser(DURA, async (q) => assert.equal(await touch(q, 'pl-n-2'), 1));
  });
});
