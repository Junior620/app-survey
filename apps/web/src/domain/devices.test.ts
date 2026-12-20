import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compareVersions, daysSince, deviceName, deviceState, latestVersion, summarize, systemLabel, type DeviceRow } from './devices';

const NOW = new Date('2026-12-17T11:00:00Z');
const row = (over: Partial<DeviceRow>): DeviceRow => ({
  installationId: 'x',
  accountId: 'a',
  fullName: 'Agent',
  role: 'AGENT_TERRAIN',
  siteNames: [],
  platform: 'android',
  osVersion: '34',
  brand: 'samsung',
  model: 'SM-A155F',
  appVersion: '1.0.0',
  buildNumber: '5',
  pendingCount: 0,
  firstSeenAt: '2026-12-01T08:00:00Z',
  lastSeenAt: '2026-12-17T09:00:00Z',
  lastSyncAt: null,
  ...over,
});

describe('Appareils', () => {
  it('compare les versions nombre par nombre, puis le numéro de build', () => {
    assert.ok(compareVersions({ appVersion: '1.2.10', buildNumber: '1' }, { appVersion: '1.2.9', buildNumber: '9' }) > 0);
    assert.ok(compareVersions({ appVersion: '1.0.0', buildNumber: '6' }, { appVersion: '1.0.0', buildNumber: '5' }) > 0);
    assert.equal(compareVersions({ appVersion: '1.0', buildNumber: null }, { appVersion: '1.0.0', buildNumber: null }), 0);
  });

  it('la version la plus récente sert de référence ; une ancienne est « à mettre à jour »', () => {
    const rows = [row({ appVersion: '1.0.0', buildNumber: '4' }), row({ appVersion: '1.0.0', buildNumber: '5' }), row({ appVersion: null })];
    assert.deepEqual(latestVersion(rows), rows[1]);
    assert.equal(deviceState(rows[0], latestVersion(rows), NOW), 'outdated');
    assert.equal(deviceState(rows[1], latestVersion(rows), NOW), 'active');
    // An unknown version is never called outdated.
    assert.equal(deviceState(rows[2], latestVersion(rows), NOW), 'active');
  });

  it(`silencieux après 7 jours sans connexion, même à jour`, () => {
    const r = row({ lastSeenAt: '2026-12-10T10:00:00Z' });
    assert.equal(daysSince(r.lastSeenAt, NOW), 7);
    assert.equal(deviceState(r, latestVersion([r]), NOW), 'silent');
    assert.equal(deviceState(row({ lastSeenAt: '2026-12-11T12:00:00Z' }), null, NOW), 'active');
  });

  it('nom et système lisibles', () => {
    assert.equal(deviceName(row({})), 'Samsung SM-A155F');
    assert.equal(deviceName(row({ brand: 'TECNO', model: 'TECNO KJ5' })), 'TECNO KJ5');
    assert.equal(deviceName(row({ brand: null, model: null })), 'Téléphone Android');
    assert.equal(systemLabel(row({ osVersion: '34' })), 'Android 14');
    assert.equal(systemLabel(row({ osVersion: '99' })), 'Android (API 99)');
  });

  it('résumé : actifs, silencieux, anciens, avec envois en attente', () => {
    const s = summarize(
      [row({ buildNumber: '5' }), row({ buildNumber: '4', pendingCount: 3 }), row({ lastSeenAt: '2026-11-01T00:00:00Z', pendingCount: 1 })],
      NOW
    );
    assert.deepEqual(s, { total: 3, active: 1, silent: 1, outdated: 1, pending: 2 });
  });
});
