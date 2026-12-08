import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextParcelleIndex, nextPlanteurCode, parcelleCode, parcelleName, planteurCodePrefix } from './planteurCode';

test('the first planter of a site gets number 0001', () => {
  assert.equal(nextPlanteurCode('NKG', []), 'NKG-0001');
});

test('the next code follows the highest number, even with gaps or hand-typed codes', () => {
  assert.equal(nextPlanteurCode('NKG', ['NKG-0001', 'NKG-0007', 'nkg-0003', 'KOUASSI-12', 'NKG-ABC']), 'NKG-0008');
});

test('the site code is cleaned to letters and digits', () => {
  assert.equal(planteurCodePrefix('nk g/01'), 'NKG01');
  assert.equal(planteurCodePrefix('---'), 'P');
  assert.equal(nextPlanteurCode('nk g', ['NKG-0002']), 'NKG-0003');
});

test('plots are named P1, P2, P3 and coded after the planter', () => {
  assert.deepEqual([0, 1, 2].map(parcelleName), ['P1', 'P2', 'P3']);
  assert.equal(parcelleCode('NKG-0008', 1), 'NKG-0008-P2');
});

test('a new plot takes the next P-number of the planter', () => {
  assert.equal(nextParcelleIndex([]), 0);
  assert.equal(parcelleName(nextParcelleIndex(['P1', 'P2'])), 'P3');
  assert.equal(parcelleName(nextParcelleIndex(['P1', 'P4'])), 'P5');
  assert.equal(parcelleName(nextParcelleIndex(['Cacao bas-fond', 'Champ route'])), 'P3');
});
