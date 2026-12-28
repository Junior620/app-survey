import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { emergencySheet, readEmergencySheet } from './emergency';

const TODAY = '2026-12-28';
const NOTHING = { approbation: null, consignes: [], numeros: [] };
/** Fictional sheet: the number belongs to nobody. */
const sheet = {
  statut: 'APPROUVEE',
  approbation: { par: 'Personne fictive', fonction: 'Fonction fictive', le: '2026-12-01' },
  consignes: ['Consigne fictive.', '  '],
  numeros: [{ nom: 'Service fictif', numero: '000 00', horaires: '' }, { nom: 'Sans numéro', numero: 'à demander' }, { nom: '', numero: '000' }],
};

describe('Écran d’urgence', () => {
  it('rien n’est approuvé aujourd’hui : l’application ne contient ni consigne ni numéro', () => {
    assert.deepEqual(emergencySheet('2099-01-01'), NOTHING);
  });

  it('montre seulement une fiche approuvée, avec un nom, une fonction et une date', () => {
    const read = readEmergencySheet(sheet, TODAY);
    assert.deepEqual(read.consignes, ['Consigne fictive.']);
    assert.deepEqual(read.numeros, [{ nom: 'Service fictif', numero: '000 00', horaires: null }]);
    for (const over of [
      { statut: 'DRAFT' }, { approbation: null }, { approbation: { ...sheet.approbation, par: ' ' } }, { approbation: { ...sheet.approbation, fonction: '' } },
      { approbation: { ...sheet.approbation, le: '2027-01-01' } }, { approbation: { ...sheet.approbation, le: 'bientôt' } },
    ]) assert.deepEqual(readEmergencySheet({ ...sheet, ...over }, TODAY), NOTHING, JSON.stringify(over));
    assert.deepEqual(readEmergencySheet(null, TODAY), NOTHING);
  });
});
