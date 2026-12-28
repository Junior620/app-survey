/**
 * Acceptance set of the mission « Suivi des cas de travail des enfants et remédiation » (migration 029)
 * on the LOCAL test database. FICTIONAL cases A to I, in a cooperative that exists only inside each
 * rolled-back transaction: nothing is ever left behind.
 *   Zone A: A to confirm, C confirmed without plan, D in remediation, F resolved.
 *   Zone B: B to confirm, E in follow-up, G resolved, H not confirmed.   I: civil-status need only.
 *   npm run test:rls
 */
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { asOwner, asUser, prepareDatabase, type AsUser } from './db';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const uid = (n: string) => `00000000-0000-4000-8000-0000000000${n}`;
const ADMIN = uid('c1');
const DURA = uid('c2');
const REFERENT = uid('c3');
const AGENT = uid('c4');
const VISITOR = uid('c5');
const COOP = 'coop-recette';
const OTHER_ADMIN = uid('09');
const CASE = Object.fromEntries([...'ABCDEFGHI'].map((l, i) => [l, `00000000-0000-4000-9000-00000000000${i + 1}`])) as Record<string, string>;
const A = 'village:rec-a';
const B = 'village:rec-b';

/** Days before today, « YYYY-MM-DD », in Douala (UTC+1, never any summer time). */
const day = (ago: number) => new Date(Date.now() + 3_600_000 - ago * 86_400_000).toISOString().slice(0, 10);
const as = async (q: AsUser, who: string) => {
  await q('reset role');
  await q(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [who, JSON.stringify({ sub: who, role: 'authenticated' })]);
  await q('set local role authenticated');
};
const owner = async <T = Json>(q: AsUser, sql: string, params?: unknown[]) => {
  const [who] = await q<{ v: string }>(`select current_setting('request.jwt.claim.sub') as v`);
  await q('reset role');
  try {
    return await q<T>(sql, params);
  } finally {
    await as(q, who!.v);
  }
};

type Seed = { letter: string; zone: string | null; decisions: [string, number][]; result?: string; priority?: string; signals?: number };
const SEED: Seed[] = [
  { letter: 'A', zone: A, decisions: [] },
  { letter: 'B', zone: B, decisions: [['EN_VERIFICATION', 10]] },
  { letter: 'C', zone: A, decisions: [['CONFIRME', 40]], signals: 3 },
  { letter: 'D', zone: A, decisions: [['CONFIRME', 60], ['EN_REMEDIATION', 50]] },
  { letter: 'E', zone: B, decisions: [['CONFIRME', 200], ['EN_REMEDIATION', 190], ['EN_SUIVI', 120]] },
  { letter: 'F', zone: A, decisions: [['CONFIRME', 300], ['EN_REMEDIATION', 290], ['EN_SUIVI', 280], ['RESOLU', 45]] },
  { letter: 'G', zone: B, decisions: [['CONFIRME', 300], ['EN_REMEDIATION', 290], ['EN_SUIVI', 280], ['RESOLU', 60]] },
  { letter: 'H', zone: B, decisions: [['NON_CONFIRME', 20]] },
  { letter: 'I', zone: null, decisions: [], result: 'AUCUN_INDICE_RELEVE', priority: 'SOUTIEN_SCOLAIRE' },
];

async function seed(q: AsUser, cases = SEED) {
  await q('reset role');
  for (const [who, name, role] of [[ADMIN, 'Admin Recette', 'ADMIN'], [DURA, 'Durabilité Recette', 'RESPONSABLE_DURABILITE'], [REFERENT, 'Référent Recette', 'REFERENT_PROTECTION'], [AGENT, 'Agent Recette', 'AGENT_TERRAIN'], [VISITOR, 'Visiteur Recette', 'AUDITEUR']]) {
    await q(`insert into auth.users (id, email, aud, role) values ($1::uuid, $1::text || '@recette.test', 'authenticated', 'authenticated')`, [who]);
    // A trigger may already have created the profile: both ways give the same row.
    await q(`alter table public.profiles disable trigger guard_profile_update`);
    await q(`insert into public.profiles (id, email, full_name, role, cooperative_id) values ($1::uuid, $1::text || '@recette.test', $2, $3, '${COOP}')
             on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, cooperative_id = excluded.cooperative_id`, [who, name, role]);
    await q(`alter table public.profiles enable trigger guard_profile_update`);
  }
  await q(`set local session_replication_role = replica`).catch(() => undefined);
  await q(`insert into public.sites (id, account_id, code, name, locality, cooperative_id, status) values ('rec-site', '${ADMIN}', 'RS', 'Site Recette', '', '${COOP}', 'active')`);
  // Two villages with the same name keep two identifiers.
  await q(`insert into public.villages (id, account_id, cooperative_id, payload) values ('rec-a', '${ADMIN}', '${COOP}', '{"name":"Zone A"}'), ('rec-b', '${ADMIN}', '${COOP}', '{"name":"Zone B"}'), ('rec-b2', '${ADMIN}', '${COOP}', '{"name":"Zone B"}')`);
  await q(`set local session_replication_role = origin`).catch(() => undefined);
  for (const s of cases) await seedCase(q, s);
  await as(q, DURA);
}

