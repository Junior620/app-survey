import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FieldStore } from './store';
import { classifyFailure, runFieldSync, type FieldTransport, type SubmitReply } from './sync';
import { fieldCase, memoryDb, visitData } from './testing';
import type { EntryContent, FieldCase, FieldEntry } from './types';

const NOW = '2026-12-28T10:00:00.000Z';
const clock = () => NOW;
const visit: EntryContent = { type: 'visit', itemId: 'f-1', data: visitData() };
const answer = (key: string): EntryContent => ({ type: 'fact', itemId: null, data: { key, value: 'NON', factOn: '2026-12-20', origin: 'ENFANT' } });
const measure: EntryContent = { type: 'measure', itemId: 'm-1', data: { status: 'REALISEE', effectiveOn: '2026-12-20' } };

/** A server that applies the rules of migration 032: one record per key, a version check, an owner. */
class FakeServer implements FieldTransport {
  cases = new Map<string, FieldCase>();
  received = new Map<string, number>();
  writes: string[] = [];
  /** What happens to the next answers: lost after the write, or no network at all. */
  loseAnswers = 0;
  offline = false;
  forgotten = false;
  failWith: unknown = null;
  constructor(...cases: FieldCase[]) {
    for (const c of cases) this.cases.set(c.id, c);
  }
  /** Someone else, on the portal. */
  change(id: string, over: Partial<FieldCase>) {
    const c = this.cases.get(id)!;
    this.cases.set(id, { ...c, ...over, version: c.version + 1 });
  }
  private stamp = (c: FieldCase) => JSON.stringify(c);
  async submit(e: FieldEntry): Promise<SubmitReply> {
    if (this.offline) throw new TypeError('Network request failed');
    if (this.failWith) throw this.failWith;
    if (this.forgotten) return { status: 'EFFACER' };
    const c = this.cases.get(e.caseId);
    const seen = this.received.get(e.key);
    const answerWith = (status: 'ENREGISTRE' | 'DEJA_RECU' | 'CONFLIT', version: number): SubmitReply => {
      const now = this.cases.get(e.caseId);
      return { status, version, stamp: now ? this.stamp(now) : null, content: now ?? null };
    };
    if (seen !== undefined) return answerWith('DEJA_RECU', seen);
    if (!c) return { status: 'PLUS_CONFIE' };
    if (c.version !== e.baseVersion) return answerWith('CONFLIT', c.version);
    this.writes.push(e.key);
    this.received.set(e.key, c.version + 1);
    this.cases.set(c.id, { ...c, version: c.version + 1 });
    if (this.loseAnswers > 0) {
      this.loseAnswers -= 1;
      throw new TypeError('Network request failed');
    }
    return answerWith('ENREGISTRE', c.version + 1);
  }
  async pull(known: Record<string, string>) {
    if (this.offline) throw new TypeError('Network request failed');
    if (this.failWith) throw this.failWith;
    if (this.forgotten) return { status: 'EFFACER' as const };
    return { status: 'OK' as const, cases: [...this.cases.values()].map((c) => ({ id: c.id, stamp: this.stamp(c), content: known[c.id] === this.stamp(c) ? null : c })) };
  }
}
const setup = async (...cases: FieldCase[]) => {
  const server = new FakeServer(...(cases.length ? cases : [fieldCase()]));
  const store = await FieldStore.open(memoryDb());
  const sync = () => runFieldSync(store, server, clock);
  assert.equal((await sync()).outcome, 'OK');
  let n = 0;
  const write = (content: EntryContent, over: { caseId?: string; readVersion?: number; key?: string; replaces?: string } = {}) =>
    store.save({ key: over.key ?? `cle-${(n += 1)}`, caseId: over.caseId ?? 'case-1', readVersion: over.readVersion ?? 3, content, replaces: over.replaces, now: NOW });
  return { server, store, sync, write };
};
const statuses = async (store: FieldStore) => (await store.entries()).map((e) => e.status);

