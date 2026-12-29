import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextParcelleIndex, nextPlanteurCode, parcelleCode, parcelleName, planteurCodePrefix, planterSexCode, cleanPhoneNumber, cleanIdNumber, parseBirthYear } from './planteurCode';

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

test('sexe du planteur : Masculin / Féminin / Homme / Femme / M / F', () => {
  assert.equal(planterSexCode('Masculin'), 'M');
  assert.equal(planterSexCode('Feminin'), 'F');
  assert.equal(planterSexCode('Féminin'), 'F');
  assert.equal(planterSexCode('homme'), 'M');
  assert.equal(planterSexCode('Femme'), 'F');
  assert.equal(planterSexCode('F'), 'F');
  assert.equal(planterSexCode(''), null);
  assert.equal(planterSexCode(null), null);
});

test('numéro de téléphone : espaces retirés, + gardé, trop court refusé', () => {
  assert.equal(cleanPhoneNumber('6 77 12 34 56'), '677123456');
  assert.equal(cleanPhoneNumber('+237 677-12-34-56'), '+237677123456');
  assert.equal(cleanPhoneNumber('00237 677 12 34 56'), '+237677123456');
  assert.equal(cleanPhoneNumber('1234'), null);
  assert.equal(cleanPhoneNumber(''), null);
});

test('numéro de CNI : nettoyé, trop court ou sans chiffre refusé', () => {
  assert.equal(cleanIdNumber('123 456 789'), '123456789');
  assert.equal(cleanIdNumber('aa-1234.5678'), 'AA12345678');
  assert.equal(cleanIdNumber('12345'), null);
  assert.equal(cleanIdNumber('INCONNU'), null);
  assert.equal(cleanIdNumber('12345678?'), null);
  assert.equal(cleanIdNumber(''), null);
});

test('année de naissance : 4 chiffres, âge de 10 à 110 ans', () => {
  assert.equal(parseBirthYear(' 1978 ', 2026), 1978);
  assert.equal(parseBirthYear('2016', 2026), 2016);
  assert.equal(parseBirthYear('2017', 2026), null);
  assert.equal(parseBirthYear('1915', 2026), null);
  assert.equal(parseBirthYear('78', 2026), null);
  assert.equal(parseBirthYear('', 2026), null);
});
