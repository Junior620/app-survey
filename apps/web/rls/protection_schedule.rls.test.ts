/**
 * Scheduled server replay (migration 026) on the LOCAL test database, FICTIONAL data only.
 * Nothing leaves the machine: every call is prepared in a rolled-back transaction, so pg_net
 * never sends it, and the address of the production function is not part of the migration.
 *   npm run test:rls
 */
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import pg from 'pg';
import { asOwner, asUser, DB_URL, prepareDatabase } from './db';
import { PROFILES } from '../src/demo/fixtures';

const id = (email: string) => PROFILES.find((p) => p.email === email)!.id;
const ADMIN = id('admin@demo.test');
const AGENT = id('agent.nord@demo.test');
const FAKE_URL = 'http://127.0.0.1:9/functions/v1/protection-replay';

type Query = <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T[]>;

/** Owner, inside a transaction that is always rolled back. */
async function undone(fn: (q: Query) => Promise<void>) {
  const client = new pg.Client({ connectionString: DB_URL });
  await client.connect();
  try {
    await client.query('begin');
    await fn(async (sql, params) => (await client.query(sql, params as unknown[])).rows);
  } finally {
    await client.query('rollback').catch(() => undefined);
    await client.end();
  }
}

/** One waiting submission `ps-<n>` of revision `revision`, whose stored response is at `current`. */
async function waiting(q: Query, n: number, at: { revision?: number; current?: number } = {}) {
  const revision = at.revision ?? 1;
  const current = at.current ?? revision;
  await q(`alter table public.survey_responses_remote disable trigger guard_mirror_write`);
  await q(
    `insert into public.survey_responses_remote (id, account_id, site_id, template_key, template_version, business_status, payload, revision, cooperative_id)
     values ($1, $2, 'site-nord', 'protection-enfant-travail', '6-draft', 'submitted', '{}'::jsonb, $3, 'coop-demo')`,
    [`ps-rep-${n}`, AGENT, current]
  );
  await q(`alter table public.survey_responses_remote enable trigger guard_mirror_write`);
  await q(
    `insert into public.protection_submissions (key, cooperative_id, account_id, site_id, response_id, response_revision, template_key,
       template_version, rule_set_version, engine_version, payload, received_at)
     values ($1, 'coop-demo', $2, 'site-nord', $3, $4, 'protection-enfant-travail', '6-draft', 'test', 'test', '{}'::jsonb, now() + make_interval(secs => $5))`,
    [`ps-${n}`, AGENT, `ps-rep-${n}`, revision, n]
  );
}
const pending = async (q: Query) =>
  (await q<{ v: { key: string }[] }>(`select public.protection_replay_pending(50) as v`))[0]!.v.map((x) => x.key).filter((k) => k.startsWith('ps-'));
const token = async (q: Query) =>
  (await q<{ t: string }>(`select decrypted_secret as t from vault.decrypted_secrets where name = 'protection_replay_token'`)).map((r) => r.t);

before(prepareDatabase);

