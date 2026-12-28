/**
 * Child protection (migrations 024 and 029) on the LOCAL test database, FICTIONAL data only.
 * End to end: the phone's own code builds the submission (apps/mobile/src/protection), the
 * server stores it (protection_submit), replays it with the same engine (replayVisit, as the
 * Edge Function does), and the portal reads the board. The follow-up of the cases (figures, zones,
 * plan, visits, closing rule) is in protection_remediation.rls.test.ts. Each user step runs in a rolled-back
 * transaction (db.ts); the shared rows are written and removed by the owner.
 *   npm run test:rls
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { asOwner, asUser, prepareDatabase, type AsUser } from './db';
import { PROFILES } from '../src/demo/fixtures';
import { createRequire } from 'node:module';
import type { ProtectionContext } from '../../mobile/src/protection/protectionSubmission';
import type { ReplayItem } from '../../../packages/clmrs-engine/src/individual';

// The engine and the phone code are CommonJS packages: loaded as such (re-exports included).
const require = createRequire(import.meta.url);
const { buildProtectionSubmission } = require('../../mobile/src/protection/protectionSubmission') as typeof import('../../mobile/src/protection/protectionSubmission');
const { loadProtectionRuleSet, replayVisit, shiftDays } = require('../../../packages/clmrs-engine/src/individual') as typeof import('../../../packages/clmrs-engine/src/individual');

const id = (email: string) => PROFILES.find((p) => p.email === email)!.id;
const ADMIN = id('admin@demo.test');
const DURA = id('durabilite@demo.test');
const AGENT_N = id('agent.nord@demo.test');
const AGENT_S = id('agent.sud@demo.test');
const AUDIT = id('auditeur@demo.test');
const OTHER_ADMIN = id('admin@autre.test');
const REFERENT = '00000000-0000-4000-8000-0000000000a1';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const VISIT = '2026-12-10T09:00:00.000Z';
const ans = (value: unknown) => ({ value, activity: { active: true, reason: null } });
const row = (rowId: string, answers: Record<string, unknown>, rosters: Record<string, unknown[]> = {}, sourceValue: unknown = rowId) => ({
  rowId,
  sourceValue,
  activity: { active: true },
  answers: Object.fromEntries(Object.entries(answers).map(([k, v]) => [k, ans(v)])),
  rosters,
});
const stored = (rows: unknown[], linked?: string) => ({
  meta: {
    responseShape: 'hierarchical',
    answers: {},
    rosters: { hh_roster: rows },
    ...(linked ? { linkedResponses: { household: { questionnaireId: 'enquete-menage', responseId: linked, templateVersion: 9 } } } : {}),
  },
});
const v6 = (rid: string, answers: Record<string, unknown>, acts: unknown[] = []) =>
  row(rid, { pe_assent: '1', pe_respondent: '1', pe_safe: '1', pe_coercion: '0', pe_obs: '2', ...answers }, { pe_act_roster: acts });

// Household (fictional): Awa 13 years, Koffi 10 years.
const HOUSEHOLD = stored([row('m-awa', { age: 13, sex: '2' }, {}, 'Awa'), row('m-koffi', { age: 10, sex: '1' }, {}, 'Koffi')]);
const twoMonthsAgo = shiftDays(VISIT, -61).slice(0, 10);
const CHILD_R1 = stored(
  [
    v6('m-awa', { cl_work_12m: ['HK'] }, [row('HK', { pe_role: 'T', pe_last_date: twoMonthsAgo, pe_ongoing: '0', pe_chem_use: ['MEL'], pe_impact: ['none'] })]),
    v6('m-koffi', { cl_work_12m: ['none'], cl_missed: '1', cl_missed_why: ['1'] }),
  ],
  'pe-hh-1'
);

const ctx = (over: Partial<ProtectionContext> = {}): ProtectionContext => ({
  accountId: AGENT_N,
  siteId: 'site-nord',
  responseId: 'pe-rep-1',
  responseRevision: 1,
  templateKey: 'protection-enfant-travail',
  templateVersion: '6-draft',
  visitDate: VISIT,
  childPayload: CHILD_R1,
  householdPayload: HOUSEHOLD,
  householdResponseId: 'pe-hh-1',
  ...over,
});
const submit = (q: AsUser, c: ProtectionContext, tweak?: (p: Json) => void) => {
  const s = buildProtectionSubmission(c);
  const payload = JSON.parse(JSON.stringify(s.outbox.payload)) as Json;
  tweak?.(payload);
  return q<{ v: Json }>(`select public.protection_submit($1, $2::jsonb) as v`, [s.outbox.idempotencyKey, JSON.stringify(payload)]).then((r) => r[0].v);
};
const board = async (q: AsUser, view = 'TOUS', ref: string | null = null) =>
  (await q<{ v: Json }>(`select public.web_protection_board($2::date, null, null, '{}'::jsonb, $1, 1) as v`, [view, ref]))[0]!.v;
const queue = async (q: AsUser, view?: string) => (await board(q, view)).items as Json[];

async function putResponse(id: string, account: string, site: string, template: string, version: string, payload: unknown, revision = 1) {
  await asOwner(
    `alter table public.survey_responses_remote disable trigger guard_mirror_write;
     insert into public.survey_responses_remote (id, account_id, site_id, template_key, template_version, business_status, payload, revision, cooperative_id)
     values ('${id}', '${account}', '${site}', '${template}', '${version}', 'submitted', '${JSON.stringify(payload).replace(/'/g, "''")}'::jsonb, ${revision}, 'coop-demo')
     on conflict (id) do update set payload = excluded.payload, revision = excluded.revision;
     alter table public.survey_responses_remote enable trigger guard_mirror_write;`
  );
}

async function cleanUp() {
  await asOwner(
    `delete from public.protection_case_links where cooperative_id in ('coop-demo', 'coop-autre');
     delete from public.protection_case_zones where cooperative_id in ('coop-demo', 'coop-autre');
     delete from public.protection_case_facts where cooperative_id in ('coop-demo', 'coop-autre');
     delete from public.protection_measures where cooperative_id in ('coop-demo', 'coop-autre');
     update public.protection_cases set merged_into = null where merged_into is not null and cooperative_id in ('coop-demo', 'coop-autre');
     delete from public.protection_case_events where cooperative_id in ('coop-demo', 'coop-autre');
     delete from public.protection_followups where cooperative_id in ('coop-demo', 'coop-autre');
     delete from public.protection_evaluations where cooperative_id in ('coop-demo', 'coop-autre');
     delete from public.protection_identity_checks where cooperative_id in ('coop-demo', 'coop-autre');
     delete from public.protection_household_signals where cooperative_id in ('coop-demo', 'coop-autre');
     delete from public.protection_cases where cooperative_id in ('coop-demo', 'coop-autre');
     delete from public.protection_submissions where cooperative_id in ('coop-demo', 'coop-autre');
     delete from public.web_access_log where action like 'protection_%';
     alter table public.survey_responses_remote disable trigger guard_mirror_write;
     delete from public.survey_responses_remote where id like 'pe-%';
     alter table public.survey_responses_remote enable trigger guard_mirror_write;
     alter table public.profiles disable trigger guard_profile_update;
     delete from public.profiles where id = '${REFERENT}';
     alter table public.profiles enable trigger guard_profile_update;
     delete from auth.users where id = '${REFERENT}';`
  );
}

/** Commit a phone submission for real (owner-level setup), as the agent. */
async function committedSubmit(c: ProtectionContext) {
  const s = buildProtectionSubmission(c);
  await asOwner(
    `begin;
     select set_config('request.jwt.claim.sub', '${c.accountId}', true), set_config('request.jwt.claims', '{"sub":"${c.accountId}","role":"authenticated"}', true);
     set local role authenticated;
     select public.protection_submit('${s.outbox.idempotencyKey}', '${JSON.stringify(s.outbox.payload).replace(/'/g, "''")}'::jsonb);
     commit;`
  );
  return s;
}

