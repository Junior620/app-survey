/**
 * Server rights of the agent assignments by sector and cooperatives (migration 025), on the LOCAL
 * test database. Each test runs as one account in a rolled-back transaction (see db.ts).
 *   npm run test:rls
 *
 * Site Nord: sector 1 and sector 2, cooperatives A and B.
 *   pl-n-1: sector 1, coop A — pl-n-2: sector 1, coop B — pl-n-3: sector 2, coop A.
 * Agent Nord (fixture): agent of sector 1, coop A. Chef Nord (added here): chef of sector 1.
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
const CHEF_N = '00000000-0000-4000-8000-000000000025';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const RLS = /row-level security|violates/;

const save = (q: AsUser, profile: string, secteur: string | null, chef: boolean, coops: string[]) =>
  q(`select public.agent_assignment_save($1::uuid, $2, $3, $4::text[])`, [profile, secteur, chef, coops]);
/** Number of planters the account could change (RLS filters the update). */
const touch = async (q: AsUser, planter: string) =>
  (await q(`update public.planteurs set revision = revision where id = $1 returning id`, [planter])).length;
const newPlanter = (q: AsUser, idValue: string, secteur: string, coop: string) =>
  q(
    `insert into public.planteurs (id, account_id, cooperative_id, site_id, payload, status, code, nom, prenoms)
     values ($1, auth.uid(), 'coop-demo', 'site-nord', jsonb_build_object('secteurId', $2::text, 'siteCooperativeId', $3::text), 'active', $1, 'T', 'T')`,
    [idValue, secteur, coop]
  );
const newSurvey = (q: AsUser, idValue: string, planter: string) =>
  q(
    `insert into public.survey_responses_remote (id, account_id, cooperative_id, site_id, template_key, template_version, business_status, payload, target_type, target_id)
     values ($1, auth.uid(), 'coop-demo', 'site-nord', 'enquete-annuelle-exploitation', '15', 'draft', '{}', 'planteur', $2)`,
    [idValue, planter]
  );

const cleanUp = async () => {
  await asOwner(`delete from public.agent_assignments where profile_id in ($1, $2, $3)`, [AGENT_N, CHEF_N, AGENT_S]);
  await asOwner(`delete from public.participations where id like 't5-%'`);
  await asOwner(`delete from public.seances where id like 't5-%'`);
  await asOwner(`delete from public.formations where id like 't5-%'`);
  await asOwner(`delete from public.parcelles where id like 't5-%'`);
  await asOwner(`delete from public.planteurs where id like 't5-%'`);
  await asOwner(`delete from public.secteurs where id like 't5-%'`);
  await asOwner(`delete from public.site_cooperatives where id like 't5-%'`);
  await asOwner(`delete from public.profile_sites where profile_id = $1`, [CHEF_N]);
  await asOwner(`delete from public.profiles where id = $1`, [CHEF_N]);
  await asOwner(`delete from auth.users where id = $1`, [CHEF_N]);
  // The fixture agent of site Nord keeps its seed site.
  await asOwner(`insert into public.profile_sites (profile_id, site_id, cooperative_id) values ($1, 'site-nord', 'coop-demo') on conflict do nothing`, [AGENT_N]);
};