describe('Protection : recalcul automatique (026)', () => {
  it('tourne toutes les 15 minutes, une seule tâche même si la migration est rejouée', async () => {
    const before = await token(asOwner);
    await prepareDatabase();
    const jobs = await asOwner(`select schedule, command, active from cron.job where jobname = 'protection-replay'`);
    assert.deepEqual(jobs, [{ schedule: '*/15 * * * *', command: 'select public.protection_replay_tick()', active: true }]);
    assert.equal(before.length, 1);
    assert.match(before[0]!, /^[0-9a-f]{64}$/);
    assert.deepEqual(await token(asOwner), before, 'le mot de passe ne change pas');
  });

  it('aucune adresse dans la migration : une copie de la base n’appelle jamais la production', async () => {
    const urls = await asOwner(`select 1 from vault.secrets where name = 'protection_replay_url'`);
    assert.equal(urls.length, 0);
  });

  it('droits : rien pour les clients ; la fonction serveur ne peut ni lancer ni lire la file', async () => {
    const rights = await asOwner<{ fn: string; roles: string[] }>(
      `select f as fn, array(select r from unnest(array['anon', 'authenticated', 'service_role']) r where has_function_privilege(r, 'public.' || f, 'execute')) as roles
         from unnest(array['protection_replay_due(integer)', 'protection_replay_tick()', 'protection_replay_authorized(text)',
                           'protection_replay_pending(integer)', 'protection_replay_store(text, jsonb, text)']) f`
    );
    assert.deepEqual(Object.fromEntries(rights.map((r) => [r.fn, r.roles])), {
      'protection_replay_due(integer)': [],
      'protection_replay_tick()': [],
      'protection_replay_authorized(text)': ['service_role'],
      'protection_replay_pending(integer)': ['service_role'],
      'protection_replay_store(text, jsonb, text)': ['service_role'],
    });
    await asUser(ADMIN, async (q) => {
      await assert.rejects(q(`select public.protection_replay_tick()`), /permission denied/);
      await assert.rejects(q(`select public.protection_replay_authorized('x')`), /permission denied/);
      await assert.rejects(q(`select decrypted_secret from vault.decrypted_secrets`), /permission denied/);
    });
  });

  it('seul le bon mot de passe est accepté', async () => {
    const [good] = await token(asOwner);
    const check = async (t: string | null) => (await asOwner<{ v: boolean }>(`select public.protection_replay_authorized($1) as v`, [t]))[0]!.v;
    assert.equal(await check(good!), true);
    for (const bad of ['', null, 'x', good!.slice(1), `${good} `, good!.toUpperCase() + 'A']) assert.equal(await check(bad), false);
  });

  it('rien en attente : aucun appel ; en attente sans adresse : la tâche échoue visiblement', async () => {
    await undone(async (q) => {
      await q(`update public.protection_submissions set replayed_at = now()`);
      assert.deepEqual(await q(`select public.protection_replay_tick() as v`), [{ v: null }]);
      await waiting(q, 1);
      await assert.rejects(q(`select public.protection_replay_tick()`), /missing from Vault/);
    });
  });

  it('en attente : un appel, avec le mot de passe et sans clé du projet', async () => {
    await undone(async (q) => {
      const [good] = await token(q);
      await q(`select vault.create_secret($1, 'protection_replay_url')`, [FAKE_URL]);
      await waiting(q, 1);
      const [{ v }] = (await q<{ v: string }>(`select public.protection_replay_tick() as v`)) as [{ v: string }];
      const [call] = await q<{ method: string; url: string; headers: Record<string, string> }>(
        `select method, url, headers from net.http_request_queue where id = $1`,
        [v]
      );
      assert.equal(call!.method, 'POST');
      assert.equal(call!.url, FAKE_URL);
      assert.deepEqual(call!.headers, { 'Content-Type': 'application/json', 'x-replay-token': good });
    });
  });

  it('une enquête en échec passe après les autres, puis est laissée de côté après 5 essais', async () => {
    await undone(async (q) => {
      await waiting(q, 1);
      await waiting(q, 2);
      assert.deepEqual(await pending(q), ['ps-1', 'ps-2']);
      const fail = () => q(`select public.protection_replay_store('ps-1', null, 'illisible') as v`);
      assert.deepEqual(await fail(), [{ v: { status: 'error' } }]);
      assert.deepEqual(await pending(q), ['ps-2', 'ps-1']);
      for (let i = 0; i < 4; i += 1) await fail();
      assert.deepEqual(await pending(q), ['ps-2']);
      const [row] = await q(`select replay_attempts, replay_error, replayed_at from public.protection_submissions where key = 'ps-1'`);
      assert.deepEqual(row, { replay_attempts: 5, replay_error: 'illisible', replayed_at: null });
    });
  });

  it('une enquête corrigée entre-temps n’est pas comparée aux nouvelles réponses', async () => {
    await undone(async (q) => {
      await waiting(q, 1, { revision: 1, current: 2 });
      await waiting(q, 2, { revision: 2 });
      assert.deepEqual(await pending(q), ['ps-2']);
    });
  });

  it('deux passages en même temps : le second ne refait rien', async () => {
    await undone(async (q) => {
      await waiting(q, 1);
      const store = () => q<{ v: { status: string } }>(`select public.protection_replay_store('ps-1', '{"enfants": []}'::jsonb, null) as v`);
      assert.equal((await store())[0]!.v.status, 'stored');
      assert.equal((await store())[0]!.v.status, 'already');
    });
  });
});
