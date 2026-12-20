import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AccessDeniedError } from '../data/dataSource';
import { hasPortalAccess } from '../domain/types';
import { NO_PROTECTION_FILTERS } from '../domain/protection';
import { mayProtect, protectionOnly } from '../security/sensitiveKeys';
import { createDemoSource } from './demoSource';

describe('Accès au portail', () => {
  it('Administrateur, Responsable Durabilité et Référent protection ; personne d’autre', () => {
    for (const role of ['ADMIN', 'RESPONSABLE_DURABILITE', 'REFERENT_PROTECTION']) assert.equal(hasPortalAccess(role), true, role);
    for (const role of ['AGENT_TERRAIN', 'RESPONSABLE_SITE', 'AUDITEUR', null]) assert.equal(hasPortalAccess(role), false, String(role));
    assert.equal(mayProtect('admin'), true);
    assert.equal(protectionOnly('admin'), false);
    assert.equal(protectionOnly('durabilite'), true);
    assert.equal(mayProtect('agent'), false);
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

  it('Durabilité : seulement la protection de l’enfant', async () => {
    const source = createDemoSource();
    const s = await source.signIn('durabilite@demo.test', '');
    assert.equal(s.profile, 'durabilite');
    await assert.rejects(() => source.listSites(), AccessDeniedError);
    await assert.rejects(() => source.dashboard({ siteId: null, campaignId: null }), AccessDeniedError);
    await assert.rejects(() => source.devices(), AccessDeniedError);
    const queue = await source.protectionQueue(NO_PROTECTION_FILTERS);
    assert.ok(queue.length > 0);
    assert.equal(queue[0]!.priority, 'IMMEDIATE', 'le plus urgent en premier');
    assert.ok(!JSON.stringify(queue).includes('Awa'), 'pas de prénom dans la file');
  });
});
