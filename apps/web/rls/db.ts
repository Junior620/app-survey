/**
 * Local test database for the server rights (RLS and web_* functions).
 *
 * It is a dedicated container (appsurvey-web-rls, 127.0.0.1:56322) of the Supabase Postgres
 * image, NOT the production project and NOT `supabase start` (whose ports are used by another
 * project on this machine). Start it once:
 *   docker run -d --name appsurvey-web-rls -p 127.0.0.1:56322:5432 \
 *     -e POSTGRES_PASSWORD=local-test-only public.ecr.aws/supabase/postgres:17.11.0.018
 *
 * Every run applies migrations 001-019 once, then re-applies 020 and the fictional seed.
 * Each test runs as one account inside a transaction that is rolled back.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const URL_DEFAULT = 'postgresql://postgres:local-test-only@127.0.0.1:56322/postgres';
export const DB_URL = process.env.WEB_RLS_DB_URL ?? URL_DEFAULT;
/** Superuser of the local image, only to create the storage stub (bootstrap.sql). */
const ADMIN_URL = process.env.WEB_RLS_ADMIN_URL ?? DB_URL.replace('//postgres:', '//supabase_admin:');

for (const url of [DB_URL, ADMIN_URL]) {
  const host = new URL(url.replace(/^postgresql:/, 'http:')).hostname;
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(host)) {
    throw new Error(`Refus : la base de test doit être locale (reçu ${host}).`);
  }
}

const migrationsDir = fileURLToPath(new URL('../../../supabase/migrations/', import.meta.url));
const here = (name: string) => fileURLToPath(new URL(`./${name}`, import.meta.url));

export async function prepareDatabase(): Promise<void> {
  const client = new pg.Client({ connectionString: DB_URL });
  await client.connect();
  try {
    const applied = await client.query(`select to_regclass('public.site_cooperatives') is not null as ok`);
    const files = readdirSync(migrationsDir).filter((f) => /^\d{3}_.*\.sql$/.test(f)).sort();
    if (!applied.rows[0].ok) {
      const admin = new pg.Client({ connectionString: ADMIN_URL });
      await admin.connect();
      try {
        await admin.query(readFileSync(here('bootstrap.sql'), 'utf8'));
      } finally {
        await admin.end();
      }
      for (const file of files.filter((f) => f < '020')) {
        await client.query(readFileSync(migrationsDir + file, 'utf8'));
      }
    }
    for (const file of files.filter((f) => f >= '020')) {
      await client.query(readFileSync(migrationsDir + file, 'utf8'));
    }
    await client.query(readFileSync(here('seed_web_test.sql'), 'utf8'));
  } finally {
    await client.end();
  }
}

export type AsUser = <T = unknown>(sql: string, params?: unknown[]) => Promise<T[]>;

/** Runs `fn` as the given account (role authenticated, JWT sub), then rolls everything back. */
export async function asUser<R>(userId: string, fn: (query: AsUser) => Promise<R>): Promise<R> {
  const client = new pg.Client({ connectionString: DB_URL });
  await client.connect();
  try {
    await client.query('begin');
    await client.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [
      userId,
      JSON.stringify({ sub: userId, role: 'authenticated' }),
    ]);
    await client.query('set local role authenticated');
    // Each statement in a savepoint, so an expected refusal does not abort the transaction.
    const query: AsUser = async (sql, params) => {
      await client.query('savepoint s');
      try {
        const rows = (await client.query(sql, params as unknown[])).rows;
        await client.query('release savepoint s');
        return rows;
      } catch (error) {
        await client.query('rollback to savepoint s');
        throw error;
      }
    };
    return await fn(query);
  } finally {
    await client.query('rollback').catch(() => undefined);
    await client.end();
  }
}

/** Plain postgres connection (owner), for checks outside the rights. */
export async function asOwner<T = unknown>(sql: string, params?: unknown[]): Promise<T[]> {
  const client = new pg.Client({ connectionString: DB_URL });
  await client.connect();
  try {
    return (await client.query(sql, params as unknown[])).rows;
  } finally {
    await client.end();
  }
}
