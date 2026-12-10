import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { versionSlotPlan } from './builtInVersionSlot';

describe('numéro de version des questionnaires intégrés', () => {
  it('déplace le brouillon de l’admin qui occupe le numéro de la mise à jour', () => {
    const rows = [
      { id: 'v9', version_number: 9, state: 'published' },
      { id: 'draft', version_number: 10, state: 'draft' },
    ];
    assert.deepEqual(versionSlotPlan(rows, 10), { moveId: 'draft', toVersion: 11 });
  });

  it('va au-dessus du plus grand numéro déjà pris', () => {
    const rows = [
      { id: 'draft', version_number: 10, state: 'draft' },
      { id: 'old', version_number: 12, state: 'superseded' },
    ];
    assert.deepEqual(versionSlotPlan(rows, 10), { moveId: 'draft', toVersion: 13 });
  });

  it('ne touche à rien si le numéro est libre ou déjà publié', () => {
    assert.equal(versionSlotPlan([{ id: 'v9', version_number: 9, state: 'published' }], 10), null);
    assert.equal(versionSlotPlan([{ id: 'v10', version_number: 10, state: 'published' }], 10), null);
    assert.equal(versionSlotPlan([{ id: 'v10', version_number: 10, state: 'superseded' }], 10), null);
  });
});
