import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { emptyResponseTree, writeAnswer } from '../responseTree';
import { findQuestion } from '../ruleEngine';
import { buildEducationSnapshot } from './educationSurvey';
import {
  PLANTER_EDUCATION_LEVELS,
  PLANTER_NEVER_SCHOOLED,
  PLANTER_ROW_ID,
  answeredInPlanterForm,
  prefillPlanterEducation,
  prefillPlanterHousehold,
  seedPlanterRespondent,
} from './planterRespondent';

const planterPath = { level: 'nested' as const, parcelId: null, rosterKey: 'hh_roster', rowId: PLANTER_ROW_ID };
const answer = (tree: ReturnType<typeof emptyResponseTree>, key: string) =>
  tree.rosters.hh_roster?.find((r) => r.rowId === PLANTER_ROW_ID)?.answers[key]?.value;

describe('âge et scolarité du planteur repris du formulaire', () => {
  it('l’âge du planteur remplit l’enquête ménage', () => {
    const seeded = seedPlanterRespondent(emptyResponseTree(), 'Awa');
    const filled = prefillPlanterHousehold(seeded, { age: 47, niveauScolarite: '0002' });
    assert.equal(answer(filled, 'age'), 47);
  });

  it('une réponse déjà donnée n’est pas écrasée, et rien sans âge connu', () => {
    let seeded = seedPlanterRespondent(emptyResponseTree(), 'Awa');
    assert.equal(answer(prefillPlanterHousehold(seeded, { age: null, niveauScolarite: null }), 'age'), undefined);
    seeded = writeAnswer(seeded, planterPath, 'age', 50);
    assert.equal(answer(prefillPlanterHousehold(seeded, { age: 47, niveauScolarite: null }), 'age'), 50);
  });

  it('la scolarité remplit l’enquête éducation', () => {
    const seeded = seedPlanterRespondent(emptyResponseTree(), 'Awa');
    const schooled = prefillPlanterEducation(seeded, { age: 47, niveauScolarite: '0004' });
    assert.equal(answer(schooled, 'school_ever'), '01');
    assert.equal(answer(schooled, 'edu'), '0004');
    const never = prefillPlanterEducation(seeded, { age: 47, niveauScolarite: PLANTER_NEVER_SCHOOLED });
    assert.equal(answer(never, 'school_ever'), '00');
    assert.equal(answer(never, 'edu'), undefined);
  });

  it('ces questions ne sont plus posées au planteur, mais restent posées aux autres membres', () => {
    assert.equal(answeredInPlanterForm(planterPath, 'age', 47), true);
    assert.equal(answeredInPlanterForm(planterPath, 'edu', '0004'), true);
    assert.equal(answeredInPlanterForm(planterPath, 'age', null), false);
    assert.equal(answeredInPlanterForm(planterPath, 'sex', '01'), false);
    assert.equal(answeredInPlanterForm({ ...planterPath, rowId: 'm-2' }, 'age', 12), false);
  });

  it('les niveaux proposés existent dans l’enquête éducation', () => {
    const edu = findQuestion(buildEducationSnapshot(), 'edu')!;
    const known = new Set(edu.options.map((o) => o.stableKey));
    for (const l of PLANTER_EDUCATION_LEVELS) {
      if (l.code !== PLANTER_NEVER_SCHOOLED) assert.ok(known.has(l.code), l.code);
    }
  });
});
