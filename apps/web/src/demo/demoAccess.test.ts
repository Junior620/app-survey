import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AccessDeniedError } from '../data/dataSource';
import { hasPortalAccess } from '../domain/types';
import { readBoardQuery } from '../domain/protection';
import { portalProfileOf } from '../domain/types';
import { mayAdminister, mayExport, mayProtect, mayReadField, mayReadProtection, mayReadSurveysAndAccounts, protectionOnly } from '../security/sensitiveKeys';
import { loadFieldPlanterRows, loadPlanterRows } from '../data/planterRows';
import { createDemoSource } from './demoSource';

describe('Accès au portail', () => {
  it('Administrateur, Durabilité et traçabilité, Référent protection, Utilisateur ; personne d’autre', () => {
    for (const role of ['ADMIN', 'RESPONSABLE_DURABILITE', 'REFERENT_PROTECTION', 'UTILISATEUR']) assert.equal(hasPortalAccess(role), true, role);
    for (const role of ['AGENT_TERRAIN', 'RESPONSABLE_SITE', 'AUDITEUR', null]) assert.equal(hasPortalAccess(role), false, String(role));
    assert.equal(mayProtect('admin'), true);
    assert.equal(protectionOnly('admin'), false);
    assert.equal(mayProtect('agent'), false);
  });

  it('Durabilité et traçabilité lit planteurs et parcelles ; le Référent protection, non', () => {
    const dura = portalProfileOf('RESPONSABLE_DURABILITE')!;
    const referent = portalProfileOf('REFERENT_PROTECTION')!;
    assert.deepEqual([mayProtect(dura), mayReadField(dura), mayAdminister(dura), protectionOnly(dura)], [true, true, false, false]);
    assert.deepEqual([mayProtect(referent), mayReadField(referent), mayAdminister(referent), protectionOnly(referent)], [true, false, false, true]);
    for (const p of ['agent', 'auditeur'] as const) assert.equal(mayReadField(p), false);
  });

  it('Utilisateur : voit enquêtes, protection et comptes ; ne modifie ni ne télécharge rien', async () => {
    const reader = portalProfileOf('UTILISATEUR')!;
    assert.deepEqual([mayReadField(reader), mayProtect(reader), mayAdminister(reader), mayExport(reader), protectionOnly(reader)], [true, false, false, false, false]);
    assert.deepEqual([mayReadProtection(reader), mayReadSurveysAndAccounts(reader)], [true, true]);
    for (const p of ['agent', 'auditeur'] as const) assert.deepEqual([mayReadProtection(p), mayReadSurveysAndAccounts(p)], [false, false]);
    assert.equal(mayReadSurveysAndAccounts('durabilite'), false);
    const source = createDemoSource();
    const s = await source.signIn('utilisateur@demo.test', '');
    assert.equal(s.profile, 'utilisateur');
    const scope = { siteId: null, campaignId: 'camp-2026' };
    assert.ok((await loadFieldPlanterRows(source, scope)).length > 0);
    assert.ok((await source.parcelMap(null, false)).length > 0);
    const everything = { status: 'toutes', questionnaire: null, olderThanDays: null } as const;
    const surveys = await source.responses(scope, everything, 0, 20);
    assert.ok(surveys.total > 0);
    assert.deepEqual((await source.responseDetail(surveys.rows[0]!.id)).maskedCategories, []);
    const users = await source.listUsers();
    assert.ok(users.length > 0);
    assert.ok((await source.protectionIdentities()).length > 0);
    const board = await source.protectionBoard(readBoardQuery(new URLSearchParams('vue=A_CONFIRMER')));
    const c = await source.protectionCase(board.items[0]!.id);
    assert.deepEqual(c.may, { qualify: false, support: false, close: false });
    const first = users[0]!;
    for (const call of [
      () => source.protectionSave(c.id, c.version, { type: 'zone', zoneKey: null, other: '' }),
      () => source.protectionResolveIdentity('x', 'Une note assez longue'),
      () => source.saveUser(first.id, { fullName: 'X', role: 'ADMIN', region: '', siteIds: [] }),
      () => source.setUserPassword(first.id, 'motdepasse'),
      () => source.dashboard(scope),
      () => source.exportResponses(scope, everything),
      () => source.listCampaigns(),
      () => source.mappingSettings(),
    ]) await assert.rejects(async () => call(), AccessDeniedError);
  });

  it('l’administrateur peut donner le rôle Utilisateur', async () => {
    const source = createDemoSource();
    await source.signIn('admin@demo.test', '');
    const user = (await source.listUsers()).find((u) => u.email === 'auditeur@demo.test')!;
    assert.equal((await source.saveUser(user.id, { fullName: user.fullName, role: 'UTILISATEUR', region: '', siteIds: [] })).role, 'UTILISATEUR');
  });

  it('la démonstration refuse l’agent et l’auditeur', async () => {
    const source = createDemoSource();
    for (const email of ['agent.nord@demo.test', 'auditeur@demo.test']) {
      await assert.rejects(() => source.signIn(email, ''), (e: unknown) => e instanceof AccessDeniedError && /réservé aux administrateurs/.test((e as Error).message));
    }
    assert.equal(await source.currentSession(), null);
    const admin = await source.signIn('admin@demo.test', '');
    assert.equal(admin.profile, 'admin');
  });

  it('Durabilité et traçabilité : ni enquêtes, ni export, ni administration', async () => {
    const source = createDemoSource();
    const s = await source.signIn('durabilite@demo.test', '');
    assert.equal(s.profile, 'durabilite');
    await assert.rejects(() => source.listSites(), AccessDeniedError);
    await assert.rejects(() => source.dashboard({ siteId: null, campaignId: null }), AccessDeniedError);
    await assert.rejects(() => source.devices(), AccessDeniedError);
    const everything = { status: 'toutes', questionnaire: null, olderThanDays: null } as const;
    await assert.rejects(() => source.responses({ siteId: null, campaignId: null }, everything, 0, 20), AccessDeniedError);
    await assert.rejects(() => source.exportResponses({ siteId: null, campaignId: null }, everything), AccessDeniedError);
    await assert.rejects(() => source.targetCandidates('camp-2026', 'site-nord'), AccessDeniedError);
    await assert.rejects(() => source.listUsers(), AccessDeniedError);
    await assert.rejects(() => source.mappingSettings(), AccessDeniedError);
    await assert.rejects(() => source.saveMappingSettings({}), AccessDeniedError);
    const { items } = await source.protectionBoard(readBoardQuery(new URLSearchParams('vue=A_CONFIRMER')));
    assert.ok(items.length > 0);
    assert.equal(items[0]!.urgent, true, 'le plus urgent en premier');
    assert.ok(!JSON.stringify(items).includes('Awa'), 'pas de prénom dans la liste');
  });

  it('Durabilité et traçabilité : mêmes planteurs et mêmes parcelles que l’administrateur, sans enquête à ouvrir', async () => {
    const admin = createDemoSource();
    await admin.signIn('admin@demo.test', '');
    const dura = createDemoSource();
    await dura.signIn('durabilite@demo.test', '');
    const { sites, campaigns } = await dura.fieldScope();
    assert.deepEqual(sites, await admin.listSites());
    assert.deepEqual(campaigns, await admin.listCampaigns());
    for (const siteId of [null, 'site-nord', 'site-sud']) {
      const scope = { siteId, campaignId: 'camp-2026' };
      const chosen = sites.filter((s) => !siteId || s.id === siteId);
      const mine = await loadFieldPlanterRows(dura, scope);
      const theirs = await loadPlanterRows(admin, chosen, scope);
      assert.ok(mine.length > 0);
      assert.deepEqual(mine, theirs.map((r) => ({ ...r, openResponseId: null })));
      assert.deepEqual(await dura.parcelMap(siteId, true), await admin.parcelMap(siteId, true));
    }
    await assert.rejects(() => dura.parcelMap('site-autre', true), AccessDeniedError);
    await assert.rejects(() => dura.planters({ siteId: 'site-autre', campaignId: null }), AccessDeniedError);
  });
});
