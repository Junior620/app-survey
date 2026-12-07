import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeTrainingRates, NO_COOPERATIVE_LABEL } from './trainingStats';

const coops = [
  { id: 'c1', name: 'COOP A' },
  { id: 'c2', name: 'COOP B' },
];
const planteurs = [
  { id: 'p1', cooperativeId: 'c1' },
  { id: 'p2', cooperativeId: 'c1' },
  { id: 'p3', cooperativeId: 'c1' },
  { id: 'p4', cooperativeId: 'c1' },
  { id: 'p5', cooperativeId: 'c2' },
  { id: 'p6', cooperativeId: 'c2' },
  { id: 'p7', cooperativeId: null },
  { id: 'p8', cooperativeId: 'gone' },
];

test('a planter counts once overall, even after several trainings', () => {
  const r = computeTrainingRates(
    planteurs,
    [
      { planteurId: 'p1', theme: 'Agroforesterie' },
      { planteurId: 'p1', theme: 'Traçabilité' },
      { planteurId: 'p5', theme: 'Agroforesterie' },
    ],
    coops
  );
  assert.deepEqual([r.overall.participants, r.overall.total, r.overall.percent], [2, 8, 25]);
});

test('rate per cooperative, with planters without one (or with a removed one) grouped apart', () => {
  const r = computeTrainingRates(
    planteurs,
    [
      { planteurId: 'p1', theme: 'Agroforesterie' },
      { planteurId: 'p2', theme: 'Agroforesterie' },
      { planteurId: 'p8', theme: 'Agroforesterie' },
    ],
    coops
  );
  const by = Object.fromEntries(r.byCooperative.map((l) => [l.label, [l.participants, l.total, l.percent]]));
  assert.deepEqual(by['COOP A'], [2, 4, 50]);
  assert.deepEqual(by['COOP B'], [0, 2, 0]);
  assert.deepEqual(by[NO_COOPERATIVE_LABEL], [1, 2, 50]);
});

test('rate per theme is out of all the planters of the site', () => {
  const r = computeTrainingRates(
    planteurs,
    [
      { planteurId: 'p1', theme: 'Traçabilité' },
      { planteurId: 'p1', theme: 'Traçabilité' },
      { planteurId: 'p2', theme: 'Traçabilité' },
      { planteurId: 'p3', theme: 'Mon thème libre' },
    ],
    coops
  );
  assert.deepEqual(
    r.byTheme.map((l) => [l.label, l.participants, l.percent]),
    [
      ['Traçabilité', 2, 25],
      ['Mon thème libre', 1, 13],
    ]
  );
});

test('a site without planters gives 0 %, not a division by zero', () => {
  const r = computeTrainingRates([], [], []);
  assert.equal(r.overall.percent, 0);
  assert.deepEqual(r.byCooperative, []);
});