async function seedCase(q: AsUser, s: Seed) {
  const id = CASE[s.letter]!;
  const created = (s.decisions[0]?.[1] ?? 20) + 5;
  const last = s.decisions.at(-1);
  const confirmed = s.decisions.find(([d]) => d === 'CONFIRME');
  const at = (ago: number) => `${day(ago)}T08:00:00Z`;
  await q(
    `insert into public.protection_cases (id, child_key, cooperative_id, site_id, household_response_id, member_row_id, status, priority, assignee, created_at, identified_on, confirmed_at, confirmed_by, resolved_at)
     values ($1, $1, '${COOP}', 'rec-site', $2, 'm1', $3, $4, $5, $6, $7, $8, $9, $10)`,
    [id, `rec-hh-${s.letter}`, last?.[0] ?? 'A_QUALIFIER', s.priority ?? 'ELEVEE', confirmed ? DURA : null, at(created), day(created), confirmed ? at(confirmed[1]) : null, confirmed ? DURA : null, last?.[0] === 'RESOLU' ? at(last[1]) : null]
  );
  await signal(q, id, s.letter, created, s.result, s.priority, s.signals);
  let from = 'A_QUALIFIER';
  for (const [to, ago] of s.decisions) {
    await q(`insert into public.protection_case_events (case_id, cooperative_id, kind, actor, detail, occurred_at) values ($1, '${COOP}', 'qualification', '${DURA}', $2, $3)`, [id, JSON.stringify({ from, to, reason: 'Décision fictive de recette.' }), at(ago)]);
    from = to;
  }
  if (s.zone) await q(`insert into public.protection_case_zones (case_id, cooperative_id, zone_key, chosen_by, chosen_at) values ($1, '${COOP}', $2, '${DURA}', $3)`, [id, s.zone, at(created)]);
  if (s.letter === 'D') {
    for (const [code, status] of [['T01', 'VERIFIEE'], ['E05', 'EN_COURS'], ['M02', 'PLANIFIEE'], ['C01', 'BLOQUEE']]) {
      await q(
        `insert into public.protection_measures (case_id, cooperative_id, code, title, policy_version, essential, status, owner_id, due_on, created_at)
         values ($1, '${COOP}', $2, 'Mesure fictive ' || $2, 'test', $3, $4, '${DURA}', $5, $6)`,
        [id, code, code === 'T01', status, day(-20), at(50)]
      );
    }
  }
  if (s.letter === 'E') {
    await q(`insert into public.protection_measures (case_id, cooperative_id, code, title, policy_version, essential, status, owner_id, due_on, created_at) values ($1, '${COOP}', 'T01', 'Mesure fictive T01', 'test', true, 'VERIFIEE', '${DURA}', $2, $3)`, [id, day(150), at(190)]);
    await visit(q, id, day(100));
  }
}

/** A child survey already received and evaluated. */
async function signal(q: AsUser, caseId: string, letter: string, ago: number, result = 'INDICES_A_VERIFIER', priority = 'ELEVEE', n = 1) {
  for (let i = 0; i < n; i += 1) {
    const key = `rec-${letter}-${ago}-${i}`;
    const at = `${day(ago - i)}T08:00:00Z`;
    await q(`insert into public.protection_submissions (key, cooperative_id, account_id, site_id, response_id, response_revision, household_response_id, template_key, template_version, rule_set_version, engine_version, visit_date, payload, received_at)
             values ($1, '${COOP}', '${AGENT}', 'rec-site', $1, 1, $2, 'protection-enfant-travail', '6-draft', 'test', 'test', $3, '{}', $3)`, [key, `rec-hh-${letter}`, at]);
    await q(`insert into public.protection_evaluations (submission_key, cooperative_id, site_id, account_id, response_id, response_revision, household_response_id, member_row_id, rule_set_version, engine_version, input_hash,
               resultat_travail, priorite_protection, completude, evaluation, case_id, created_at)
             values ($1, '${COOP}', 'rec-site', '${AGENT}', $1, 1, $2, 'm1', 'test', 'test', 'x', $3, $4, 'COMPLET', $5, $6, $7)`,
      [key, `rec-hh-${letter}`, result, priority, JSON.stringify({ motifs: [{ regle: result === 'INDICES_A_VERIFIER' ? 'PE02' : 'PE07' }] }), caseId, at]);
  }
}

type VisitOver = Partial<{ kind: string; finding: string; inPerson: boolean; interviewed: boolean; danger: boolean; needs: boolean; contradiction: boolean }>;
const visit = (q: AsUser, id: string, on: string, o: VisitOver = {}) =>
  q(`insert into public.protection_followups (case_id, cooperative_id, kind, done_on, in_person, child_interviewed, finding, work_elsewhere, danger_now, needs_open, contradiction, created_at)
     values ($1, '${COOP}', $2, $3, $4, $5, $6, false, $7, $8, $9, $3::date + time '10:00')`,
    [id, o.kind ?? 'VISITE', on, o.inPerson ?? true, o.interviewed ?? true, o.finding ?? 'ABSENCE', o.danger ?? false, o.needs ?? false, o.contradiction ?? false]);

/** The set A to I, seen by the sustainability manager, rolled back at the end. */
const recette = (fn: (q: AsUser) => Promise<void>, cases = SEED) =>
  asUser(ADMIN, async (q) => {
    await seed(q, cases);
    await fn(q);
  });

