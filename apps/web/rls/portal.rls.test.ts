/**
 * Server rights of the portal, on the LOCAL test database (see db.ts), as real accounts
 * (role authenticated + JWT sub), each test in a rolled-back transaction.
 *   npm run test:rls
 */
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { asOwner, asUser, prepareDatabase, type AsUser } from './db';
import { PROFILES } from '../src/demo/fixtures';

const id = (email: string) => PROFILES.find((p) => p.email === email)!.id;
const ADMIN = id('admin@demo.test');
const DURA = id('durabilite@demo.test');
const AGENT_N = id('agent.nord@demo.test');
const AGENT_S = id('agent.sud@demo.test');
const AUDIT = id('auditeur@demo.test');
const OTHER_ADMIN = id('admin@autre.test');

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const one = async (q: AsUser, sql: string, params: unknown[] = []): Promise<Json> => {
  const rows = await q<{ v: Json }>(`select ${sql} as v`, params);
  return rows[0].v;
};

const rejects = async (q: AsUser, sql: string, params: unknown[] = []) =>
  assert.rejects(() => q(`select ${sql}`, params), /web_forbidden|permission denied/);

/** Sensitive values seeded on the planters: must never come out of a web function. */
const SENSITIVE_STRINGS = ['CNI-TEST', '+237'];

before(async () => {
  await prepareDatabase();
});

describe('Scénario de couverture 5/8', () => {
  it('site Nord, campagne 2026 : 5/8 = 62,5 %, 6 finalisées, 3 restants', async () => {
    const d = await asUser(ADMIN, (q) => one(q, `public.web_dashboard('site-nord', 'camp-2026')`));
    assert.deepEqual(d.coverage, { targetCount: 8, covered: 5, remaining: 3, rate: 0.625, finalized: 6, inProgress: 1 });
    assert.equal(d.staleInProgress, 1);
  });

  it('site Sud sans liste : cible non renseignée (null), compteur conservé', async () => {
    const d = await asUser(ADMIN, (q) => one(q, `public.web_dashboard('site-sud', 'camp-2026')`));
    assert.equal(d.coverage.targetCount, null);
    assert.equal(d.coverage.rate, null);
    assert.equal(d.coverage.remaining, null);
    assert.equal(d.coverage.finalized, 2);
  });

  it('courbe cumulée par jour de Douala (23:30 UTC le 15 → 16/12)', async () => {
    const d = await asUser(ADMIN, (q) => one(q, `public.web_dashboard('site-nord', 'camp-2026')`));
    assert.deepEqual(d.series.at(-1), { day: '2026-12-16', cumulative: 6 });
  });

  it('planteurs restants = 3, sans téléphone ni CNI', async () => {
    const rest = await asUser(ADMIN, (q) => one(q, `public.web_remaining_planters('site-nord', 'camp-2026')`));
    assert.deepEqual(rest.map((r: Json) => r.code), ['N-0006', 'N-0007', 'N-0008']);
    for (const s of SENSITIVE_STRINGS) assert.ok(!JSON.stringify(rest).includes(s));
  });
});

describe('Concordance indicateur / liste / export', () => {
  for (const [label, site] of [['Nord', `'site-nord'`], ['tous les sites', 'null']] as const) {
    it(`finalisées annuelles (${label}) : même nombre partout`, async () => {
      await asUser(ADMIN, async (q) => {
        const d = await one(q, `public.web_dashboard(${site}, 'camp-2026')`);
        const list = await one(q, `public.web_responses(${site}, 'camp-2026', 'finalisee', 'enquete-annuelle-exploitation', null, 500, 0)`);
        const exp = await one(q, `public.web_export_responses(${site}, 'camp-2026', 'finalisee', 'enquete-annuelle-exploitation', null)`);
        assert.equal(list.total, d.coverage.finalized);
        assert.equal(list.rows.length, d.coverage.finalized);
        assert.equal(exp.length, d.coverage.finalized);
        assert.deepEqual(exp.map((r: Json) => r.id), list.rows.map((r: Json) => r.id));
      });
    });
  }

  it('« À traiter » : en cours depuis plus de 7 jours = liste filtrée', async () => {
    await asUser(ADMIN, async (q) => {
      const d = await one(q, `public.web_dashboard('site-nord', 'camp-2026')`);
      const list = await one(q, `public.web_responses('site-nord', 'camp-2026', 'en_cours', null, 7, 500, 0)`);
      assert.equal(list.total, d.staleInProgress);
    });
  });
});

