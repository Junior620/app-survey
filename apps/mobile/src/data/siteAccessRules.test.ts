import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { canActOnSite } from './siteAccessRules';

describe('actions limitées au site affecté', () => {
  it('lets an agent act on an assigned site only', () => {
    const assignedSiteIds = ['A'];
    assert.equal(canActOnSite({ role: 'AGENT_TERRAIN', siteId: 'A', assignedSiteIds }), true);
    assert.equal(canActOnSite({ role: 'AGENT_TERRAIN', siteId: 'B', assignedSiteIds }), false);
    assert.equal(canActOnSite({ role: 'RESPONSABLE_SITE', siteId: 'B', assignedSiteIds }), false);
  });

  it('keeps the cooperative-wide roles free and the auditor read-only', () => {
    assert.equal(canActOnSite({ role: 'ADMIN', siteId: 'B', assignedSiteIds: ['A'] }), true);
    assert.equal(canActOnSite({ role: 'RESPONSABLE_DURABILITE', siteId: 'B', assignedSiteIds: [] }), true);
    assert.equal(canActOnSite({ role: 'AUDITEUR', siteId: 'A', assignedSiteIds: ['A'] }), false);
  });

  it('does not block before the first sync, nor on a site made on this phone', () => {
    assert.equal(canActOnSite({ role: 'AGENT_TERRAIN', siteId: 'B', assignedSiteIds: null }), true);
    assert.equal(canActOnSite({ role: 'AGENT_TERRAIN', siteId: 'B', assignedSiteIds: ['A'], siteCreatedByMe: true }), true);
  });
});

describe('ADG (migration 033)', () => {
  const adg = { siteId: 'B', assignedSiteIds: [], isAdg: true };
  it('agit sur tous les sites, même sans site affecté', () => {
    assert.equal(canActOnSite({ role: 'AGENT_TERRAIN', ...adg }), true);
  });
  it('ne rend jamais le droit d’écrire à un auditeur', () => {
    assert.equal(canActOnSite({ role: 'AUDITEUR', ...adg }), false);
  });
});