type BoardOpts = { ref?: string; from?: string; to?: string; view?: string; page?: number; filters?: Json };
const board = async (q: AsUser, o: BoardOpts = {}) =>
  (await q<{ v: Json }>(`select public.web_protection_board($1::date, $2::date, $3::date, $4::jsonb, $5, $6) as v`, [o.ref ?? null, o.from ?? null, o.to ?? null, JSON.stringify(o.filters ?? {}), o.view ?? 'OUVERTS', o.page ?? 1]))[0]!.v;
const totals = (b: Json) => [b.stock.toConfirm, b.stock.open, b.stock.resolved];
const zones = (b: Json) => Object.fromEntries((b.zones as Json[]).map((z) => [z.zoneKey ?? 'AUCUNE', [z.toConfirm, z.open, z.resolved]]));
const detail = async (q: AsUser, id: string) => (await q<{ v: Json }>(`select public.web_protection_case($1) as v`, [id]))[0]!.v;
const WHY = 'Motif fictif de la recette.';
const decide = async (q: AsUser, id: string, status: string, data: Json = {}, reason = WHY) =>
  (await q<{ v: Json }>(`select public.web_protection_decide($1, $2, $3, $4, $5::jsonb) as v`, [id, (await detail(q, id)).version, status, reason, JSON.stringify(data)]))[0]!.v;
const call = async (q: AsUser, fn: 'measure' | 'visit', id: string, item: string | null, data: Json) =>
  (await q<{ v: Json }>(`select public.web_protection_${fn}_save($1, $2, $3, $4::jsonb) as v`, [id, (await detail(q, id)).version, item, JSON.stringify(data)]))[0]!.v;
const setZone = async (q: AsUser, id: string, zone: string | null) =>
  (await q<{ v: Json }>(`select public.web_protection_zone_set($1, $2, $3, '') as v`, [id, (await detail(q, id)).version, zone]))[0]!.v;
const fact = async (q: AsUser, id: string, key: string, value: string) =>
  (await q<{ v: Json | null }>(`select public.web_protection_fact_save($1, $2, $3::jsonb) as v`, [id, (await detail(q, id)).version, JSON.stringify({ key, value, factOn: day(0), origin: 'ADULTE', note: 'Note secrète de recette' })]))[0]!.v;
const measure = (code: string, over: Json = {}) => ({ code, title: `Mesure fictive ${code}`, policyVersion: 'test', status: 'PLANIFIEE', ownerId: DURA, dueOn: day(-10), ...over });

before(() => prepareDatabase());

describe('Recette 1 : compteurs, zones, listes', () => {
  it('jeu initial : 2 à confirmer, 3 ouverts, 2 résolus, 5 confirmés ; le besoin social reste à part', () =>
    recette(async (q) => {
      const b = await board(q);
      assert.deepEqual(totals(b), [2, 3, 2]);
      assert.deepEqual([b.stock.social, b.stock.notConfirmed, b.stock.noPlan, b.stock.unassigned], [1, 1, 1, 2]);
      assert.deepEqual(zones(b), { [A]: [1, 2, 1], [B]: [1, 1, 1], AUCUNE: [0, 0, 0] });
      assert.deepEqual(b.children, { evaluated: 9, notEvaluable: 0 });
      // Every figure is exactly the total of its list.
      const count: Json = { A_CONFIRMER: 2, OUVERTS: 3, RESOLUS: 2, TOUS_CONFIRMES: 5, URGENCES: 0, SANS_PLAN: 1, SOCIAL: 1, NON_CONFIRMES: 1, PROTECTION: 0, RETARD: 0, A_REVOIR: 0, REPRISE: 0 };
      for (const [view, n] of Object.entries(count)) {
        const list = await board(q, { view });
        assert.equal(list.total, n, view);
        assert.equal(list.items.length, n, view);
      }
      assert.deepEqual((await board(q, { view: 'SANS_PLAN' })).items.map((i: Json) => i.id), [CASE.C]);
      const d = (await board(q)).items.find((i: Json) => i.id === CASE.D);
      assert.deepEqual([d.measuresTotal, d.measuresVerified, d.zoneName, d.assigneeName], [4, 1, 'Zone A', 'Durabilité Recette'], 'quatre actions, un seul dossier');
    }));

  it('filtrer une zone garde compteur = liste ; un filtre inconnu ne montre rien', () =>
    recette(async (q) => {
      const b = await board(q, { filters: { zone: A } });
      assert.deepEqual(totals(b), [1, 2, 1]);
      assert.equal(b.total, 2);
      assert.deepEqual(totals(await board(q, { filters: { zone: 'village:absent' } })), [0, 0, 0]);
      assert.deepEqual(totals(await board(q, { filters: { assigneeId: 'AUCUN' } })), [2, 0, 0]);
      assert.equal((await board(q, { view: 'TOUS_CONFIRMES', filters: { rule: 'PE02' } })).total, 5);
      const [row] = (await board(q)).items as Json[];
      assert.equal((await board(q, { filters: { q: row!.childRef } })).total, 1);
      assert.equal((await board(q, { filters: { q: '%' } })).total, 3, 'un joker est ignoré, pas interprété');
    }));

  it('D passe à « Zone à préciser » : total égal, plus dans la zone A ; l’historique est gardé', () =>
    recette(async (q) => {
      const v = await setZone(q, CASE.D!, null);
      assert.deepEqual(v.zones.map((z: Json) => z.name), [null, 'Zone A']);
      const b = await board(q);
      assert.deepEqual(totals(b), [2, 3, 2]);
      assert.deepEqual(zones(b), { [A]: [1, 1, 1], [B]: [1, 1, 1], AUCUNE: [0, 1, 0] });
      assert.deepEqual(zones(await board(q, { ref: day(1) }))[A], [1, 2, 1], 'hier, D était dans la zone A');
      await assert.rejects(setZone(q, CASE.D!, 'village:absent'), /Zone inconnue/);
    }));

  it('deux villages du même nom restent deux zones', () =>
    recette(async (q) => {
      await setZone(q, CASE.C!, 'village:rec-b2');
      assert.deepEqual(zones(await board(q)), { [A]: [1, 1, 1], [B]: [1, 1, 1], 'village:rec-b2': [0, 1, 0], AUCUNE: [0, 0, 0] });
    }));

  it('un vieux cas encore ouvert n’est jamais caché ; les flux restent à part des stocks', () =>
    recette(async (q) => {
      const b = await board(q, { from: day(50), to: day(0) });
      assert.deepEqual(totals(b), [2, 3, 2], 'E, confirmé il y a 200 jours, est toujours là');
      assert.deepEqual(b.flows, { confirmed: 1, resolved: 1, reopened: 0 });
      assert.deepEqual(totals(await board(q, { ref: day(55) })), [0, 3, 1], 'il y a 55 jours : D, E et F ouverts, G résolu');
    }));

  it('partage : petits nombres masqués, sans filtre possible, et jamais retrouvables par soustraction', () =>
    recette(async (q) => {
      const [{ v }] = (await q<{ v: Json }>(`select public.web_protection_share(null) as v`)) as [{ v: Json }];
      assert.equal(v.threshold, 5);
      assert.deepEqual(v.zones.map((z: Json) => [z.name, z.toConfirm, z.open, z.resolved]), [['Zone A', null, null, null], ['Zone B', null, null, null]]);
      assert.deepEqual(v.total, { toConfirm: null, open: null, resolved: null });
      const mask = async (values: number[]) => (await owner<{ v: number[] }>(q, `select public.protection_mask($1::integer[], 5) as v`, [values]))[0]!.v;
      assert.deepEqual(await mask([0, 8, 12]), [0, 8, 12]);
      assert.deepEqual(await mask([2, 8, 12]), [-1, -1, 12], 'une seule case masquée serait retrouvée avec le total');
      assert.deepEqual(await mask([3, 4, 12]), [-1, -1, 12]);
      assert.deepEqual(await mask([1, 1, 12]), [-1, -1, -1], 'un reste de 2 serait encore un petit nombre');
      const signatures = await owner<{ s: string }>(q, `select pg_get_function_identity_arguments(oid) as s from pg_proc where proname = 'web_protection_share'`);
      assert.deepEqual(signatures, [{ s: 'p_ref date' }]);
    }));
});