describe('Accès réservé à l’administrateur', () => {
  const PORTAL_CALLS = [
    `public.web_session()`,
    `public.web_sites()`,
    `public.web_campaigns()`,
    `public.web_dashboard('site-nord', 'camp-2026')`,
    `public.web_responses(null, null, 'toutes', null, null, 500, 0)`,
    `public.web_export_responses(null, 'camp-2026', 'toutes', null, null)`,
    `public.web_response_detail('rep-01')`,
    `public.web_remaining_planters('site-nord', 'camp-2026')`,
    `public.web_target_candidates('camp-2026', 'site-nord')`,
    `public.web_set_targets('camp-2026', 'site-nord', array['pl-n-1'])`,
  ];
  for (const [label, user] of [
    ['responsable durabilité', DURA],
    ['agent Nord', AGENT_N],
    ['agent Sud', AGENT_S],
    ['auditeur', AUDIT],
  ] as const) {
    it(`${label} : toutes les fonctions du portail sont refusées, export compris`, async () => {
      await asUser(user, async (q) => {
        for (const call of PORTAL_CALLS) await rejects(q, call);
      });
    });
  }

  it("l'administrateur ouvre une session portail", async () => {
    const s = await asUser(ADMIN, (q) => one(q, `public.web_session()`));
    assert.equal(s.profile, 'admin');
  });

  it("l'admin de l'autre coopérative ne voit rien de coop-demo, et inversement", async () => {
    await asUser(OTHER_ADMIN, async (q) => {
      const list = await one(q, `public.web_responses(null, null, 'toutes', null, null, 500, 0)`);
      assert.deepEqual(list.rows.map((r: Json) => r.id), ['rep-91']);
      const exp = await one(q, `public.web_export_responses(null, null, 'toutes', null, null)`);
      assert.deepEqual(exp.map((r: Json) => r.id), ['rep-91']);
      await rejects(q, `public.web_response_detail('rep-01')`);
      await rejects(q, `public.web_dashboard('site-nord', 'camp-2026')`);
    });
    await asUser(ADMIN, (q) => rejects(q, `public.web_response_detail('rep-91')`));
  });

  it('les fonctions internes ne sont pas appelables par un client', async () => {
    await asUser(ADMIN, async (q) => {
      await assert.rejects(() => q(`select * from public.web_scope_responses(null, null)`), /permission denied/);
      await assert.rejects(() => q(`select public.web_mask_payload('{}'::jsonb, 'x', 'admin')`), /permission denied/);
    });
  });
});

describe('Données sensibles (administrateur)', () => {
  it('ménage : prénoms, données des enfants et revenus lisibles par l’admin', async () => {
    const d = await asUser(ADMIN, (q) => one(q, `public.web_response_detail('rep-09')`));
    assert.equal(d.payload.rosters.hh_roster[0].sourceValue, 'Enfant Fictif Un');
    assert.deepEqual(d.payload.rosters.hh_roster.map((r: Json) => r.rowId), ['m-1', 'm-2'], 'les identifiants de ligne restent ceux du téléphone');
    assert.equal(d.payload.answers.min_inc.value, 80000);
    assert.deepEqual(d.maskedCategories, []);
  });

  it("questionnaire de protection de l'enfant lisible par l’admin", async () => {
    const d = await asUser(ADMIN, (q) => one(q, `public.web_response_detail('rep-10')`));
    assert.ok(Object.keys(d.payload).length > 0);
  });

  it('codes à zéros initiaux et « Ne sais pas » intacts', async () => {
    const d = await asUser(ADMIN, (q) => one(q, `public.web_response_detail('rep-01')`));
    assert.equal(d.payload.answers.coop_km.value, '0777');
    assert.deepEqual(d.payload.answers.cocoa_exp.value, { kind: 'special', code: '9888' });
    assert.deepEqual(d.payload.rosters.parcel_roster[0].answers.crop.value, ['00003', '00004']);
  });

  it('aucune fonction ne renvoie téléphone ou CNI', async () => {
    await asUser(ADMIN, async (q) => {
      const outputs = [
        await one(q, `public.web_responses(null, null, 'toutes', null, null, 500, 0)`),
        await one(q, `public.web_export_responses(null, 'camp-2026', 'toutes', null, null)`),
        await one(q, `public.web_response_detail('rep-01')`),
        await one(q, `public.web_target_candidates('camp-2026', 'site-nord')`),
        await one(q, `public.web_remaining_planters(null, 'camp-2026')`),
      ];
      for (const s of SENSITIVE_STRINGS) assert.ok(!JSON.stringify(outputs).includes(s), s);
    });
  });
});

