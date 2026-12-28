/**
 * Work on the assigned cases from the phone (migration 032), on the LOCAL test database. The code of
 * the phone itself (apps/mobile/src/protectionCases) talks to the real functions here: same sending,
 * same rules, same conflict. FICTIONAL case, rolled back after each test.
 *   npm run test:rls
 */
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { asOwner, asUser, prepareDatabase, type AsUser } from './db';
import { entryError } from '../../mobile/src/protectionCases/entryRules';
import { FieldStore } from '../../mobile/src/protectionCases/store';
import { classifyFailure, runFieldSync, type FieldTransport, type PullReply, type SubmitReply } from '../../mobile/src/protectionCases/sync';
import { memoryDb, visitData } from '../../mobile/src/protectionCases/testing';
import type { EntryContent, FieldCase, FieldEntry } from '../../mobile/src/protectionCases/types';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const uid = (n: string) => `00000000-0000-4000-8000-0000000000${n}`;
const ADMIN = uid('d1');
const DURA = uid('d2');
const REFERENT = uid('d3');
const AGENT = uid('d4');
const VISITOR = uid('d5');
const OTHER = uid('d6');
const READER = uid('d7');
const COOP = 'coop-terrain';
const CASE = '00000000-0000-4000-9000-0000000000a1';
const CASE2 = '00000000-0000-4000-9000-0000000000a2';
const MEASURE = '00000000-0000-4000-9000-0000000000b1';
const PLANNED = '00000000-0000-4000-9000-0000000000c1';
const PHONE = 'bbbbbbbb-0000-4000-8000-000000000001';
const PHONE2 = 'bbbbbbbb-0000-4000-8000-000000000002';
const key = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, '0')}`;
const day = (ago: number) => new Date(Date.now() + 3_600_000 - ago * 86_400_000).toISOString().slice(0, 10);
/** Seconds, as in the « amr » claim of a real session. */
const HOUR_AGO = Math.floor(Date.now() / 1000) - 3600;

const as = async (q: AsUser, who: string, signedInAt: number | null = HOUR_AGO) => {
  await q('reset role');
  await q(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [
    who, JSON.stringify({ sub: who, role: 'authenticated', ...(signedInAt === null ? {} : { amr: [{ method: 'password', timestamp: signedInAt }] }) }),
  ]);
  await q('set local role authenticated');
};
/** As the owner of the database, then back to the same signed-in account. */
const owner = async <T = Json>(q: AsUser, sql: string, params?: unknown[]) => {
  const [s] = await q<{ sub: string; claims: string }>(`select current_setting('request.jwt.claim.sub') as sub, current_setting('request.jwt.claims') as claims`);
  await q('reset role');
  try {
    return await q<T>(sql, params);
  } finally {
    await q(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [s!.sub, s!.claims]);
    await q('set local role authenticated');
  }
};

async function seed(q: AsUser) {
  await q('reset role');
  for (const [who, role, coop] of [[ADMIN, 'ADMIN', COOP], [DURA, 'RESPONSABLE_DURABILITE', COOP], [REFERENT, 'REFERENT_PROTECTION', COOP], [AGENT, 'AGENT_TERRAIN', COOP], [VISITOR, 'AUDITEUR', COOP], [OTHER, 'RESPONSABLE_DURABILITE', 'coop-voisine'], [READER, 'UTILISATEUR', COOP]]) {
    await q(`insert into auth.users (id, email, aud, role) values ($1::uuid, $1::text || '@terrain.test', 'authenticated', 'authenticated')`, [who]);
    await q(`alter table public.profiles disable trigger guard_profile_update`);
    await q(`insert into public.profiles (id, email, full_name, role, cooperative_id) values ($1::uuid, $1::text || '@terrain.test', 'Compte ' || $2, $2, $3)
             on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, cooperative_id = excluded.cooperative_id`, [who, role, coop]);
    await q(`alter table public.profiles enable trigger guard_profile_update`);
  }
  await q(`set local session_replication_role = replica`).catch(() => undefined);
  await q(`insert into public.sites (id, account_id, code, name, locality, cooperative_id, status) values ('ter-site', '${ADMIN}', 'TS', 'Site Terrain', '', '${COOP}', 'active')`);
  await q(`insert into public.planteurs (id, account_id, cooperative_id, code, nom, prenoms, payload) values ('ter-pl', '${AGENT}', '${COOP}', 'PL-TER', 'NOM', 'Fictif', '{"phone":"600000000","cni":"CNI-SECRET","latitude":4.05}')`);
  await q(`insert into public.survey_responses_remote (id, account_id, cooperative_id, target_id, template_key, template_version, payload) values ('ter-hh', '${AGENT}', '${COOP}', 'ter-pl', 'menage-fictif', '1', $1)`, [
    JSON.stringify({ meta: { gps: { latitude: 4.05, longitude: 9.7 }, rosters: { hh_roster: [
      { rowId: 'm1', sourceValue: 'Prénom fictif', answers: { sex: { value: '02' }, age: { value: 12 }, secret: { value: 'Récit très détaillé' } } },
      { rowId: 'm2', sourceValue: 'Un autre enfant', answers: { age: { value: 9 } } },
    ] } } }),
  ]);
  await q(`set local session_replication_role = origin`).catch(() => undefined);
  for (const [id, member] of [[CASE, 'm1'], [CASE2, 'm2']]) {
    await q(
      `insert into public.protection_cases (id, child_key, cooperative_id, site_id, household_response_id, member_row_id, status, priority, assignee, identified_on, confirmed_at, confirmed_by, qualification_reason)
       values ($1, $1, '${COOP}', 'ter-site', 'ter-hh', $2, 'EN_REMEDIATION', 'ELEVEE', $3, $4, now() - interval '30 days', '${REFERENT}', 'Récit de la décision')`,
      [id, member, id === CASE ? DURA : REFERENT, day(60)]
    );
  }
  await q(`insert into public.protection_measures (id, case_id, cooperative_id, code, title, policy_version, essential, status, due_on, cost_estimated) values ('${MEASURE}', '${CASE}', '${COOP}', 'T01', 'Mesure fictive', 'test', true, 'EN_COURS', $1, 5000)`, [day(-10)]);
  await q(`insert into public.protection_followups (id, case_id, cooperative_id, kind, planned_on, note, created_by) values ('${PLANNED}', '${CASE}', '${COOP}', 'VISITE', $1, 'Note secrète de visite', '${DURA}')`, [day(2)]);
  await q(`insert into public.protection_case_facts (case_id, cooperative_id, key, value, fact_on, origin, note) values ('${CASE}', '${COOP}', 'materiel_manquant', 'OUI', $1, 'ADULTE', 'Note secrète de réponse')`, [day(5)]);
  await as(q, DURA);
}
const terrain = (fn: (q: AsUser) => Promise<void>) => asUser(ADMIN, async (q) => { await seed(q); await fn(q); });

const pull = async (q: AsUser, known: Json = {}, phone = PHONE) => (await q<{ v: Json }>(`select public.web_protection_field_pull($1, $2::jsonb) as v`, [phone, JSON.stringify(known)]))[0]!.v;
type Sent = { key?: string; case?: string; version?: number; type?: string; item?: string | null; data?: Json; phone?: string };
const submit = async (q: AsUser, s: Sent = {}) =>
  (await q<{ v: Json }>(`select public.web_protection_field_submit($1, $2, $3, $4, $5, $6, $7::jsonb, $8) as v`, [
    s.phone ?? PHONE, s.key ?? key(1), s.case ?? CASE, s.version ?? 1, s.type ?? 'visit', s.item === undefined ? PLANNED : s.item, JSON.stringify(s.data ?? visitData({ doneOn: day(1) })), new Date().toISOString(),
  ]))[0]!.v;
const FACT = { key: 'blessure', value: 'NON', factOn: day(1), origin: 'ENFANT' };
/** Any change made meanwhile on the portal. */
const portalChange = async (q: AsUser, note = 'x') => {
  const [c] = await owner<{ version: number }>(q, `select version from public.protection_cases where id = '${CASE}'`);
  await q(`select public.web_protection_zone_set('${CASE}', $1, 'site:ter-site', $2)`, [c!.version, note]);
};
const counts = async (q: AsUser) =>
  (await owner<Json>(q, `select (select count(*)::int from public.protection_followups where case_id = '${CASE}' and done_on is not null) as visits,
     (select count(*)::int from public.protection_case_facts where case_id = '${CASE}') as facts, (select count(*)::int from public.protection_field_receipts) as receipts,
     (select version from public.protection_cases where id = '${CASE}') as version`))[0]!;
const denied = (code: string, text: RegExp) => (e: { code?: string; message?: string }) => e.code === code && text.test(e.message ?? '');

before(() => prepareDatabase());

describe('Téléphone : seulement les dossiers confiés à la personne', () => {
  it('chacun reçoit les siens ; un compte d’une autre coopérative ou sans rôle de suivi ne reçoit rien', () =>
    terrain(async (q) => {
      assert.deepEqual((await pull(q)).cases.map((c: Json) => c.id), [CASE]);
      await as(q, REFERENT);
      assert.deepEqual((await pull(q)).cases.map((c: Json) => c.id), [CASE2]);
      await as(q, ADMIN);
      assert.deepEqual((await pull(q)).cases, [], 'même un administrateur : seulement s’il en est chargé');
      await as(q, OTHER);
      assert.deepEqual((await pull(q)).cases, []);
      // « Utilisateur » reads the portal; even a case left in its name opens nothing here.
      await owner(q, `update public.protection_cases set assignee = '${READER}' where id = '${CASE}'`);
      for (const who of [AGENT, VISITOR, READER]) {
        await as(q, who);
        await assert.rejects(pull(q), denied('42501', /reserved to child protection staff/));
        await assert.rejects(submit(q), denied('42501', /reserved to child protection staff/));
      }
    }));

  it('le contenu est réduit au nécessaire : ni position, ni téléphone, ni pièce d’identité, ni note, ni récit, ni coût', () =>
    terrain(async (q) => {
      const [c] = (await pull(q)).cases;
      assert.deepEqual(Object.keys(c.content).sort(), [
        'ageAtHouseholdVisit', 'category', 'childRef', 'cycle', 'cycleStartedOn', 'dueOn', 'facts', 'firstName', 'followupState', 'followups', 'householdSignals', 'id', 'identifiedOn', 'late', 'may', 'measures',
        'motifs', 'nextDue', 'planterCode', 'planterName', 'priority', 'restricted', 'secteurName', 'sex', 'siteName', 'status', 'urgent', 'version', 'zoneName',
      ]);
      assert.deepEqual([c.content.firstName, c.content.ageAtHouseholdVisit, c.content.planterCode], ['Prénom fictif', 12, 'PL-TER']);
      assert.doesNotMatch(JSON.stringify(c), /secr[eè]t|récit|600000000|CNI|4\.05|9\.7|5000|Un autre enfant/i);
    }));

  it('un dossier résolu, réuni à un autre ou réaffecté sort de la liste ; un dossier restreint reste à la personne chargée', () =>
    terrain(async (q) => {
      await owner(q, `update public.protection_cases set restricted = true where id = '${CASE}'`);
      assert.equal((await pull(q)).cases.length, 1);
      for (const change of [`status = 'RESOLU'`, `merged_into = '${CASE2}'`, `assignee = '${REFERENT}'`, `assignee = null`]) {
        await owner(q, `update public.protection_cases set ${change} where id = '${CASE}'`);
        assert.deepEqual((await pull(q)).cases, [], change);
        await owner(q, `update public.protection_cases set status = 'EN_REMEDIATION', merged_into = null, assignee = '${DURA}' where id = '${CASE}'`);
        assert.equal((await pull(q)).cases.length, 1);
      }
    }));

  it('un dossier inchangé revient sans contenu, et le journal ne note que les vrais téléchargements', () =>
    terrain(async (q) => {
      const downloads = async () => (await owner<Json>(q, `select entity_id, detail::text as detail from public.web_access_log where action = 'protection_case_downloaded'`));
      const [c] = (await pull(q)).cases;
      const again = (await pull(q, { [CASE]: c.stamp })).cases[0];
      assert.deepEqual([again.id, again.content], [CASE, null]);
      assert.deepEqual(await downloads(), [{ entity_id: CASE, detail: '{}' }], 'ni prénom ni contenu dans le journal');
      await portalChange(q);
      assert.equal((await pull(q, { [CASE]: c.stamp })).cases[0].content.version, 2);
    }));

  it('les tables et les fonctions internes sont fermées à tous les comptes', () =>
    terrain(async (q) => {
      for (const sql of [
        'select * from public.protection_field_receipts', 'select * from public.protection_device_erasures',
        `select * from public.protection_field_cases('${COOP}', '${DURA}', null)`, `select public.protection_device_blocked('${PHONE}')`,
      ]) await assert.rejects(q(sql), denied('42501', /permission denied/), sql);
      const [open] = await asOwner<{ n: number }>(`select count(*)::int as n from information_schema.routine_privileges where routine_name like '%protection_field%' and grantee in ('anon', 'PUBLIC')`);
      assert.equal(open!.n, 0);
    }));
});

describe('Téléphone : envoyer deux fois n’enregistre qu’une fois', () => {
  it('même clé : une seule visite, une seule version, même après d’autres changements', () =>
    terrain(async (q) => {
      const first = await submit(q);
      assert.deepEqual([first.status, first.version, first.content.version], ['ENREGISTRE', 2, 2]);
      assert.deepEqual(await counts(q), { visits: 1, facts: 1, receipts: 1, version: 2 });
      const second = await submit(q);
      assert.deepEqual([second.status, second.version], ['DEJA_RECU', 2]);
      await portalChange(q);
      const third = await submit(q);
      assert.deepEqual([third.status, third.version, third.content.version], ['DEJA_RECU', 2, 3]);
      assert.deepEqual(await counts(q), { visits: 1, facts: 1, receipts: 1, version: 3 });
    }));

  it('la même clé ne sert ni à un autre contenu ni à un autre compte', () =>
    terrain(async (q) => {
      await submit(q);
      await assert.rejects(submit(q, { data: visitData({ doneOn: day(2) }) }), denied('22023', /autre contenu/));
      await owner(q, `update public.protection_cases set assignee = '${REFERENT}' where id = '${CASE}'`);
      assert.deepEqual((await submit(q)).content, null, 'reçue avant la réaffectation : confirmée, sans rendre le dossier');
      await as(q, REFERENT);
      await assert.rejects(submit(q), denied('42501', /unknown entry/));
    }));

  it('l’accusé garde une empreinte, jamais le contenu', () =>
    terrain(async (q) => {
      await submit(q, { data: { ...visitData({ doneOn: day(1) }), note: 'Phrase confidentielle' } });
      const [r] = await owner<Json>(q, `select r.*, (select string_agg(detail::text, ' ') from public.web_access_log where cooperative_id = '${COOP}') as log from public.protection_field_receipts r`);
      assert.doesNotMatch(JSON.stringify(r), /confidentielle|Prénom/);
      assert.match(r!.content_hash, /^[0-9a-f]{32}$/);
    }));
});

describe('Téléphone : conflit, réaffectation, limites', () => {
  it('le dossier a changé : rien n’est écrit, la nouvelle version est rendue', () =>
    terrain(async (q) => {
      await portalChange(q);
      const before = await counts(q);
      for (const s of [{}, { type: 'fact', item: null, data: FACT }, { type: 'measure', item: MEASURE, data: { status: 'REALISEE', effectiveOn: day(1) } }]) {
        const r = await submit(q, s);
        assert.deepEqual([r.status, r.version, r.content.version, r.content.zoneName], ['CONFLIT', 2, 2, 'Site Terrain']);
      }
      assert.deepEqual(await counts(q), before);
      assert.equal((await submit(q, { version: 2 })).status, 'ENREGISTRE', 'après lecture de la nouvelle version');
    }));

  it('dossier réaffecté ou sorti du suivi : rien n’est écrit, rien n’est montré', () =>
    terrain(async (q) => {
      for (const change of [`assignee = '${REFERENT}'`, `status = 'RESOLU'`]) {
        await owner(q, `update public.protection_cases set assignee = '${DURA}', status = 'EN_REMEDIATION' where id = '${CASE}'`);
        await owner(q, `update public.protection_cases set ${change} where id = '${CASE}'`);
        assert.deepEqual(await submit(q), { status: 'PLUS_CONFIE' });
      }
      assert.deepEqual(await submit(q, { case: CASE2 }), { status: 'PLUS_CONFIE' });
      assert.equal((await counts(q)).receipts, 0);
    }));

  it('le téléphone ne peut ni décider, ni assigner, ni ajouter une mesure', () =>
    terrain(async (q) => {
      for (const type of ['decide', 'assign', 'details', 'link', '']) await assert.rejects(submit(q, { type, item: null, data: { status: 'RESOLU' } }), denied('22023', /incomplète/));
      await assert.rejects(submit(q, { type: 'measure', item: null, data: { code: 'P01', title: 'Mesure ajoutée', status: 'PLANIFIEE' } }), denied('22023', /incomplète/));
      assert.equal((await owner<Json>(q, `select status from public.protection_cases where id = '${CASE}'`))[0]!.status, 'EN_REMEDIATION');
    }));

  it('une réponse grave restreint le dossier tout de suite, la personne chargée continue', () =>
    terrain(async (q) => {
      const r = await submit(q, { type: 'fact', item: null, data: { ...FACT, key: 'contrainte', value: 'OUI' } });
      assert.deepEqual([r.status, r.content.restricted], ['ENREGISTRE', true]);
    }));

  it('mêmes refus sur le téléphone et sur le serveur', async () => {
    const visit = (over: Parameters<typeof visitData>[0]): EntryContent => ({ type: 'visit', itemId: null, data: visitData({ doneOn: day(1), ...over }) });
    const measure = (data: Json) => ({ type: 'measure', itemId: MEASURE, data }) as EntryContent;
    const fact = (over: Json) => ({ type: 'fact', itemId: null, data: { ...FACT, ...over } }) as EntryContent;
    const entries: EntryContent[] = [
      visit({}), visit({ doneOn: day(-1) }), visit({ doneOn: day(90) }), visit({ dangerNow: undefined }), visit({ finding: undefined }), visit({ childInterviewed: false }), visit({ inPerson: false }), visit({ workElsewhere: true }),
      visit({ childInterviewed: false, finding: 'INDETERMINE' }), visit({ kind: 'SECURITE', finding: 'PERSISTE', dangerNow: true }), visit({ kind: 'ORIENTATION' }), visit({ kind: 'ORIENTATION', doneOn: day(90) }),
      fact({}), fact({ factOn: day(-1) }), fact({ origin: undefined }), fact({ value: undefined }), fact({ value: 'INCONNU' }),
      measure({ status: 'EN_COURS' }), measure({ status: 'PLANIFIEE' }), measure({ status: 'VERIFIEE' }), measure({ status: 'REALISEE' }), measure({ status: 'REALISEE', effectiveOn: day(-1) }), measure({ status: 'REALISEE', effectiveOn: day(0) }),
      measure({ status: 'EN_COURS', effectiveOn: day(-1) }), measure({ status: 'BLOQUEE' }), measure({ status: 'BLOQUEE', blockReason: 'trop court' }), measure({ status: 'BLOQUEE', blockReason: '   court   ' }),
      measure({ status: 'ECARTEE', setAsideReason: 'La famille a déménagé' }), measure({ status: 'ECARTEE', setAsideReason: 'La famille a déménagé', replacement: 'Suivi par un autre service' }),
    ];
    let accepted = 0;
    // Each one on a fresh case: an accepted entry would change the next answer.
    for (const e of entries) {
      await terrain(async (q) => {
        const c = (await pull(q)).cases[0].content as FieldCase;
        const refused = await submit(q, { type: e.type, item: e.itemId, data: e.data }).then(() => null, (error) => classifyFailure(error));
        const phone = entryError(e, c, day(0));
        assert.equal(phone === null, refused === null, `${JSON.stringify(e)} — téléphone : ${phone} ; serveur : ${JSON.stringify(refused)}`);
        if (refused) assert.equal(refused.kind, 'REFUSE');
        else accepted += 1;
      });
    }
    assert.ok(accepted > 5 && accepted < entries.length - 5, `${accepted} acceptées`);
  });
});

describe('Téléphone oublié', () => {
  const forget = async (q: AsUser) => {
    await as(q, ADMIN);
    await q(`select public.web_device_forget($1)`, [PHONE]);
  };
  const known = (q: AsUser, phone = PHONE) => q(`select public.device_report($1, '{"platform":"android"}'::jsonb, false)`, [phone]);

  it('l’ordre d’effacer tient, même si le téléphone se signale encore ; seule une nouvelle connexion le lève', () =>
    terrain(async (q) => {
      await known(q);
      await known(q, PHONE2);
      assert.equal((await pull(q)).status, 'OK');
      await forget(q);
      await as(q, DURA);
      await known(q);
      assert.deepEqual(await pull(q), { status: 'EFFACER' });
      assert.deepEqual(await submit(q), { status: 'EFFACER' }, 'une saisie non plus');
      assert.equal((await counts(q)).receipts, 0);
      assert.equal((await pull(q, {}, PHONE2)).status, 'OK', 'un autre téléphone n’est pas touché');
      await as(q, DURA, null);
      assert.deepEqual(await pull(q), { status: 'EFFACER' }, 'date de connexion inconnue : le téléphone reste bloqué');
      await as(q, DURA, Math.floor(Date.now() / 1000) + 5);
      assert.equal((await pull(q)).status, 'OK');
    }));

  it('un identifiant d’appareil illisible est refusé', () =>
    terrain(async (q) => {
      for (const phone of ['', 'x', `a'; drop`]) await assert.rejects(pull(q, {}, phone), denied('22023', /Appareil inconnu/));
    }));
});

