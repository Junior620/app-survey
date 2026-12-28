/**
 * « Durabilité et traçabilité » (migration 028): reads the planters and the plots, and nothing
 * more of the administrator's portal. On the LOCAL test database (see db.ts).
 *   npm run test:rls
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { asOwner, asUser, prepareDatabase, type AsUser } from './db';
import { loadPlanterRows } from '../src/data/planterRows';
import type { PortalDataSource } from '../src/data/dataSource';
import { PROFILES } from '../src/demo/fixtures';

const id = (email: string) => PROFILES.find((p) => p.email === email)!.id;
const ADMIN = id('admin@demo.test');
const DURA = id('durabilite@demo.test');
const AGENT_N = id('agent.nord@demo.test');
const AUDITOR = id('auditeur@demo.test');
const REFERENT = '00000000-0000-4000-8000-0000000000b8';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const one = async (q: AsUser, sql: string, params: unknown[] = []): Promise<Json> => (await q<{ v: Json }>(`select ${sql} as v`, params))[0].v;
const planters = (q: AsUser, site: string | null, campaign: string | null) => one(q, 'public.web_planters($1, $2)', [site, campaign]) as Promise<Json[]>;

/** The administrator's reads, as supabaseSource sends them. */
const adminSource = (q: AsUser) =>
  ({
    targetCandidates: (campaignId, siteId) => one(q, 'public.web_target_candidates($1, $2)', [campaignId, siteId]),
    responses: (scope, f, page, size) =>
      one(q, 'public.web_responses($1, $2, $3, $4, $5, $6, $7)', [scope.siteId, scope.campaignId, f.status, f.questionnaire, f.olderThanDays, size, page * size]),
  }) as Pick<PortalDataSource, 'targetCandidates' | 'responses'>;

const removeReferent = () =>
  asOwner(
    `alter table public.profiles disable trigger guard_profile_update;
     delete from public.profiles where id = '${REFERENT}';
     alter table public.profiles enable trigger guard_profile_update;
     delete from auth.users where id = '${REFERENT}';`
  );

before(async () => {
  await prepareDatabase();
  await removeReferent();
  await asOwner(
    `insert into auth.users (id, email, aud, role) values ('${REFERENT}', 'referent-028@demo.test', 'authenticated', 'authenticated');
     alter table public.profiles disable trigger guard_profile_update;
     insert into public.profiles (id, email, full_name, role, cooperative_id) values ('${REFERENT}', 'referent-028@demo.test', 'Référent 028', 'REFERENT_PROTECTION', 'coop-demo')
       on conflict (id) do update set role = excluded.role, cooperative_id = excluded.cooperative_id;
     alter table public.profiles enable trigger guard_profile_update;`
  );
});
after(removeReferent);

describe('Durabilité et traçabilité (028)', () => {
  it('mêmes sites et campagnes que l’administrateur', async () => {
    const [sites, campaigns] = await asUser(ADMIN, async (q) => [await one(q, 'public.web_sites()'), await one(q, 'public.web_campaigns()')]);
    const scope = await asUser(DURA, (q) => one(q, 'public.web_field_scope()'));
    assert.deepEqual(scope, { sites, campaigns });
  });

  for (const [site, campaign] of [[null, 'camp-2026'], ['site-nord', 'camp-2026'], ['site-sud', 'camp-2026'], ['site-nord', 'camp-2025'], [null, null]] as const) {
    it(`mêmes planteurs et mêmes états que l’administrateur (${site ?? 'tous les sites'}, ${campaign ?? 'toutes campagnes'})`, async () => {
      const expected = await asUser(ADMIN, async (q) => {
        const sites = ((await one(q, 'public.web_sites()')) as Array<{ id: string; code: string; name: string }>).filter((s) => !site || s.id === site);
        return loadPlanterRows(adminSource(q), sites, { siteId: site, campaignId: campaign });
      });
      const mine = await asUser(DURA, (q) => planters(q, site, campaign));
      assert.ok(mine.length > 0);
      assert.deepEqual(mine, expected.map(({ openResponseId: _open, parcels: _parcels, ...r }) => r));
    });
  }

  it('la liste ne donne ni enquête, ni réponse, ni téléphone, ni CNI', async () => {
    const rows = await asUser(DURA, (q) => planters(q, null, null));
    for (const r of rows) assert.deepEqual(Object.keys(r).sort(), ['agentName', 'annual', 'code', 'id', 'lastReceivedAt', 'name', 'siteId', 'siteName']);
    assert.ok(!/\+237|CNI-TEST|rep-\d/i.test(JSON.stringify(rows)));
  });

  it('même carte des parcelles que l’administrateur', async () => {
    const sql = 'public.web_parcel_map(null, true)';
    assert.deepEqual(await asUser(DURA, (q) => one(q, sql)), await asUser(ADMIN, (q) => one(q, sql)));
  });

  it('tout le reste du portail lui reste refusé, lecture comme écriture', async () => {
    await asUser(DURA, async (q) => {
      for (const call of [
        `web_session()`,
        `web_sites()`,
        `web_dashboard(null, 'camp-2026')`,
        `web_responses(null, null, 'toutes', null, null, 500, 0)`,
        `web_response_detail('rep-01')`,
        `web_export_responses(null, 'camp-2026', 'toutes', null, null)`,
        `web_target_candidates('camp-2026', 'site-nord')`,
        `web_set_targets('camp-2026', 'site-nord', array['pl-n-1'])`,
        `web_users()`,
        `web_user_save('${AGENT_N}', 'X', 'ADMIN', null, null)`,
        `web_campaign_create('X', '2027-10-01', '2028-09-30')`,
        `web_campaign_close('camp-2026')`,
        `web_activity(null, 10)`,
        `web_admin_sites()`,
        `web_site_archive('site-nord')`,
        `web_mapping_settings()`,
        `web_mapping_settings_save('{}'::jsonb)`,
        `web_devices()`,
      ]) await assert.rejects(() => q(`select public.${call}`), /web_forbidden/, call);
      await assert.rejects(() => q('select public.mapping_quality_report()'), /mapping_report_forbidden/);
    });
  });

  it('Référent protection, agent et auditeur : ni planteurs, ni parcelles', async () => {
    for (const user of [REFERENT, AGENT_N, AUDITOR]) {
      await asUser(user, async (q) => {
        for (const call of [`web_field_scope()`, `web_planters(null, null)`, `web_parcel_map(null, false)`]) {
          await assert.rejects(() => q(`select public.${call}`), /web_forbidden/, call);
        }
      });
    }
  });

  it('site d’une autre coopérative refusé ; gardes non appelables ; fonctions en lecture seule', async () => {
    await asUser(DURA, async (q) => {
      await assert.rejects(() => planters(q, 'site-autre', null), /web_forbidden/);
      await assert.rejects(() => q(`select public.web_parcel_map('site-autre', false)`), /web_forbidden/);
      for (const guard of ['web_require_field_reader()', 'web_require_parcel_reader()']) await assert.rejects(() => q(`select public.${guard}`), /permission denied/);
    });
    const kinds = await asOwner<{ provolatile: string }>(
      `select provolatile from pg_proc where pronamespace = 'public'::regnamespace and proname in ('web_field_scope', 'web_planters', 'web_parcel_map')`
    );
    assert.deepEqual(kinds.map((k) => k.provolatile), ['s', 's', 's']);
  });
});