/** What the Edge Function does, with the service role (owner here). */
async function replayAll() {
  const [{ v }] = await asOwner<{ v: ReplayItem[] }>(`select public.protection_replay_pending(50) as v`);
  for (const item of v) {
    const evaluation = replayVisit(item, loadProtectionRuleSet());
    await asOwner(`select public.protection_replay_store($1, $2::jsonb, null)`, [item.key, JSON.stringify(evaluation)]);
  }
  return v.length;
}

before(async () => {
  await prepareDatabase();
  await cleanUp();
  await asOwner(
    `insert into auth.users (id, email, aud, role) values ('${REFERENT}', 'referent@demo.test', 'authenticated', 'authenticated');
     alter table public.profiles disable trigger guard_profile_update;
     insert into public.profiles (id, email, full_name, role, cooperative_id) values ('${REFERENT}', 'referent@demo.test', 'Référent Démo', 'REFERENT_PROTECTION', 'coop-demo')
       on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, cooperative_id = excluded.cooperative_id;
     alter table public.profiles enable trigger guard_profile_update;`
  );
  await putResponse('pe-hh-1', AGENT_N, 'site-nord', 'enquete-menage', '9', HOUSEHOLD);
  await putResponse('pe-rep-1', AGENT_N, 'site-nord', 'protection-enfant-travail', '6-draft', CHILD_R1);
});
after(cleanUp);

