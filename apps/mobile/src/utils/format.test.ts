import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatHectares, formatMegabytes, formatMeters, plural, statusLabel } from './format';

describe('formats français', () => {
  it('virgule décimale', () => {
    assert.equal(formatHectares(2), '2,0 ha');
    assert.equal(formatHectares(1.25), '1,3 ha');
    assert.equal(formatMeters(4.24), '4,2 m');
    assert.equal(formatMeters(37.6), '38 m');
    assert.equal(formatMeters(null), '—');
    assert.equal(formatMegabytes(3_400_000), '3,4 Mo');
    assert.equal(formatMegabytes(120_000_000), '120 Mo');
  });

  it('pluriels : 0 et 1 au singulier', () => {
    assert.equal(plural(0, 'parcelle'), '0 parcelle');
    assert.equal(plural(1, 'parcelle'), '1 parcelle');
    assert.equal(plural(2, 'parcelle'), '2 parcelles');
    assert.equal(plural(3, 'travail', 'travaux'), '3 travaux');
  });

  it('libellés de statut en français', () => {
    assert.equal(statusLabel('planteur', 'active'), 'Actif');
    assert.equal(statusLabel('seance', 'closed'), 'Enregistrée');
    assert.equal(statusLabel('formation', 'submitted'), 'Soumise');
    assert.equal(statusLabel('formation', 'planned'), 'En cours');
    assert.equal(statusLabel('secteur', 'archived'), 'Archivé');
    assert.equal(statusLabel('generic', 'some_state'), 'Some state');
    assert.equal(statusLabel('planteur', null), '—');
  });
});