describe('Dossiers sur le téléphone : téléchargement et réaffectation', () => {
  it('ne garde que ce que le serveur donne ; un dossier inchangé n’est pas renvoyé', async () => {
    const { server, store, sync } = await setup();
    assert.deepEqual((await store.cases()).map((c) => c.id), ['case-1']);
    const pull = server.pull.bind(server);
    let sent = -1;
    server.pull = async (known) => {
      const r = await pull(known);
      sent = r.status === 'OK' ? r.cases.filter((c) => c.content).length : -1;
      return r;
    };
    await sync();
    assert.equal(sent, 0);
    assert.equal((await store.cases()).length, 1);
  });

  it('un dossier réaffecté quitte le téléphone, sans trace dans le fichier', async () => {
    const db = memoryDb();
    const store = await FieldStore.open(db);
    const server = new FakeServer(fieldCase(), fieldCase({ id: 'case-2', childRef: 'PE-TEST-2' }));
    await runFieldSync(store, server, clock);
    server.cases.delete('case-1');
    await runFieldSync(store, server, clock);
    assert.deepEqual((await store.cases()).map((c) => c.id), ['case-2']);
    assert.equal(db.raw.prepare('PRAGMA secure_delete').get()!.secure_delete, 1, 'effacé aussi dans le fichier');
  });

  it('la saisie non envoyée d’un dossier réaffecté reste, marquée, et n’est jamais envoyée', async () => {
    const { server, store, sync, write } = await setup();
    assert.equal(await write(visit), 'OK');
    server.cases.delete('case-1');
    const report = await sync();
    assert.deepEqual([report.sent, report.refused], [0, 1]);
    assert.deepEqual(await store.cases(), []);
    assert.deepEqual(await statuses(store), ['PLUS_CONFIE']);
    await sync();
    assert.deepEqual(server.writes, []);
    // Given back: the person decides, nothing leaves by itself.
    server.cases.set('case-1', fieldCase({ version: 5 }));
    await sync();
    const [e] = await store.entries();
    assert.equal(e!.status, 'CONFLIT');
    assert.deepEqual(e!.changes, ['Ce dossier vous est de nouveau confié']);
    assert.deepEqual(server.writes, []);
    assert.equal(await store.discard(e!.key), true);
    assert.equal(await store.unsentCount(), 0);
  });
});

describe('Dossiers sur le téléphone : envoi répété', () => {
  it('réponse perdue : la même saisie est renvoyée et n’est comptée qu’une fois', async () => {
    const { server, store, sync, write } = await setup();
    await write(visit);
    server.loseAnswers = 2;
    assert.equal((await sync()).outcome, 'RESEAU');
    assert.deepEqual(await statuses(store), ['EN_ENVOI'], 'on ne sait pas encore : ni modifiable ni supprimable');
    const [e] = await store.entries();
    assert.equal(await store.discard(e!.key), false);
    assert.equal(await write(visit, { replaces: e!.key }), 'BUSY');
    const report = await sync();
    assert.deepEqual([report.outcome, report.sent], ['OK', 1]);
    assert.equal(server.writes.length, 1);
    assert.deepEqual(await store.entries(), []);
    assert.equal((await store.cases())[0]!.version, 4);
  });

  it('deux appuis sur « Enregistrer » donnent une seule saisie', async () => {
    const { store, write } = await setup();
    assert.deepEqual([await write(visit, { key: 'k' }), await write(visit, { key: 'k' })], ['OK', 'OK']);
    assert.equal(await store.unsentCount(), 1);
  });

  it('une seule saisie en attente par visite prévue, par question et par mesure', async () => {
    const { store, write } = await setup();
    for (const content of [visit, answer('blessure'), measure]) {
      assert.equal(await write(content), 'OK');
      assert.equal(await write(content), 'ALREADY');
    }
    assert.equal(await write({ ...visit, itemId: null } as EntryContent), 'OK', 'une visite non prévue peut s’ajouter');
    assert.equal(await store.unsentCount(), 4);
  });

  it('plusieurs saisies faites hors réseau sur un dossier partent dans l’ordre, sans faux conflit', async () => {
    const { server, store, sync, write } = await setup();
    server.offline = true;
    await write(answer('blessure'), { key: 'a' });
    await write(visit, { key: 'b' });
    await write(measure, { key: 'c' });
    assert.equal((await sync()).outcome, 'RESEAU');
    server.offline = false;
    server.loseAnswers = 1;
    await sync();
    const report = await sync();
    assert.deepEqual([report.outcome, report.conflicts], ['OK', 0]);
    assert.deepEqual(server.writes, ['a', 'b', 'c']);
    assert.equal((await store.cases())[0]!.version, 6);
  });

  it('formulaire resté ouvert pendant l’envoi d’une autre saisie : ce n’est pas un conflit', async () => {
    const { sync, write } = await setup();
    await write(answer('blessure'));
    await sync();
    assert.equal(await write(visit, { readVersion: 3 }), 'OK');
  });

  it('corriger une saisie en attente la remplace, à la même place', async () => {
    const { server, store, sync, write } = await setup();
    await write(visit, { key: 'a' });
    await write(answer('blessure'), { key: 'b' });
    assert.equal(await write({ ...visit, data: visitData({ finding: 'PERSISTE' }) } as EntryContent, { key: 'a2', replaces: 'a' }), 'OK');
    assert.deepEqual((await store.entries()).map((e) => e.key), ['a2', 'b']);
    await sync();
    assert.deepEqual(server.writes, ['a2', 'b']);
  });
});

