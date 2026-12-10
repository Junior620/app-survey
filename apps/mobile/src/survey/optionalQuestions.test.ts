import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { QuestionDefinition, QuestionnaireDefinitionSnapshot, SectionDefinition } from '@appsurvey/shared';
import { buildHouseholdSnapshot } from './household/householdSurvey';
import { buildEducationSnapshot } from './household/educationSurvey';
import { buildChildLabourSnapshot } from './household/childLabourSurvey';
import { buildAnnualExploitationSnapshot } from './annual/exploitationAgricole';
import { OPTIONAL_QUESTIONS } from './optionalQuestions';

function questions(definition: QuestionnaireDefinitionSnapshot): Map<string, QuestionDefinition> {
  const out = new Map<string, QuestionDefinition>();
  const visit = (sections: SectionDefinition[]) =>
    sections.forEach((section) => {
      section.questions.forEach((question) => out.set(question.stableKey, question));
      visit(section.sections ?? []);
    });
  visit(definition.sections);
  return out;
}

const cases: Array<[string, QuestionnaireDefinitionSnapshot, readonly string[], string[]]> = [
  ['ménage', buildHouseholdSnapshot(), OPTIONAL_QUESTIONS.household, ['children_nr', 'hhlist', 'age', 'sex', 'child_school', 'electricity']],
  ['scolarisation', buildEducationSnapshot(), OPTIONAL_QUESTIONS.education, ['school_ever', 'school_now']],
  ['travail des enfants', buildChildLabourSnapshot(), OPTIONAL_QUESTIONS.childLabour, ['cl_parents', 'cl_school_now', 'cl_act_7d', 'cl_hazard_7d', 'cl_injury']],
  ['annuelle', buildAnnualExploitationSnapshot(), OPTIONAL_QUESTIONS.annual, ['parcels', 'crop', 'harvest', 'sell', 'value_sell', 'ofert_used']],
];

describe('questions facultatives', () => {
  for (const [name, definition, optional, required] of cases) {
    it(`${name} : la liste existe, est facultative, et la base reste obligatoire`, () => {
      const all = questions(definition);
      for (const key of optional) {
        assert.ok(all.has(key), `${name}: question inconnue ${key}`);
        assert.equal(all.get(key)?.required, false, key);
      }
      for (const key of required) assert.equal(all.get(key)?.required, true, key);
    });
  }
});
