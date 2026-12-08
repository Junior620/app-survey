import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { toggleMulti, type DropdownOption } from './dropdownSelection';

const options: DropdownOption[] = [
  { value: 'A', label: 'Paludisme' },
  { value: 'B', label: 'Tuberculose' },
  { value: 'C', label: 'Choléra' },
  { value: 'none', label: 'Aucun', exclusive: true },
];

describe('liste déroulante à choix multiple', () => {
  it('ajoute puis retire une réponse', () => {
    assert.deepEqual(toggleMulti([], 'A', options), ['A']);
    assert.deepEqual(toggleMulti(['A'], 'B', options), ['A', 'B']);
    assert.deepEqual(toggleMulti(['A', 'B'], 'A', options), ['B']);
  });

  it('« Aucun » efface les autres, et une autre réponse efface « Aucun »', () => {
    assert.deepEqual(toggleMulti(['A', 'B'], 'none', options), ['none']);
    assert.deepEqual(toggleMulti(['none'], 'C', options), ['C']);
  });

  it('respecte le nombre maximum de réponses', () => {
    assert.deepEqual(toggleMulti(['A', 'B'], 'C', options, 2), ['A', 'B']);
    assert.deepEqual(toggleMulti(['A'], 'C', options, 2), ['A', 'C']);
  });
});
