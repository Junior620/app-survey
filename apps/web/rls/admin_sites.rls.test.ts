/**
 * Server rights of the lot 2 administration functions (migration 022), on the LOCAL test
 * database. Each test runs as one account in a rolled-back transaction (see db.ts).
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
const OTHER_ADMIN = id('admin@autre.test');

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const one = async (q: AsUser, sql: string, params: unknown[] = []): Promise<Json> => {
  const rows = await q<{ v: Json }>(`select ${sql} as v`, params);
  return rows[0].v;
};
const rejects = (q: AsUser, sql: string, params: unknown[] = [], pattern = /web_forbidden|permission denied/) =>
  assert.rejects(() => q(`select ${sql}`, params), pattern);

const cleanUp = async () => {
  await asOwner(`delete from public.participations where id like 't2-%'`);
  await asOwner(`delete from public.seances where id like 't2-%'`);
  await asOwner(`delete from public.formations where id like 't2-%'`);
  await asOwner(`delete from public.secteurs where id like 't2-%'`);
  await asOwner(`delete from public.site_cooperatives where id like 't2-%'`);
  await asOwner(`delete from public.mapping_settings where id = 'coop-demo'`);
};

before(async () => {
  await prepareDatabase();
  await cleanUp();
  // Site Nord: two cooperatives, N-0001 and N-0002 in « Coop A », a sector, one training where N-0001 was present.
  await asOwner(
    `insert into public.site_cooperatives (id, account_id, cooperative_id, site_id, code, name, status) values
       ('t2-coop-a', $1, 'coop-demo', 'site-nord', 'CA', 'Coop A', 'active'),
       ('t2-coop-b', $1, 'coop-demo', 'site-nord', 'CB', 'Coop B', 'active')`,
    [ADMIN]
  );
  await asOwner(`update public.planteurs set payload = payload || '{"siteCooperativeId":"t2-coop-a"}' where id in ('pl-n-1', 'pl-n-2')`);
  await asOwner(
    `insert into public.secteurs (id, account_id, cooperative_id, site_id, payload, status) values
       ('t2-sect', $1, 'coop-demo', 'site-nord', '{"code":"S1","name":"Secteur 1","responsableAgentId":"agent-x"}', 'active')`,
    [ADMIN]
  );
  await asOwner(
    `insert into public.formations (id, account_id, cooperative_id, site_id, payload, status) values
       ('t2-form', $1, 'coop-demo', 'site-nord', '{"title":"Gestion des déchets","theme":"Gestion des déchets","siteCooperativeId":"t2-coop-a","lieu":"École"}', 'planned')`,
    [AGENT_N]
  );
  await asOwner(`insert into public.seances (id, account_id, cooperative_id, formation_id, payload, status) values ('t2-sea', $1, 'coop-demo', 't2-form', '{}', 'closed')`, [AGENT_N]);
  await asOwner(
    `insert into public.participations (id, account_id, cooperative_id, seance_id, planteur_id, payload, status) values
       ('t2-p1', $1, 'coop-demo', 't2-sea', 'pl-n-1', '{"attendance":"present"}', 'active'),
       ('t2-p2', $1, 'coop-demo', 't2-sea', 'pl-n-3', '{"attendance":"absent"}', 'active')`,
    [AGENT_N]
  );
});

after(cleanUp);

describe('Sites', () => {
  it('liste des sites de la coopérative avec leurs compteurs', async () => {
    const sites = await asUser(ADMIN, (q) => one(q, 'public.web_admin_sites()'));
    const nord = sites.find((s: Json) => s.id === 'site-nord');
    assert.deepEqual(
      { planters: nord.planters, agents: nord.agents, sectors: nord.sectors, cooperatives: nord.cooperatives, trainings: nord.trainings },
      { planters: 9, agents: 1, sectors: 1, cooperatives: 2, trainings: 1 }
    );
    assert.ok(!sites.some((s: Json) => s.id === 'site-autre'));
  });

  it('créer, modifier (révision +1) et archiver un site ; code unique', async () => {
    await asUser(ADMIN, async (q) => {
      const s = await one(q, `public.web_site_save(null, 'DE', 'Site Démo Est', 'Est')`);
      const [created] = await q<{ revision: number; account_id: string }>(`select revision, account_id from public.sites where id = $1`, [s.id]);
      assert.equal(created.revision, 1);
      await one(q, `public.web_site_save($1, 'DE', 'Site Démo Est 2', 'Est')`, [s.id]);
      const [changed] = await q<{ revision: number; name: string }>(`select revision, name from public.sites where id = $1`, [s.id]);
      assert.deepEqual(changed, { revision: 2, name: 'Site Démo Est 2' });
      await rejects(q, `public.web_site_save(null, 'dn', 'Doublon', '')`, [], /web_invalid/);
      await q(`select public.web_site_archive($1)`, [s.id]);
      await rejects(q, `public.web_site_save($1, 'DE', 'X', '')`, [s.id], /archivé/);
    });
  });

  it('les autres rôles et les autres coopératives sont refusés', async () => {
    await asUser(DURA, (q) => rejects(q, 'public.web_admin_sites()'));
    await asUser(AGENT_N, (q) => rejects(q, `public.web_site_save(null, 'X', 'X', '')`));
    await asUser(OTHER_ADMIN, (q) => rejects(q, `public.web_site_detail('site-nord')`));
    await asUser(OTHER_ADMIN, (q) => rejects(q, `public.web_site_archive('site-nord')`));
  });
});

describe('Coopératives et secteurs d’un site', () => {
  it('détail : coopératives avec leurs planteurs, secteurs, planteurs sans coopérative', async () => {
    const d = await asUser(ADMIN, (q) => one(q, `public.web_site_detail('site-nord')`));
    assert.deepEqual(d.cooperatives.map((c: Json) => [c.name, c.planters]), [['Coop A', 2], ['Coop B', 0]]);
    assert.deepEqual(d.sectors.map((s: Json) => s.name), ['Secteur 1']);
    assert.equal(d.plantersWithoutCooperative, 7);
  });

  it('une coopérative avec des planteurs ne se retire pas ; une vide oui', async () => {
    await asUser(ADMIN, async (q) => {
      await rejects(q, `public.web_site_coop_archive('t2-coop-a')`, [], /web_invalid/);
      await q(`select public.web_site_coop_archive('t2-coop-b')`);
      const [row] = await q<{ status: string; revision: number }>(`select status, revision from public.site_cooperatives where id = 't2-coop-b'`);
      assert.deepEqual(row, { status: 'archived', revision: 2 });
    });
  });

  it('nom de coopérative unique sur le site ; code en majuscules', async () => {
    await asUser(ADMIN, async (q) => {
      await rejects(q, `public.web_site_coop_save(null, 'site-nord', '', 'coop a')`, [], /web_invalid/);
      const c = await one(q, `public.web_site_coop_save(null, 'site-nord', 'cc', 'Coop C')`);
      assert.equal(c.code, 'CC');
    });
  });

  it('modifier un secteur garde les clés que le web ne connaît pas', async () => {
    await asUser(ADMIN, async (q) => {
      await one(q, `public.web_sector_save('t2-sect', 'site-nord', 'S1', 'Secteur Un')`);
      const [row] = await q<{ payload: Json; revision: number }>(`select payload, revision from public.secteurs where id = 't2-sect'`);
      assert.equal(row.payload.name, 'Secteur Un');
      assert.equal(row.payload.responsableAgentId, 'agent-x');
      assert.equal(row.revision, 2);
      await q(`select public.web_sector_archive('t2-sect')`);
    });
    await asUser(OTHER_ADMIN, (q) => rejects(q, `public.web_sector_archive('t2-sect')`));
  });
});

describe('Réglages de cartographie', () => {
  it('seules les clés connues sont gardées ; une ligne par coopérative', async () => {
    await asUser(ADMIN, async (q) => {
      assert.deepEqual(await one(q, 'public.web_mapping_settings()'), {});
      const saved = await one(q, `public.web_mapping_settings_save('{"accuracyExcellentM":4,"pirate":"x","allowExternalGnss":true}')`);
      assert.deepEqual(saved, { accuracyExcellentM: 4, allowExternalGnss: true });
      await one(q, `public.web_mapping_settings_save('{"accuracyExcellentM":6}')`);
      const [row] = await q<{ id: string; revision: number }>(`select id, revision from public.mapping_settings where cooperative_id = 'coop-demo'`);
      assert.deepEqual(row, { id: 'coop-demo', revision: 2 });
    });
    await asUser(AGENT_N, (q) => rejects(q, `public.web_mapping_settings_save('{}')`));
  });

  it("le contrôle qualité existant (migration 015) reste ouvert à l'admin", async () => {
    const r = await asUser(ADMIN, (q) => one(q, 'public.mapping_quality_report()'));
    assert.ok('overlaps' in r && 'area_gaps' in r);
  });
});

describe('Formations', () => {
  it('formations du site, planteurs, présences et coopératives', async () => {
    const t = await asUser(ADMIN, (q) => one(q, `public.web_trainings('site-nord')`));
    const f = t.formations.find((x: Json) => x.id === 't2-form');
    assert.deepEqual({ sessions: f.sessions, present: f.present, lieu: f.lieu }, { sessions: 1, present: 1, lieu: 'École' });
    assert.equal(t.planters.length, 9);
    assert.deepEqual(t.attendances, [{ planteurId: 'pl-n-1', theme: 'Gestion des déchets' }]);
    assert.equal(t.cooperatives.length, 2);
  });

  it('créer (le thème devient le titre), puis annuler en gardant le reste', async () => {
    await asUser(ADMIN, async (q) => {
      const f = await one(q, `public.web_formation_create('site-nord', 'Santé et sécurité au travail', 't2-coop-a')`);
      const [row] = await q<{ payload: Json; status: string }>(`select payload, status from public.formations where id = $1`, [f.id]);
      assert.equal(row.payload.title, 'Santé et sécurité au travail');
      assert.equal(row.status, 'planned');
      await rejects(q, `public.web_formation_create('site-nord', ' ', null)`, [], /web_invalid/);
      await rejects(q, `public.web_formation_create('site-nord', 'X', 'coop-inconnue')`, [], /web_invalid/);
      await q(`select public.web_formation_cancel('t2-form')`);
      const [cancelled] = await q<{ payload: Json; status: string; revision: number }>(`select payload, status, revision from public.formations where id = 't2-form'`);
      assert.deepEqual([cancelled.status, cancelled.payload.title, cancelled.payload.lieu, cancelled.revision], ['cancelled', 'Gestion des déchets', 'École', 2]);
    });
    await asUser(DURA, (q) => rejects(q, `public.web_trainings('site-nord')`));
  });
});