describe('Recette 2 : jamais de doublon', () => {
  it('trois signaux pour C : un seul dossier, un seul enfant', () =>
    recette(async (q) => {
      assert.equal((await detail(q, CASE.C!)).evaluations.length, 3);
      const b = await board(q, { view: 'TOUS_CONFIRMES' });
      assert.equal(b.items.filter((i: Json) => i.id === CASE.C).length, 1);
      assert.equal(b.stock.confirmedChildren, 5);
    }));

  it('même enfant possible : une personne décide ; réunir ne perd rien, « autre épisode » garde deux dossiers', () =>
    recette(async (q) => {
      const link = async (one: string, two: string) => (await owner<{ id: string }>(q, `insert into public.protection_case_links (cooperative_id, case_id, other_id) values ('${COOP}', $1, $2) returning id`, [CASE[one], CASE[two]]))[0]!.id;
      const resolve = async (id: string, l: string, status: string, note = 'Vérifié avec le ménage.') => q(`select public.web_protection_link_resolve($1, $2, $3, $4, $5)`, [id, (await detail(q, id)).version, l, status, note]);
      const ab = await link('A', 'C');
      const third = await link('A', 'B');
      assert.equal((await board(q)).pending.links, 2);
      assert.deepEqual(totals(await board(q)), [2, 3, 2], 'rien n’est réuni tout seul');
      await assert.rejects(resolve(CASE.A!, ab, 'MEME_DOSSIER', 'oui'), /au moins 10/);
      await resolve(CASE.A!, ab, 'MEME_DOSSIER');
      assert.deepEqual(totals(await board(q)), [1, 3, 2], 'A a rejoint C');
      const joined = await detail(q, CASE.A!);
      assert.equal(joined.id, CASE.C, 'l’ancienne adresse ouvre le dossier réuni');
      assert.equal(joined.evaluations.length, 4);
      assert.ok(joined.links.some((l: Json) => l.id === third && l.status === 'A_VERIFIER'), 'l’autre question suit le dossier');
      const df = await link('D', 'F');
      await resolve(CASE.D!, df, 'AUTRE_EPISODE');
      const b = await board(q);
      assert.deepEqual([totals(b), b.stock.confirmedChildren], [[1, 3, 2], 4]);
    }));

  it('nouveau signal après « résolu » : à revoir par une personne, le statut ne change pas seul', () =>
    recette(async (q) => {
      await owner(q, 'select 1');
      await q('reset role');
      await signal(q, CASE.F!, 'F', 1);
      await as(q, DURA);
      const b = await board(q, { view: 'A_REVOIR' });
      assert.deepEqual([totals(b), b.items.map((i: Json) => i.id)], [[2, 3, 2], [CASE.F]]);
    }));
});