before(async () => {
  await prepareDatabase();
  await cleanUp();
  await asOwner(`insert into auth.users (id, email, aud, role) values ($1, 'chef.nord@demo.test', 'authenticated', 'authenticated')`, [CHEF_N]);
  // A profile is created with the user (trigger of 001): complete it, past the profile guard.
  await asOwner(`alter table public.profiles disable trigger guard_profile_update`);
  await asOwner(
    `insert into public.profiles (id, email, full_name, role, cooperative_id) values ($1, 'chef.nord@demo.test', 'Chef Nord', 'AGENT_TERRAIN', 'coop-demo')
     on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, cooperative_id = excluded.cooperative_id`,
    [CHEF_N]
  );
  await asOwner(`alter table public.profiles enable trigger guard_profile_update`);
  await asOwner(`insert into public.profile_sites (profile_id, site_id, cooperative_id) values ($1, 'site-nord', 'coop-demo')`, [CHEF_N]);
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
       ('t5-form-all', $1, 'coop-demo', 'site-nord', '{}', 'planned')`,
    [ADMIN]
  );
  await asOwner(`insert into public.seances (id, account_id, cooperative_id, formation_id, payload, status) values ('t5-sea-b', $1, 'coop-demo', 't5-form-b', '{}', 'planned')`, [ADMIN]);
  // Assignments as the administrator would save them (kept for the whole file).
  await asOwner(`insert into public.agent_assignments (profile_id, cooperative_id, site_id, secteur_id, is_chef) values ($1, 'coop-demo', 'site-nord', 't5-sect-1', false), ($2, 'coop-demo', 'site-nord', 't5-sect-1', true)`, [AGENT_N, CHEF_N]);
  await asOwner(`insert into public.agent_assignment_cooperatives (profile_id, site_cooperative_id, cooperative_id) values ($1, 't5-coop-a', 'coop-demo')`, [AGENT_N]);
});

after(cleanUp);

describe("Affectation : enregistrement par l'administrateur", () => {
  it('enregistre un agent : secteur, coopératives, site du secteur seulement', async () => {
    await asUser(ADMIN, async (q) => {
      await q(`insert into public.profile_sites (profile_id, site_id, cooperative_id) values ($1, 'site-sud', 'coop-demo')`, [AGENT_N]);
      await save(q, AGENT_N, 't5-sect-1', false, ['t5-coop-a', 't5-coop-b', 't5-coop-a']);
      const [a] = await q<{ v: Json }>(`select public.agent_assignment_json($1::uuid) as v`, [AGENT_N]);
      assert.equal(a.v.secteurId, 't5-sect-1');
      assert.equal(a.v.secteurName, 'Secteur 1');
      assert.equal(a.v.isChef, false);
      assert.deepEqual(a.v.cooperatives.map((c: Json) => c.name), ['Coop A', 'Coop B']);
      const sites = await q<{ site_id: string }>(`select site_id from public.profile_sites where profile_id = $1`, [AGENT_N]);
      assert.deepEqual(sites.map((s) => s.site_id), ['site-nord']);
      const [users] = await q<{ v: Json[] }>(`select public.web_users() as v`);
      const user = users.v.find((u) => u.id === AGENT_N)!;
      assert.equal(user.assignment.secteurName, 'Secteur 1');
      assert.equal(users.v.find((u) => u.id === ADMIN)!.assignment, null);
    });
  });

  it('un chef couvre toutes les coopératives du site, même créées après', async () => {
    await asUser(ADMIN, async (q) => {
      await save(q, CHEF_N, 't5-sect-1', true, []);
      await q(`insert into public.site_cooperatives (id, account_id, cooperative_id, site_id, code, name, status) values ('t5-coop-c', $1, 'coop-demo', 'site-nord', 'CC', 'Coop C', 'active')`, [ADMIN]);
      const [a] = await q<{ v: Json }>(`select public.agent_assignment_json($1::uuid) as v`, [CHEF_N]);
      assert.equal(a.v.isChef, true);
      assert.deepEqual(a.v.cooperatives.map((c: Json) => c.name), ['Coop A', 'Coop B', 'Coop C']);
    });
  });

  it('refuse : sans coopérative, coopérative d’un autre site, rôle non agent, non-administrateur', async () => {
    await asUser(ADMIN, async (q) => {
      await assert.rejects(() => save(q, AGENT_N, 't5-sect-1', false, []), /au moins une coopérative/);
      await assert.rejects(() => save(q, AGENT_N, 't5-sect-1', false, ['t5-coop-s']), /Coopérative inconnue/);
      await assert.rejects(() => save(q, DURA, 't5-sect-1', true, []), /Seul un agent de terrain/);
      await assert.rejects(() => save(q, AGENT_N, 'secteur-inconnu', true, []), /Secteur inconnu/);
    });
    await asUser(AGENT_N, (q) => assert.rejects(() => save(q, AGENT_N, 't5-sect-1', true, []), /web_forbidden/));
    await asUser(OTHER_ADMIN, (q) => assert.rejects(() => save(q, AGENT_N, 't5-sect-1', true, []), /web_forbidden/));
  });

  it("retirer l'affectation, ou changer de rôle, rend la règle du site", async () => {
    await asUser(ADMIN, async (q) => {
      await save(q, AGENT_N, null, false, []);
      assert.equal((await q(`select 1 from public.agent_assignments where profile_id = $1`, [AGENT_N])).length, 0);
    });
    await asUser(ADMIN, async (q) => {
      await q(`update public.profiles set role = 'AUDITEUR' where id = $1`, [CHEF_N]);
      assert.equal((await q(`select 1 from public.agent_assignments where profile_id = $1`, [CHEF_N])).length, 0);
    });
  });

  it("l'équipe du terrain est lisible par la coopérative, pas par une autre", async () => {
    const team = await asUser(AGENT_N, async (q) => (await q<{ v: Json[] }>(`select public.field_team() as v`))[0].v);
    assert.deepEqual(
      team.map((t) => [t.fullName, t.isChef, t.siteCooperativeIds]),
      [
        ['Chef Nord', true, []],
        ['Agent Nord Démo', false, ['t5-coop-a']],
      ]
    );
    const other = await asUser(OTHER_ADMIN, async (q) => (await q<{ v: Json[] }>(`select public.field_team() as v`))[0].v);
    assert.deepEqual(other, []);
    // No direct write on the tables, even for an admin: only agent_assignment_save.
    await asUser(ADMIN, (q) => assert.rejects(() => q(`delete from public.agent_assignments where profile_id = $1`, [AGENT_N]), /permission denied/));
  });

  it('la fiche du site montre les agents de chaque secteur et coopérative', async () => {
    const detail = await asUser(ADMIN, async (q) => (await q<{ v: Json }>(`select public.web_site_detail('site-nord') as v`))[0].v);
    const coop = (name: string) => detail.cooperatives.find((c: Json) => c.name === name);
    assert.deepEqual(coop('Coop A').agents.map((a: Json) => a.fullName), ['Chef Nord', 'Agent Nord Démo']);
    assert.deepEqual(coop('Coop B').agents.map((a: Json) => a.fullName), ['Chef Nord']);
    const s1 = detail.sectors.find((s: Json) => s.name === 'Secteur 1');
    assert.equal(s1.planters, 2);
    assert.equal(s1.agents.length, 2);
  });
});

describe('Affectation : ce que chaque agent peut enregistrer', () => {
  it('agent : ses planteurs seulement (coopérative A du secteur 1)', async () => {
    await asUser(AGENT_N, async (q) => {
      assert.equal(await touch(q, 'pl-n-1'), 1);
      assert.equal(await touch(q, 'pl-n-2'), 0, 'coopérative B : consultation seule');
      assert.equal(await touch(q, 'pl-n-3'), 0, 'secteur 2 : consultation seule');
      await newPlanter(q, 't5-pl-ok', 't5-sect-1', 't5-coop-a');
      await assert.rejects(() => newPlanter(q, 't5-pl-b', 't5-sect-1', 't5-coop-b'), RLS);
      await assert.rejects(() => newPlanter(q, 't5-pl-s2', 't5-sect-2', 't5-coop-a'), RLS);
      // Moving one of his planters to another cooperative is refused too.
      await assert.rejects(
        () => q(`update public.planteurs set payload = payload || '{"siteCooperativeId":"t5-coop-b"}' where id = 'pl-n-1'`),
        RLS
      );
    });
  });

  it('agent : enquêtes, consentements, parcelles et formations suivent le planteur', async () => {
    await asUser(AGENT_N, async (q) => {
      await newSurvey(q, 't5-rep-ok', 'pl-n-1');
      await assert.rejects(() => newSurvey(q, 't5-rep-b', 'pl-n-2'), RLS);
      await assert.rejects(
        () =>
          q(
            `insert into public.survey_consents_remote (id, account_id, cooperative_id, site_id, planteur_id, questionnaire_id, consent_version, definition_id, language, status)
             values ('t5-cons-b', auth.uid(), 'coop-demo', 'site-nord', 'pl-n-2', 'q', '1', 'd', 'fr', 'accepted')`
          ),
        RLS
      );
      await q(
        `insert into public.parcelles (id, account_id, cooperative_id, site_id, planteur_id, payload, status) values ('t5-parc-ok', auth.uid(), 'coop-demo', 'site-nord', 'pl-n-1', '{}', 'active')`
      );
      await assert.rejects(
        () => q(`insert into public.parcelles (id, account_id, cooperative_id, site_id, planteur_id, payload, status) values ('t5-parc-x', auth.uid(), 'coop-demo', 'site-nord', 'pl-n-2', '{}', 'active')`),
        RLS
      );
      assert.equal((await q(`update public.parcelles set revision = revision where id = 't5-parc-2' returning id`)).length, 0);
      await assert.rejects(
        () => q(`insert into public.geometry_versions_remote (id, account_id, cooperative_id, site_id, parcelle_id, payload, status) values ('t5-geo-x', auth.uid(), 'coop-demo', 'site-nord', 't5-parc-2', '{}', 'active')`),
        RLS
      );
      // Trainings: his cooperative and site-wide ones; not those of cooperative B.
      assert.equal((await q(`update public.formations set revision = revision where id in ('t5-form-a', 't5-form-all', 't5-form-b') returning id`)).length, 2);
      await assert.rejects(
        () => q(`insert into public.seances (id, account_id, cooperative_id, formation_id, payload, status) values ('t5-sea-x', auth.uid(), 'coop-demo', 't5-form-b', '{}', 'planned')`),
        RLS
      );
      await assert.rejects(
        () => q(`insert into public.participations (id, account_id, cooperative_id, seance_id, planteur_id, payload, status) values ('t5-par-x', auth.uid(), 'coop-demo', 't5-sea-b', 'pl-n-2', '{}', 'active')`),
        RLS
      );
    });
  });

  it('chef : toutes les coopératives de son secteur, pas un autre secteur', async () => {
    await asUser(CHEF_N, async (q) => {
      assert.equal(await touch(q, 'pl-n-1'), 1);
      assert.equal(await touch(q, 'pl-n-2'), 1);
      assert.equal(await touch(q, 'pl-n-3'), 0);
      await newSurvey(q, 't5-rep-chef', 'pl-n-2');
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