describe('Versions, doublons et traçabilité', () => {
  it('une réponse ancienne garde sa propre version', async () => {
    const d = await asUser(ADMIN, (q) => one(q, `public.web_response_detail('rep-03')`));
    assert.equal(d.row.templateVersion, '3');
  });

  it('un renvoi de la même réponse par le téléphone ne crée pas de doublon', async () => {
    await asUser(AGENT_N, async (q) => {
      const [row] = await q<Json>(`select * from public.survey_responses_remote where id = 'rep-05'`);
      // Same upsert as syncService.pushOne, same revision, by the agent's phone.
      await q(
        `insert into public.survey_responses_remote (id, account_id, site_id, template_key, template_version, business_status, payload, revision, cooperative_id, campaign_id, target_type, target_id)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         on conflict (id) do update set payload = excluded.payload, revision = excluded.revision, business_status = excluded.business_status`,
        [row.id, AGENT_N, row.site_id, row.template_key, row.template_version, row.business_status, row.payload, row.revision, row.cooperative_id, row.campaign_id, row.target_type, row.target_id]
      );
      // Then the administrator reads the dashboard, in the same transaction.
      await q(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [
        ADMIN,
        JSON.stringify({ sub: ADMIN, role: 'authenticated' }),
      ]);
      const d = await one(q, `public.web_dashboard('site-nord', 'camp-2026')`);
      assert.equal(d.coverage.finalized, 6);
      assert.equal(d.coverage.covered, 5);
    });
  });

  it('chaque lecture détaillée et chaque export sont tracés ; le journal est fermé aux autres rôles', async () => {
    const rows = await asUser(ADMIN, async (q) => {
      await one(q, `public.web_response_detail('rep-02')`);
      await one(q, `public.web_export_responses('site-nord', 'camp-2026', 'toutes', null, null)`);
      return q<Json>(`select action, entity_id from public.web_access_log where account_id = $1 order by occurred_at, action`, [ADMIN]);
    });
    assert.deepEqual(rows.map((r) => [r.action, r.entity_id]).sort(), [['export', null], ['response_detail', 'rep-02']]);
    await asUser(DURA, async (q) => {
      const visible = await q(`select * from public.web_access_log`);
      assert.equal(visible.length, 0, "le journal n'est pas lisible par ce profil");
      await assert.rejects(() => q(`insert into public.web_access_log (cooperative_id, account_id, role, action) values ('coop-demo', $1, 'X', 'export')`, [DURA]));
    });
  });
});

describe('Cibles de campagne', () => {
  it("l'admin remplace la liste d'un site ; un agent ne peut pas", async () => {
    await asUser(ADMIN, async (q) => {
      const n = await one(q, `public.web_set_targets('camp-2026', 'site-sud', array['pl-s-1','pl-s-2','pl-s-3'])`);
      assert.equal(n, 3);
      const d = await one(q, `public.web_dashboard('site-sud', 'camp-2026')`);
      assert.deepEqual([d.coverage.covered, d.coverage.targetCount], [2, 3]);
    });
    await asUser(AGENT_S, (q) => rejects(q, `public.web_set_targets('camp-2026', 'site-sud', array['pl-s-1'])`));
  });

  it('un planteur d’un autre site est refusé', async () => {
    await asUser(ADMIN, (q) =>
      assert.rejects(() => q(`select public.web_set_targets('camp-2026', 'site-sud', array['pl-n-1'])`), /web_invalid/)
    );
  });

  it("lecture directe de campaign_targets : l'agent Sud ne voit pas les cibles du Nord", async () => {
    const rows = await asUser(AGENT_S, (q) => q(`select * from public.campaign_targets where site_id = 'site-nord'`));
    assert.equal(rows.length, 0);
  });
});

describe('Constat de sécurité existant (migration 019)', () => {
  it('ÉCART CONNU : un agent lit encore directement le téléphone des planteurs de toute la coopérative', async () => {
    // Documents the gap the portal works around (it reads only through web_* functions).
    const rows = await asUser(AGENT_N, (q) => q<Json>(`select telephone from public.planteurs where site_id = 'site-sud'`));
    assert.ok(rows.length > 0, 'si ce test échoue, la lecture directe a été fermée : mettre à jour AUDIT.md');
    await asOwner(`select 1`);
  });
});