describe('Le code du téléphone avec le vrai serveur', () => {
  const phoneOf = async (q: AsUser) => {
    const store = await FieldStore.open(memoryDb());
    let lose = 0;
    const transport: FieldTransport = {
      submit: async (e: FieldEntry) => {
        const reply = (await submit(q, { key: e.key, case: e.caseId, version: e.baseVersion, type: e.type, item: e.itemId, data: e.data })) as SubmitReply;
        if (lose > 0) {
          lose -= 1;
          throw new TypeError('Network request failed');
        }
        return reply;
      },
      pull: async (stamps) => (await pull(q, stamps)) as PullReply,
    };
    const sync = () => runFieldSync(store, transport, () => new Date().toISOString());
    const write = async (n: number, content: EntryContent) => {
      const c = (await store.cases())[0]!;
      assert.equal(entryError(content, c, day(0)), null);
      return store.save({ key: key(n), caseId: CASE, readVersion: c.version, content, now: new Date().toISOString() });
    };
    return { store, sync, write, loseAnswer: () => (lose = 1) };
  };
  const visit: EntryContent = { type: 'visit', itemId: PLANNED, data: visitData({ doneOn: day(1) }) };

  it('hors réseau : une visite, une réponse et une mesure, puis une réponse perdue : chacune enregistrée une fois', () =>
    terrain(async (q) => {
      const p = await phoneOf(q);
      await p.sync();
      await p.write(1, visit);
      await p.write(2, { type: 'fact', itemId: null, data: { ...FACT, value: 'NON', origin: 'ENFANT' } });
      await p.write(3, { type: 'measure', itemId: MEASURE, data: { status: 'REALISEE', effectiveOn: day(1) } });
      p.loseAnswer();
      assert.equal((await p.sync()).outcome, 'RESEAU');
      assert.deepEqual(await p.sync(), { outcome: 'OK', sent: 3, conflicts: 0, refused: 0 });
      assert.deepEqual(await counts(q), { visits: 1, facts: 2, receipts: 3, version: 4 });
      const [c] = await p.store.cases();
      assert.deepEqual([c!.version, c!.measures[0]!.status, c!.followups[0]!.doneOn], [4, 'REALISEE', day(1)]);
      assert.equal(await p.store.unsentCount(), 0);
    }));

  it('conflit montré puis tranché par la personne ; réaffectation : le dossier quitte le téléphone', () =>
    terrain(async (q) => {
      const p = await phoneOf(q);
      await p.sync();
      await p.write(1, visit);
      await portalChange(q);
      assert.equal((await p.sync()).conflicts, 1);
      const [e] = await p.store.entries();
      assert.deepEqual([e!.status, e!.changes], ['CONFLIT', ['Zone des faits : Site Terrain']]);
      assert.equal((await counts(q)).visits, 0);
      assert.equal(await p.store.keep(e!.key, 2), 'OK');
      assert.equal((await p.sync()).sent, 1);
      assert.equal((await counts(q)).visits, 1);

      await p.write(2, { type: 'fact', itemId: null, data: { ...FACT, value: 'NON', origin: 'ENFANT' } });
      await owner(q, `update public.protection_cases set assignee = '${REFERENT}' where id = '${CASE}'`);
      await p.sync();
      assert.deepEqual(await p.store.cases(), []);
      assert.deepEqual((await p.store.entries()).map((x) => x.status), ['PLUS_CONFIE']);
      assert.equal((await counts(q)).facts, 1);
    }));
});