describe('Recette 3 : confirmer, rouvrir, garder l’histoire', () => {
  it('confirmer A : 1 à confirmer, 4 ouverts, 2 résolus ; responsable désigné ; hier inchangé', () =>
    recette(async (q) => {
      await assert.rejects(decide(q, CASE.A!, 'CONFIRME', { identifiedOn: day(-3) }), /futur/);
      const v = await decide(q, CASE.A!, 'CONFIRME', { identifiedOn: day(30) });
      assert.deepEqual([v.status, v.identifiedOn, v.assigneeName, v.measures.length], ['CONFIRME', day(30), 'Durabilité Recette', 0], 'rien n’est ajouté au plan sans une personne');
      assert.deepEqual(totals(await board(q)), [1, 4, 2]);
      assert.deepEqual(totals(await board(q, { ref: day(1) })), [2, 3, 2]);
    }));

  it('rouvrir F avec une raison : 2, 4, 1 ; nouveau cycle ; ancienne décision et ancien compte gardés', () =>
    recette(async (q) => {
      await assert.rejects(decide(q, CASE.F!, 'CONFIRME', {}, 'non'), /au moins 10/);
      const v = await decide(q, CASE.F!, 'CONFIRME');
      assert.deepEqual([v.cycle, v.cycleStartedOn, v.resolvedAt], [2, day(0), null]);
      assert.ok(v.events.some((e: Json) => e.detail.to === 'RESOLU'));
      const b = await board(q, { from: day(50) });
      assert.deepEqual(totals(b), [2, 4, 1]);
      assert.deepEqual(b.flows, { confirmed: 1, resolved: 1, reopened: 1 }, 'une réouverture n’est pas un nouveau cas');
      assert.deepEqual(totals(await board(q, { ref: day(1) })), [2, 3, 2]);
    }));

  it('« à compléter » reste en vérification ; « non confirmé » n’est pas « résolu » ; pas de raccourci', () =>
    recette(async (q) => {
      assert.equal((await decide(q, CASE.B!, 'EN_VERIFICATION')).status, 'EN_VERIFICATION');
      await decide(q, CASE.B!, 'NON_CONFIRME');
      assert.deepEqual(totals(await board(q)), [1, 3, 2]);
      for (const [l, to] of [['A', 'RESOLU'], ['A', 'EN_SUIVI'], ['C', 'RESOLU'], ['C', 'NON_CONFIRME'], ['D', 'RESOLU'], ['A', 'CLOS'], ['A', 'nimporte']] as const) {
        await assert.rejects(decide(q, CASE[l]!, to), /pas possible depuis le statut/, `${l} → ${to}`);
      }
    }));

  it('deux personnes en même temps : la seconde doit recharger, rien n’est écrasé', () =>
    recette(async (q) => {
      const { version } = await detail(q, CASE.A!);
      await decide(q, CASE.A!, 'EN_VERIFICATION');
      await assert.rejects(q(`select public.web_protection_decide($1, $2, 'NON_CONFIRME', $3, null)`, [CASE.A, version, WHY]), /modifié entre-temps/);
      assert.equal((await detail(q, CASE.A!)).status, 'EN_VERIFICATION');
    }));
});