describe('Protection : envoi par le téléphone', () => {
  it('trois envois identiques : un seul traitement, deux évaluations (une par enfant)', async () => {
    await asUser(AGENT_N, async (q) => {
      assert.equal((await submit(q, ctx())).status, 'accepted');
      assert.equal((await submit(q, ctx())).status, 'duplicate');
      assert.equal((await submit(q, ctx())).status, 'duplicate');
      await q(`reset role`);
      const rows = await q<Json>(`select member_row_id, resultat_travail, priorite_protection, case_id is not null as has_case from public.protection_evaluations where response_id = 'pe-rep-1' order by member_row_id`);
      assert.deepEqual(rows.map((r) => [r.member_row_id, r.resultat_travail, r.has_case]), [
        ['m-awa', 'INDICES_A_VERIFIER', true],
        ['m-koffi', 'AUCUN_INDICE_RELEVE', true], // PE07: school support case, kept out of the work statistics
      ]);
      const [{ n }] = await q<{ n: number }>(`select count(*)::int as n from public.protection_cases where household_response_id = 'pe-hh-1'`);
      assert.equal(n, 2);
    });
  });

  it('refuse une clé falsifiée, la réponse d’un autre compte, une réponse absente, un site différent', async () => {
    await asUser(AGENT_N, async (q) => {
      const s = buildProtectionSubmission(ctx());
      await assert.rejects(q(`select public.protection_submit('protection:x', $1::jsonb)`, [JSON.stringify(s.outbox.payload)]), /key does not match/);
      await assert.rejects(submit(q, ctx({ responseId: 'pe-absente' })), /not received yet/);
      await assert.rejects(submit(q, ctx(), (p) => (p.siteId = 'site-sud')), /key does not match/);
    });
    await asUser(AGENT_S, async (q) => {
      await assert.rejects(submit(q, ctx({ accountId: AGENT_S })), /another account/);
    });
  });

  it('aucun client ne lit ni n’écrit les tables, ni ne lance le recalcul serveur', async () => {
    for (const who of [AGENT_N, ADMIN, DURA]) {
      await asUser(who, async (q) => {
        await assert.rejects(q(`select * from public.protection_evaluations`), /permission denied/);
        await assert.rejects(q(`select * from public.protection_cases`), /permission denied/);
        await assert.rejects(q(`insert into public.protection_cases (cooperative_id, household_response_id, member_row_id) values ('coop-demo', 'x', 'y')`), /permission denied/);
        await assert.rejects(q(`select public.protection_replay_pending(5)`), /permission denied/);
      });
    }
  });
});

