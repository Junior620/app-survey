/**
 * Server rights of the administration functions (migration 021), on the LOCAL test database.
 * Each test runs as one account in a rolled-back transaction (see db.ts).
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

/** A fresh account just made by the admin-users function: no cooperative yet. */
const FRESH = '00000000-0000-4000-8000-000000000077';

const cleanUp = async () => {
  await asOwner(`delete from public.activity_log where id like 'act-test-%'`);
  await asOwner(`delete from auth.users where id = $1`, [FRESH]);
};

before(async () => {
  await prepareDatabase();
  await cleanUp();
  await asOwner(`insert into auth.users (id, email, aud, role) values ($1, 'nouveau@agent.scpb.invalid', 'authenticated', 'authenticated')`, [FRESH]);
  await asOwner(`update public.profiles set cooperative_id = null where id = $1`, [FRESH]);
  await asOwner(
    `insert into public.activity_log (id, cooperative_id, account_id, agent_name, entity_type, entity_id, operation, summary, occurred_at) values
       ('act-test-1', 'coop-demo', $1, 'Agent Nord Démo', 'planteur', 'pl-n-1', 'create', 'PLANTEURN Fictif 1', '2026-12-10T08:00:00Z'),
       ('act-test-2', 'coop-demo', $1, 'Agent Nord Démo', 'survey_response', 'rep-01', 'update', 'Enquête annuelle', '2026-12-11T08:00:00Z'),
       ('act-test-3', 'coop-autre', $2, 'Admin Autre Coop', 'planteur', 'pl-x-1', 'create', 'Autre', '2026-12-12T08:00:00Z')`,
    [AGENT_N, OTHER_ADMIN]
  );
});

after(cleanUp);

describe('Comptes', () => {
  it('l’admin voit les comptes de sa coopérative seulement, avec leurs sites', async () => {
    const users = await asUser(ADMIN, (q) => one(q, 'public.web_users()'));
    const emails = users.map((u: Json) => u.email);
    assert.ok(emails.includes('agent.nord@demo.test'));
    assert.ok(!emails.includes('admin@autre.test'));
    assert.deepEqual(users.find((u: Json) => u.email === 'agent.nord@demo.test').siteIds, ['site-nord']);
  });

  it('les autres rôles sont refusés', async () => {
    await asUser(DURA, (q) => rejects(q, 'public.web_users()'));
    await asUser(AGENT_N, (q) => rejects(q, 'public.web_report()'));
  });

  it('modifier nom, rôle et sites', async () => {
    const saved = await asUser(ADMIN, (q) =>
      one(q, `public.web_user_save($1, 'Agent Nord Renommé', 'AGENT_TERRAIN', 'Nord', array['site-nord','site-sud'])`, [AGENT_N])
    );
    assert.equal(saved.fullName, 'Agent Nord Renommé');
    assert.deepEqual(saved.siteIds, ['site-nord', 'site-sud']);
  });

  it('pas de compte d’une autre coopérative, pas de site inconnu, pas de rôle inventé', async () => {
    await asUser(ADMIN, async (q) => {
      await rejects(q, `public.web_user_save($1, 'X', 'ADMIN', null, '{}')`, [OTHER_ADMIN]);
      await rejects(q, `public.web_user_save($1, 'X', 'AGENT_TERRAIN', null, array['site-autre'])`, [AGENT_N], /web_invalid/);
      await rejects(q, `public.web_user_save($1, 'X', 'SUPER', null, '{}')`, [AGENT_N], /web_invalid/);
    });
  });

  it('l’admin ne peut pas se retirer son propre rôle', async () => {
    await asUser(ADMIN, (q) => rejects(q, `public.web_user_save($1, 'Admin', 'AUDITEUR', null, '{}')`, [ADMIN], /web_invalid/));
  });

  it('un compte tout juste créé (sans coopérative) rejoint celle de l’admin', async () => {
    const [saved, trace] = await asUser(ADMIN, async (q) => [
      await one(q, `public.web_user_save($1, 'Nouvel Agent', 'AGENT_TERRAIN', null, array['site-nord'])`, [FRESH]),
      (await q<{ action: string }>(`select action from public.web_access_log where entity_id = $1`, [FRESH]))[0],
    ]);
    assert.equal(saved.fullName, 'Nouvel Agent');
    assert.deepEqual(saved.siteIds, ['site-nord']);
    assert.equal(trace.action, 'user_saved');
  });
});

describe('Campagnes', () => {
  it('créer puis clôturer ; la révision monte pour les téléphones', async () => {
    await asUser(ADMIN, async (q) => {
      const c = await one(q, `public.web_campaign_create('Campagne test', '2027-10-01', '2028-09-30')`);
      assert.equal(c.status, 'active');
      const closed = await one(q, `public.web_campaign_close($1)`, [c.id]);
      assert.equal(closed.status, 'closed');
      const [row] = await q<{ status: string; revision: number; payload: Json }>(`select status, revision, payload from public.campaigns where id = $1`, [c.id]);
      assert.equal(row.revision, 2);
      assert.equal(row.payload.status, 'closed');
    });
  });

  it('dates à l’envers et nom vide refusés', async () => {
    await asUser(ADMIN, async (q) => {
      await rejects(q, `public.web_campaign_create('X', '2028-01-01', '2027-01-01')`, [], /web_invalid/);
      await rejects(q, `public.web_campaign_create(' ', '2027-01-01', '2028-01-01')`, [], /web_invalid/);
    });
  });

  it('une campagne d’une autre coopérative ne se clôture pas', async () => {
    await asUser(ADMIN, (q) => rejects(q, `public.web_campaign_close('camp-autre')`));
    await asUser(DURA, (q) => rejects(q, `public.web_campaign_create('X', '2027-01-01', '2028-01-01')`));
  });
});

describe('Journal et rapports', () => {
  it('le journal ne montre que la coopérative de l’admin, du plus récent au plus ancien', async () => {
    const lines = await asUser(ADMIN, (q) => one(q, `public.web_activity(null, 50)`));
    const ids = lines.map((l: Json) => l.id).filter((x: string) => x.startsWith('act-test-'));
    assert.deepEqual(ids, ['act-test-2', 'act-test-1']);
    const other = await asUser(OTHER_ADMIN, (q) => one(q, `public.web_activity(null, 50)`));
    assert.deepEqual(other.map((l: Json) => l.id).filter((x: string) => x.startsWith('act-test-')), ['act-test-3']);
  });

  it('filtre par agent', async () => {
    const lines = await asUser(ADMIN, (q) => one(q, `public.web_activity($1, 50)`, [ADMIN]));
    assert.ok(lines.every((l: Json) => l.accountId === ADMIN));
  });

  it('rapports : 4 chiffres de la coopérative', async () => {
    const r = await asUser(ADMIN, (q) => one(q, 'public.web_report()'));
    assert.deepEqual(Object.keys(r).sort(), ['agents', 'questionnairesPublished', 'responses', 'sitesActive']);
    assert.equal(r.agents, 2);
    assert.equal(r.sitesActive, 2);
  });
});