describe('Recette 4 et 5 : plan, services, circuit spécialisé', () => {
  it('avant confirmation, seulement la protection immédiate ; un besoin social seul a son propre appui', () =>
    recette(async (q) => {
      await assert.rejects(call(q, 'measure', CASE.A!, null, measure('E01')), /Confirmez d'abord le cas/);
      assert.equal((await call(q, 'measure', CASE.A!, null, measure('P01'))).measures.length, 1);
      assert.equal((await call(q, 'measure', CASE.I!, null, measure('E01'))).status, 'A_QUALIFIER');
      assert.deepEqual(totals(await board(q)), [2, 3, 2], 'I n’est jamais un cas de travail');
    }));

  it('plan : responsable, échéance et avis de l’enfant avant de le valider ; pas de doublon', () =>
    recette(async (q) => {
      await assert.rejects(decide(q, CASE.C!, 'EN_REMEDIATION', { childView: 'D’accord' }), /au moins une mesure/);
      await call(q, 'measure', CASE.C!, null, measure('T01', { dueOn: '' }));
      await assert.rejects(call(q, 'measure', CASE.C!, null, measure('T01')), /déjà dans le plan/);
      await assert.rejects(decide(q, CASE.C!, 'EN_REMEDIATION', { childView: 'D’accord' }), /responsable et une échéance/);
      const [m] = (await detail(q, CASE.C!)).measures;
      assert.equal(m.essential, true, 'essentielle même si le navigateur ne le dit pas');
      await call(q, 'measure', CASE.C!, m.id, { status: 'EN_COURS', dueOn: day(-5) });
      await assert.rejects(decide(q, CASE.C!, 'EN_REMEDIATION'), /avis de l'enfant/);
      const v = await decide(q, CASE.C!, 'EN_REMEDIATION', { childView: 'Veut retourner à l’école.' });
      assert.deepEqual([v.status, v.planViews.child], ['EN_REMEDIATION', 'Veut retourner à l’école.']);
      await assert.rejects(decide(q, CASE.C!, 'EN_SUIVI'), /actions essentielles/);
      assert.equal((await board(q)).stock.noPlan, 0);
    }));

  it('une aide compte seulement une fois faite et vérifiée ; écarter une action essentielle demande une solution sûre', () =>
    recette(async (q) => {
      let v = await call(q, 'measure', CASE.C!, null, measure('T01'));
      const id = v.measures[0].id;
      const verified = async () => (await board(q, { filters: { q: v.childRef } })).items[0].measuresVerified;
      await assert.rejects(call(q, 'measure', CASE.C!, id, { status: 'VERIFIEE' }), /n'est pas possible/);
      await assert.rejects(call(q, 'measure', CASE.C!, id, { status: 'BLOQUEE' }), /ce qui bloque/);
      await call(q, 'measure', CASE.C!, id, { status: 'BLOQUEE', blockReason: 'Partenaire à rechercher.' });
      assert.equal(await verified(), 0, 'un service indisponible n’est jamais une aide reçue');
      await assert.rejects(call(q, 'measure', CASE.C!, id, { status: 'ECARTEE', setAsideReason: 'Pas utile pour lui.' }), /solution sûre/);
      await assert.rejects(call(q, 'measure', CASE.C!, id, { status: 'REALISEE' }), /vraiment eu lieu/);
      await assert.rejects(call(q, 'measure', CASE.C!, id, { status: 'REALISEE', effectiveOn: day(-1) }), /futur/);
      v = await call(q, 'measure', CASE.C!, id, { status: 'REALISEE', effectiveOn: day(2), costEstimated: '' });
      assert.deepEqual([v.measures[0].costEstimated, v.measures[0].costActual], [null, null], 'coût inconnu : vide, pas zéro');
      assert.equal(await verified(), 0);
      await call(q, 'measure', CASE.C!, id, { status: 'VERIFIEE', result: 'L’enfant ne fait plus la tâche.' });
      assert.equal(await verified(), 1);
    }));

  it('contrainte signalée : accès limité tout de suite, sans motif visible ; seul le circuit spécialisé ouvre', () =>
    recette(async (q) => {
      const { version } = await detail(q, CASE.A!);
      assert.equal(await fact(q, CASE.A!, 'contrainte', 'OUI'), null, 'la personne qui signale perd l’accès');
      await assert.rejects(detail(q, CASE.A!), /restricted case/);
      await assert.rejects(q(`select public.web_protection_decide($1, $2, 'CONFIRME', $3, null)`, [CASE.A, version + 1, WHY]), /unknown case/);
      const b = await board(q, { view: 'A_CONFIRMER' });
      assert.equal(b.total, 2, 'toujours compté');
      const row = b.items.find((i: Json) => i.id === CASE.A);
      assert.deepEqual([row.canOpen, row.rules, row.zoneName, row.siteName], [false, [], null, null]);
      assert.equal((await board(q, { view: 'A_CONFIRMER', filters: { rule: 'PE02' } })).total, 1, 'le filtre par motif ne le trahit pas');
      await as(q, ADMIN);
      await assert.rejects(detail(q, CASE.A!), /restricted case/);
      await as(q, REFERENT);
      assert.equal((await detail(q, CASE.A!)).restricted, true);
      const logs = await owner(q, `select detail::text as d from public.web_access_log where cooperative_id = '${COOP}'`);
      assert.ok(logs.length > 3);
      assert.ok(!/contrainte|secrète|Motif fictif/.test(JSON.stringify(logs)), 'le journal ne dit jamais ce que contient le dossier');
    }));

  it('annuaire : un service doit être vérifié, avec une date réelle', () =>
    recette(async (q) => {
      const save = (data: Json) => q<{ v: Json[] }>(`select public.web_protection_service_save(null, $1::jsonb) as v`, [JSON.stringify(data)]);
      await assert.rejects(save({ kind: 'ECOLE', name: 'École fictive', checkedOn: '' }), /vérifié/);
      const [{ v }] = (await save({ kind: 'ECOLE', name: 'École fictive', checkedOn: day(3) })) as [{ v: Json[] }];
      assert.deepEqual(v.map((s) => [s.name, s.active, s.checkedBy]), [['École fictive', true, 'Durabilité Recette']]);
    }));
});

describe('Recette 6 : résolution seulement après deux visites valables', () => {
  /** What still blocks E with exactly these visits; identified on 15 January 2025. */
  const blockers = async (q: AsUser, visits: [string, VisitOver?][]) => {
    await q('reset role');
    await q(`delete from public.protection_followups where case_id = $1`, [CASE.E]);
    // Its survey is the one that identified the case, not a newer signal.
    await q(`update public.protection_submissions set visit_date = '2025-01-15T08:00:00Z' where household_response_id = 'rec-hh-E'`);
    await q(`update public.protection_evaluations set created_at = '2025-01-15T08:00:00Z' where case_id = $1`, [CASE.E]);
    await q(`update public.protection_cases set identified_on = '2025-01-15' where id = $1`, [CASE.E]);
    for (const [on, o] of visits) await visit(q, CASE.E!, on, o);
    const [{ v }] = (await q<{ v: string[] }>(`select public.protection_resolution_blockers($1) as v`, [CASE.E])) as [{ v: string[] }];
    await as(q, DURA);
    return v.join(' ');
  };

  it('limites exactes de 3 et 6 mois, fins de mois comprises', () =>
    recette(async (q) => {
      const ok = async (a: string, b: string) => (await blockers(q, [[a], [b]])) || 'possible';
      assert.equal(await ok('2025-04-15', '2025-07-15'), 'possible');
      assert.match(await ok('2025-04-15', '2025-07-14'), /trop proches.*15\/07\/2025/);
      assert.equal(await ok('2025-04-15', '2025-10-15'), 'possible');
      assert.match(await ok('2025-04-15', '2025-10-16'), /plus de 6 mois/);
      assert.equal(await ok('2025-11-30', '2026-02-28'), 'possible');
      assert.match(await ok('2025-11-30', '2026-02-27'), /trop proches/);
      assert.equal(await ok('2025-08-31', '2025-11-30'), 'possible');
      assert.equal(await ok('2025-08-31', '2026-02-28'), 'possible');
      assert.match(await ok('2025-08-31', '2026-03-01'), /plus de 6 mois/);
    }));

  it('refuse : un kit seul, une visite, une rechute, un constat indéterminé, une visite sans l’enfant', () =>
    recette(async (q) => {
      const two = /deux visites de suivi de suite/;
      assert.match(await blockers(q, []), two, 'une mesure vérifiée ne suffit pas');
      assert.match(await blockers(q, [['2025-04-15']]), two);
      assert.match(await blockers(q, [['2025-04-15'], ['2025-07-15'], ['2025-08-20', { finding: 'PERSISTE' }]]), two, 'rechute après deux bonnes visites');
      assert.match(await blockers(q, [['2025-04-15'], ['2025-07-15', { finding: 'INDETERMINE' }]]), two);
      assert.match(await blockers(q, [['2025-04-15'], ['2025-07-15', { interviewed: false }]]), two);
      assert.match(await blockers(q, [['2025-04-15'], ['2025-06-01', { kind: 'SECURITE', finding: 'PERSISTE' }], ['2025-07-15']]), /interrompt la série/);
      assert.equal(await blockers(q, [['2025-04-15'], ['2025-06-01', { kind: 'SECURITE' }], ['2025-07-15']]), '', 'une visite de sécurité favorable ne gêne pas');
    }));

  it('refuse : danger, besoin ou contradiction encore ouverts, nouvelle enquête inquiétante, action essentielle non vérifiée', () =>
    recette(async (q) => {
      const last = (o: VisitOver): [string, VisitOver?][] => [['2025-04-15'], ['2025-07-15', o]];
      assert.match(await blockers(q, last({ danger: true })), /danger actuel/);
      assert.match(await blockers(q, last({ needs: true })), /besoin non traité/);
      assert.match(await blockers(q, last({ contradiction: true })), /contradiction/);
      await blockers(q, last({}));
      await call(q, 'measure', CASE.E!, null, measure('T02'));
      assert.match((await detail(q, CASE.E!)).blockers.join(' '), /action essentielle/);
      await q('reset role');
      await signal(q, CASE.E!, 'E', 1);
      await as(q, DURA);
      assert.match((await detail(q, CASE.E!)).blockers.join(' '), /enquête plus récente/);
      await assert.rejects(decide(q, CASE.E!, 'RESOLU'), /enquête plus récente/);
    }));

  it('conditions réunies : rien ne se ferme seul, une personne décide', () =>
    recette(async (q) => {
      assert.equal(await blockers(q, [['2025-04-15'], ['2025-07-15']]), '');
      const v = await detail(q, CASE.E!);
      assert.deepEqual([v.status, v.blockers], ['EN_SUIVI', []]);
      assert.equal((await decide(q, CASE.E!, 'RESOLU')).status, 'RESOLU');
      assert.deepEqual(totals(await board(q)), [2, 2, 3]);
    }));

  it('visite : vraie date gardée, pas de date future ni avant l’identification, réponses complètes, jamais réécrite', () =>
    recette(async (q) => {
      const full = { kind: 'VISITE', inPerson: true, childInterviewed: true, finding: 'ABSENCE', workElsewhere: false, dangerNow: false, needsOpen: false, contradiction: false };
      const save = (id: string | null, data: Json) => call(q, 'visit', CASE.E!, id, data);
      await assert.rejects(save(null, { ...full, doneOn: day(-1) }), /futur/);
      await assert.rejects(save(null, { ...full, doneOn: day(400) }), /antérieure à l'identification/);
      await assert.rejects(save(null, { kind: 'VISITE', doneOn: day(1) }), /toutes les questions/);
      await assert.rejects(save(null, { ...full, doneOn: day(1), childInterviewed: false }), /indéterminé/);
      await assert.rejects(save(null, { ...full, doneOn: day(1), workElsewhere: true }), /autre site/);
      let v = await save(null, { kind: 'VISITE', plannedOn: day(4) });
      assert.equal(v.late, true);
      assert.equal((await board(q, { view: 'RETARD' })).total, 1);
      const planned = v.followups.find((f: Json) => !f.doneOn).id;
      v = await save(planned, { ...full, doneOn: day(1) });
      const done = v.followups.find((f: Json) => f.id === planned);
      assert.deepEqual([done.plannedOn, done.doneOn, v.late], [day(4), day(1), false]);
      await assert.rejects(save(planned, { ...full, doneOn: day(0) }), /déjà enregistrée/);
    }));

  it('suivi impossible ou transféré : le cas reste ouvert, dans la file de reprise', () =>
    recette(async (q) => {
      const save = async (data: Json) => q(`select public.web_protection_details_save($1, $2, $3::jsonb)`, [CASE.E, (await detail(q, CASE.E!)).version, JSON.stringify(data)]);
      await assert.rejects(save({ followupState: 'SUIVI_IMPOSSIBLE' }), /au moins 10/);
      await save({ followupState: 'SUIVI_IMPOSSIBLE', followupStateNote: 'Le ménage est parti.' });
      const b = await board(q, { view: 'REPRISE' });
      assert.deepEqual([totals(b), b.total], [[2, 3, 2], 1]);
    }));
});

describe('Recette 7 : accès refusés, même par adresse directe', () => {
  const calls: [string, unknown[]][] = [
    [`select public.web_protection_case($1)`, []],
    [`select public.web_protection_decide($1, 1, 'CONFIRME', '${WHY}', null)`, []],
    [`select public.web_protection_assign($1, 1, null, null)`, []],
    [`select public.web_protection_zone_set($1, 1, null, null)`, []],
    [`select public.web_protection_fact_save($1, 1, '{"key":"contrainte","value":"OUI","origin":"ADULTE"}')`, []],
    [`select public.web_protection_details_save($1, 1, '{}')`, []],
    [`select public.web_protection_measure_save($1, 1, null, '{}')`, []],
    [`select public.web_protection_visit_save($1, 1, null, '{}')`, []],
    [`select public.web_protection_link_resolve($1, 1, $1, 'AUTRE_ENFANT', '${WHY}')`, []],
  ];
  it('autre coopérative, agent, visiteur : aucune lecture, aucune écriture, aucun détail dans l’erreur', () =>
    recette(async (q) => {
      for (const who of [OTHER_ADMIN, AGENT, VISITOR]) {
        await as(q, who);
        for (const [sql] of calls) {
          await assert.rejects(q(sql, [CASE.A]), (e: Error & { code?: string }) => {
            assert.equal(e.code, '42501', sql);
            assert.ok(!/Zone|Recette|PE02|E-[0-9A-F]{6}/.test(e.message), e.message);
            return true;
          });
        }
      }
      for (const who of [AGENT, VISITOR]) {
        await as(q, who);
        for (const f of ['web_protection_share(null)', 'web_protection_zone_options()', 'web_protection_services()', 'web_protection_identities()', `web_protection_board(null, null, null, null, null, 1)`]) {
          await assert.rejects(q(`select public.${f}`), /web_forbidden/, f);
        }
      }
      await as(q, OTHER_ADMIN);
      assert.deepEqual(totals(await board(q)), [0, 0, 0]);
      assert.equal((await board(q, { view: 'TOUS_CONFIRMES' })).total, 0);
    }));

  it('tables et fonctions internes fermées ; une permission retirée bloque l’action côté serveur', () =>
    recette(async (q) => {
      for (const t of ['protection_case_zones', 'protection_case_facts', 'protection_measures', 'protection_case_links', 'protection_services', 'protection_permissions']) {
        await assert.rejects(q(`select * from public.${t}`), /permission denied/, t);
      }
      for (const f of [`protection_cases_at('${COOP}', current_date)`, `protection_resolution_blockers('${CASE.E}')`, `protection_mask('{1}', 5)`]) {
        await assert.rejects(q(`select public.${f}`), /permission denied/, f);
      }
      const { version } = await detail(q, CASE.A!);
      await owner(q, `delete from public.protection_permissions where action = 'QUALIFIER' and role = 'RESPONSABLE_DURABILITE'`);
      await assert.rejects(q(`select public.web_protection_decide($1, $2, 'CONFIRME', $3, null)`, [CASE.A, version, WHY]), /not allowed for this role/);
      assert.equal((await detail(q, CASE.A!)).may.qualify, false);
    }));

  it('un responsable d’une autre coopérative ne peut pas être choisi ; un cas confirmé garde un responsable', () =>
    recette(async (q) => {
      const assign = async (who: string | null) => q(`select public.web_protection_assign($1, $2, $3, null)`, [CASE.C, (await detail(q, CASE.C!)).version, who]);
      await assert.rejects(assign(OTHER_ADMIN), /ne peut pas suivre/);
      await assert.rejects(assign(null), /toujours avoir un responsable/);
      await assign(REFERENT);
    }));
});

describe('Recette 8 : indisponible n’est pas zéro', () => {
  it('aucune enquête reçue : indisponible ; enquêtes reçues sans cas : zéro', () =>
    recette(async (q) => {
      const none = await board(q);
      assert.deepEqual([none.available, none.lastReceivedAt, none.zones], [false, null, []]);
      await q('reset role');
      await q(`insert into public.protection_submissions (key, cooperative_id, account_id, site_id, response_id, response_revision, template_key, template_version, rule_set_version, engine_version, payload)
               values ('rec-z', '${COOP}', '${AGENT}', 'rec-site', 'rec-z', 1, 'protection-enfant-travail', '6-draft', 'test', 'test', '{}')`);
      await as(q, DURA);
      const zero = await board(q);
      assert.deepEqual([zero.available, totals(zero)], [true, [0, 0, 0]]);
    }, []));

  it('rien de la recette ne reste dans la base', async () => {
    const [{ n }] = (await asOwner<{ n: number }>(`select count(*)::int as n from public.protection_cases where cooperative_id = '${COOP}'`)) as [{ n: number }];
    assert.equal(n, 0);
  });
});
