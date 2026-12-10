import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildHouseholdSnapshot } from './household/householdSurvey';
import { buildEducationSnapshot } from './household/educationSurvey';
import { numberedLabel, questionNumbers } from './questionNumbers';

describe('numéros des questions', () => {
  it('enquête ménage numérotée dans l’ordre du formulaire', () => {
    const household = buildHouseholdSnapshot();
    const numbers = questionNumbers(household);
    assert.equal(numbers.get('children_nr'), 1);
    assert.equal(numbers.get('hhlist'), 2);
    assert.equal(numbers.get('age'), 3);
    assert.equal(numbers.size, new Set(numbers.values()).size);
    assert.equal(numberedLabel(household, 'hhlist', 'Prénoms'), '2. Prénoms');
  });

  it('les autres enquêtes gardent leur libellé', () => {
    const education = buildEducationSnapshot();
    assert.equal(questionNumbers(education).size, 0);
    assert.equal(numberedLabel(education, 'read', 'Peut lire ?'), 'Peut lire ?');
  });
});
