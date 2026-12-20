/**
 * Server rights of the devices (migration 023), on the LOCAL test database.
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

const PHONE_N = 'aaaaaaaa-0000-4000-8000-000000000001';
const PHONE_X = 'aaaaaaaa-0000-4000-8000-000000000099';
const INFO = { platform: 'android', osVersion: '14', brand: 'samsung', model: 'SM-A155F', appVersion: '1.0.0', buildNumber: '5', pendingCount: 3 };

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const devices = async (q: AsUser): Promise<Json[]> => (await q<{ v: Json[] }>(`select public.web_devices() as v`))[0].v;
const report = (q: AsUser, installation: string, info: object, synced: boolean) =>
  q(`select public.device_report($1, $2::jsonb, $3)`, [installation, JSON.stringify(info), synced]);

const cleanUp = () => asOwner(`delete from public.devices where installation_id like 'aaaaaaaa-%'`);

before(async () => {
  await prepareDatabase();
  await cleanUp();
  // A phone of the agent of site Nord, already known; a phone of the other cooperative.
  await asOwner(
    `insert into public.devices (installation_id, cooperative_id, account_id, platform, model, app_version, last_seen_at)
     values ($1, 'coop-demo', $2, 'android', 'SM-S938B', '0.9.0', now() - interval '3 days'),
            ($3, 'coop-autre', $4, 'android', 'TECNO', '1.0.0', now())`,
    [PHONE_N, AGENT_N, PHONE_X, OTHER_ADMIN]
  );
});
after(cleanUp);

describe('Appareils : envoi par le téléphone', () => {
  it("le téléphone met à jour sa ligne : compte et coopérative pris côté serveur, pas dans l'envoi", async () => {
    await asUser(AGENT_N, async (q) => {
      await report(q, PHONE_N, { ...INFO, pendingCount: 7, cooperativeId: 'coop-autre' }, true);
      await q(`reset role`);
      const [row] = await q<Json>(`select cooperative_id, account_id, model, app_version, pending_count, last_sync_at is not null as synced from public.devices where installation_id = $1`, [PHONE_N]);
      assert.equal(row.cooperative_id, 'coop-demo');
      assert.equal(row.account_id, AGENT_N);
      assert.equal(row.model, 'SM-A155F');
      assert.equal(row.app_version, '1.0.0');
      assert.equal(row.pending_count, 7);
      assert.equal(row.synced, true);
    });
  });

  it("un téléphone d'une autre coopérative n'est jamais repris", async () => {
    await asUser(AGENT_N, async (q) => {
      await report(q, PHONE_X, INFO, true);
      await q(`reset role`);
      const [row] = await q<Json>(`select cooperative_id, account_id, model from public.devices where installation_id = $1`, [PHONE_X]);
      assert.equal(row.cooperative_id, 'coop-autre');
      assert.equal(row.account_id, OTHER_ADMIN);
      assert.equal(row.model, 'TECNO');
    });
  });

  it('identifiant invalide refusé ; lecture et écriture directes de la table refusées', async () => {
    await asUser(AGENT_N, async (q) => {
      await assert.rejects(() => report(q, "x'; drop table devices; --", INFO, false), /invalid installation id/);
      await assert.rejects(() => q(`select * from public.devices`), /permission denied/);
      await assert.rejects(() => q(`insert into public.devices (installation_id, cooperative_id) values ('aaaaaaaa-0000-4000-8000-000000000003', 'coop-demo')`), /permission denied/);
    });
  });
});

describe('Appareils : portail (administrateur seulement)', () => {
  it("l'administrateur voit les téléphones de sa coopérative, avec l'agent et ses sites", async () => {
    await asUser(ADMIN, async (q) => {
      const list = await devices(q);
      assert.deepEqual(
        list.map((d) => d.installationId),
        [PHONE_N]
      );
      assert.equal(list[0].fullName, PROFILES.find((p) => p.id === AGENT_N)!.fullName);
      assert.ok(list[0].siteNames.includes('Site Démo Nord'));
    });
  });

  it("l'administrateur de l'autre coopérative ne voit que le sien", async () => {
    await asUser(OTHER_ADMIN, async (q) => {
      assert.deepEqual(
        (await devices(q)).map((d) => d.installationId),
        [PHONE_X]
      );
    });
  });

  it('les autres profils sont refusés', async () => {
    for (const who of [DURA, AGENT_N]) {
      await asUser(who, async (q) => {
        await assert.rejects(() => devices(q), /web_forbidden/);
        await assert.rejects(() => q(`select public.web_device_forget($1)`, [PHONE_N]), /web_forbidden/);
      });
    }
  });

  it("retirer un appareil : seulement dans sa coopérative, et c'est noté au journal", async () => {
    await asUser(ADMIN, async (q) => {
      await assert.rejects(() => q(`select public.web_device_forget($1)`, [PHONE_X]), /Appareil introuvable/);
      await q(`select public.web_device_forget($1)`, [PHONE_N]);
      assert.equal((await devices(q)).length, 0);
      await q(`reset role`);
      const log = await q<Json>(`select action from public.web_access_log where entity_id = $1`, [PHONE_N]);
      assert.deepEqual(
        log.map((l) => l.action),
        ['device_forgotten']
      );
    });
  });
});