describe('Dossiers sur le téléphone : conflit de version', () => {
  it('le dossier a changé : rien n’est écrit, la personne voit quoi, puis garde sa saisie', async () => {
    const { server, store, sync, write } = await setup();
    await write(visit, { key: 'a' });
    await write(answer('blessure'), { key: 'b' });
    server.change('case-1', { status: 'EN_SUIVI', facts: [{ key: 'danger_en_cours', value: 'OUI', factOn: '2026-12-27', origin: 'ADULTE' }] });
    const report = await sync();
    assert.deepEqual([report.conflicts, server.writes.length], [1, 0]);
    const [a, b] = await store.entries();
    assert.deepEqual([a!.status, b!.status], ['CONFLIT', 'CONFLIT'], 'toutes les saisies écrites sur l’ancienne version');
    assert.deepEqual(a!.changes, ['État du cas : en remédiation → en suivi', 'Réponse : Un danger est-il en cours, ou peut-il reprendre bientôt ? Oui']);
    await sync();
    assert.deepEqual(server.writes, [], 'jamais renvoyée sans décision');
    assert.equal(await store.keep('a', 3), 'CHANGED', 'il faut avoir lu la dernière version');
    assert.equal(await store.keep('a', 4), 'OK');
    await sync();
    assert.deepEqual(server.writes, ['a']);
    const [left] = await store.entries();
    assert.deepEqual([left!.key, left!.status], ['b', 'CONFLIT'], 'chaque saisie se décide à part');
    assert.ok(!left!.changes.some((c) => c.startsWith('Visite')), 'sa propre visite n’est pas annoncée comme un changement');
    assert.equal(await store.keep('b', 5), 'OK');
    assert.equal((await sync()).sent, 1);
    assert.equal(await store.unsentCount(), 0);
  });

  it('le téléchargement seul révèle aussi le conflit', async () => {
    const { server, store, write } = await setup();
    server.change('case-1', { zoneName: 'Zone B' });
    await store.applyPull([{ id: 'case-1', stamp: 'x', content: server.cases.get('case-1')! }], NOW);
    assert.equal(await write(visit, { readVersion: 3 }), 'CHANGED', 'formulaire ouvert sur l’ancienne version');
    assert.equal(await write(visit, { readVersion: 4 }), 'OK');
    server.change('case-1', {});
    await store.applyPull([{ id: 'case-1', stamp: 'y', content: server.cases.get('case-1')! }], NOW);
    const [e] = await store.entries();
    assert.equal(e!.status, 'CONFLIT');
    assert.match(e!.changes[0]!, /pas affichée sur le téléphone/);
  });

  it('un conflit sur un dossier ne bloque pas les autres', async () => {
    const { server, store, sync, write } = await setup(fieldCase(), fieldCase({ id: 'case-2' }));
    await write(visit, { key: 'a' });
    await write(visit, { key: 'b', caseId: 'case-2' });
    server.change('case-1', { zoneName: 'Zone B' });
    const report = await sync();
    assert.deepEqual([report.sent, report.conflicts], [1, 1]);
    assert.deepEqual(server.writes, ['b']);
    assert.deepEqual(await statuses(store), ['CONFLIT']);
  });
});

describe('Dossiers sur le téléphone : refus, session, appareil oublié', () => {
  it('un refus est montré avec sa raison et ne bloque pas la suite', async () => {
    const { server, store, sync, write } = await setup();
    await write(visit, { key: 'a' });
    const submit = server.submit.bind(server);
    server.submit = async (e) => {
      if (e.key === 'a') throw { code: '22023', message: 'web_invalid: Répondez à toutes les questions de la visite.' };
      return submit(e);
    };
    await write(answer('blessure'), { key: 'b' });
    assert.deepEqual([(await sync()).refused, server.writes], [1, ['b']]);
    const [e] = await store.entries();
    assert.deepEqual([e!.status, e!.message], ['REFUSE', 'Répondez à toutes les questions de la visite.']);
  });

  it('session expirée : la saisie reste modifiable ; appareil oublié ou rôle retiré : le téléphone doit effacer', async () => {
    const { server, store, sync, write } = await setup();
    await write(visit);
    server.failWith = { code: 'PGRST301', message: 'JWT expired' };
    assert.equal((await sync()).outcome, 'SESSION');
    assert.deepEqual(await statuses(store), ['A_ENVOYER']);
    server.failWith = { code: '42501', message: 'web_forbidden: reserved to child protection staff' };
    assert.equal((await sync()).outcome, 'ROLE_RETIRE');
    server.failWith = null;
    server.forgotten = true;
    assert.equal((await sync()).outcome, 'EFFACER');
  });

  it('lit les erreurs du serveur sans jamais confondre une session expirée et un rôle retiré', () => {
    const kind = (code: string, message: string) => classifyFailure({ code, message }).kind;
    assert.equal(kind('42501', 'permission denied for function web_protection_field_pull'), 'SESSION');
    assert.equal(kind('PGRST202', 'Could not find the function'), 'INDISPONIBLE');
    assert.equal(kind('22007', 'invalid input syntax for type date'), 'REFUSE');
    assert.equal(kind('57014', 'canceling statement due to statement timeout'), 'RESEAU');
    assert.equal(classifyFailure(new TypeError('Network request failed')).kind, 'RESEAU');
    assert.equal(kind('42501', 'web_forbidden: unknown measure'), 'REFUSE');
  });
});
