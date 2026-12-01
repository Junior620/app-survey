import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_MAPPING_SETTINGS, accuracyLevel, resolveMappingSettings } from './mappingSettings';

describe('mapping settings', () => {
  it('falls back to the defaults', () => {
    assert.deepEqual(resolveMappingSettings(null), DEFAULT_MAPPING_SETTINGS);
    assert.deepEqual(resolveMappingSettings({ autoKind: 'teleport', pointMinS: 'abc' }), DEFAULT_MAPPING_SETTINGS);
  });

  it('keeps the levels in order and within bounds', () => {
    const s = resolveMappingSettings({ accuracyExcellentM: 8, accuracyAcceptableM: 4, accuracyWeakM: 500 });
    assert.equal(s.accuracyExcellentM, 8);
    assert.equal(s.accuracyAcceptableM, 8);
    assert.equal(s.accuracyWeakM, 100);
    const t = resolveMappingSettings({ pointMinS: 40, pointMaxS: 20, autoKind: 'time', autoIntervalS: '3,5' });
    assert.equal(t.pointMaxS, 40);
    assert.equal(t.autoKind, 'time');
    assert.equal(t.autoIntervalS, 3.5);
  });

  it('classifies an accuracy in four levels', () => {
    assert.equal(accuracyLevel(4), 'excellent');
    assert.equal(accuracyLevel(5), 'excellent');
    assert.equal(accuracyLevel(9.9), 'acceptable');
    assert.equal(accuracyLevel(15), 'weak');
    assert.equal(accuracyLevel(20.5), 'blocked');
    assert.equal(accuracyLevel(null), 'unknown');
  });
});