describe('Protection : recalcul serveur et portail', () => {
  before(async () => {
    await committedSubmit(ctx());
  });

  it('le serveur recalcule avec le même moteur : même résultat, aucune divergence', async () => {
    assert.equal(await replayAll(), 1);
    const rows = await asOwner<Json>(`select divergence, server_input_hash = input_hash as same from public.protection_evaluations where response_id = 'pe-rep-1'`);
    assert.deepEqual(rows.map((r) => [r.divergence, r.same]), [[false, true], [false, true]]);
  });

  it('file : Admin, Durabilité et Référent voient le dossier ; agent et auditeur refusés ; autre coopérative : rien', async () => {
    for (const who of [ADMIN, DURA, REFERENT]) {
      await asUser(who, async (q) => {
        const b = await board(q);
        const items = b.items as Json[];
        assert.equal(items.length, 2);
        assert.deepEqual([b.stock.toConfirm, b.stock.social, b.stock.open, b.stock.resolved], [1, 1, 0, 0], 'Awa : à confirmer ; Koffi : besoin scolaire seul');
        assert.equal((await queue(q, 'A_CONFIRMER'))[0]!.priority, 'ELEVEE');
        assert.match(items[0]!.childRef, /^E-[0-9A-F]{6}$/);
        assert.ok(!JSON.stringify(items).includes('Awa'), 'pas de prénom dans la file');
      });
    }
    for (const who of [AGENT_N, AUDIT]) {
      await asUser(who, async (q) => {
        await assert.rejects(queue(q), /reserved to child protection staff/);
      });
    }
    await asUser(OTHER_ADMIN, async (q) => {
      assert.equal((await queue(q)).length, 0);
    });
  });

  it('« Pourquoi ce signal ? » : motifs, âge aux faits, source ; la consultation est journalisée', async () => {
    await asUser(REFERENT, async (q) => {
      const [first] = await queue(q, 'A_CONFIRMER');
      const [{ v }] = await q<{ v: Json }>(`select public.web_protection_case($1) as v`, [first!.id]);
      assert.equal(v.firstName, 'Awa');
      assert.equal(v.identifiedOn, VISIT.slice(0, 10), 'date de la visite, pas de la saisie');
      const ev = v.evaluations[0];
      const pe02 = ev.mobile.motifs.find((m: Json) => m.regle === 'PE02');
      assert.deepEqual(pe02.ageAuxFaits, { min: 12, max: 13 });
      assert.equal(pe02.source, 'declaration_enfant');
      assert.equal(ev.divergence, false);
      assert.equal(v.status, 'A_QUALIFIER');
      await q(`reset role`);
      const logs = await q<Json>(`select action, entity_id from public.web_access_log where action = 'protection_case_viewed'`);
      assert.deepEqual(logs.map((l) => l.entity_id), [first!.id]);
    });
  });

  it('décision humaine motivée obligatoire ; aucune clôture automatique après une correction rassurante', async () => {
    await asUser(DURA, async (q) => {
      const [first] = await queue(q, 'A_CONFIRMER');
      const [{ v: c }] = await q<{ v: Json }>(`select public.web_protection_case($1) as v`, [first!.id]);
      await assert.rejects(q(`select public.web_protection_decide($1, $2, 'CONFIRME', 'ok', null)`, [first!.id, c.version]), /au moins 10/);
      const [{ v }] = await q<{ v: Json }>(`select public.web_protection_decide($1, $2, 'EN_VERIFICATION', 'Visite à faire avec le référent.', null) as v`, [first!.id, c.version]);
      assert.equal(v.status, 'EN_VERIFICATION');
      assert.equal(v.events[0].kind, 'qualification');
    });
  });

  it('une correction (révision 2) s’ajoute au même dossier ; rien n’est clos ; écart serveur tracé', async () => {
    const corrected = stored(
      [v6('m-awa', { cl_work_12m: ['EA'] }, [row('EA', { pe_role: 'P', pe_ongoing: '0', pe_impact: ['none'] })]), v6('m-koffi', { cl_work_12m: ['none'] })],
      'pe-hh-1'
    );
    await putResponse('pe-rep-1', AGENT_N, 'site-nord', 'protection-enfant-travail', '6-draft', corrected, 2);
    await committedSubmit(ctx({ responseRevision: 2, childPayload: corrected }));
    await replayAll();
    const cases = await asOwner<Json>(`select c.status, (select count(*)::int from public.protection_evaluations e where e.case_id = c.id) as n
                                        from public.protection_cases c where c.household_response_id = 'pe-hh-1' and c.member_row_id = 'm-awa'`);
    assert.deepEqual(cases, [{ status: 'A_QUALIFIER', n: 2 }], 'même dossier, deux évaluations, toujours ouvert');

    // A phone that lowered the priority is caught by the server replay.
    await putResponse('pe-rep-9', AGENT_N, 'site-nord', 'protection-enfant-travail', '6-draft', CHILD_R1);
    await asOwner(`select 1`);
    const s = buildProtectionSubmission(ctx({ responseId: 'pe-rep-9' }));
    const tampered = JSON.parse(JSON.stringify(s.outbox.payload)) as Json;
    for (const c of tampered.evaluation.enfants) {
      c.resultatTravail = 'AUCUN_INDICE_RELEVE';
      c.prioriteProtection = 'AUCUNE';
    }
    await asOwner(
      `begin;
       select set_config('request.jwt.claim.sub', '${AGENT_N}', true), set_config('request.jwt.claims', '{"sub":"${AGENT_N}","role":"authenticated"}', true);
       set local role authenticated;
       select public.protection_submit('${s.outbox.idempotencyKey}', '${JSON.stringify(tampered).replace(/'/g, "''")}'::jsonb);
       commit;`
    );
    await replayAll();
    const [awa] = await asOwner<Json>(`select divergence, priorite_protection, case_id is not null as has_case, divergence_detail from public.protection_evaluations where response_id = 'pe-rep-9' and member_row_id = 'm-awa'`);
    assert.equal(awa!.divergence, true);
    assert.equal(awa!.priorite_protection, 'ELEVEE', 'la priorité serveur, plus haute, est retenue');
    assert.equal(awa!.has_case, true);
    assert.deepEqual(awa!.divergence_detail.priorite, ['AUCUNE', 'ELEVEE']);
  });

  it('compteurs séparés ; vérification d’identité sans enfant fictif', async () => {
    await putResponse('pe-rep-3', AGENT_N, 'site-nord', 'protection-enfant-travail', '6-draft', stored([v6('m-inconnu', { cl_work_12m: ['HK'] })], 'pe-hh-1'));
    await committedSubmit(ctx({ responseId: 'pe-rep-3', childPayload: stored([v6('m-inconnu', { cl_work_12m: ['HK'] })], 'pe-hh-1') }));
    await asUser(ADMIN, async (q) => {
      const v = await board(q);
      assert.equal(v.pending.identities, 1);
      assert.ok(v.stock.toConfirm >= 1);
      assert.equal(v.stock.open + v.stock.resolved, 0, 'aucune confirmation sans décision humaine');
      assert.ok(v.pending.divergences >= 1);
      const [{ v: ids }] = await q<{ v: Json[] }>(`select public.web_protection_identities() as v`);
      assert.equal(ids[0]!.motif, 'MEMBRE_ABSENT_DU_MENAGE');
      assert.equal(ids[0]!.age, null, 'âge jamais inventé');
      await q(`reset role`);
      const [{ n }] = await q<{ n: number }>(`select count(*)::int as n from public.protection_evaluations where member_row_id = 'm-inconnu'`);
      assert.equal(n, 0);
    });
  });
});
