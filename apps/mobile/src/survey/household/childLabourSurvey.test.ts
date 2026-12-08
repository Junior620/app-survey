import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildChildLabourSnapshot,
  CHILD_LABOUR_QUESTIONNAIRE_ID,
} from './childLabourSurvey';
import { buildHouseholdSnapshot, HOUSEHOLD_QUESTIONNAIRE_ID } from './householdSurvey';
import { alignChildLabourRoster, alignSchoolChildrenRoster, selectHouseholdSource } from './householdLink';
import { PLANTER_ROW_ID, seedPlanterRespondent } from './planterRespondent';
import {
  applyAnswer,
  collectDeveloperDiagnostics,
  collectUserFacing,
  contextFor,
  enablementOf,
  findQuestion,
  isShown,
  questionSelf,
} from '../ruleEngine';
import { addRosterRow, emptyResponseTree, rosterRows, type AnswerPath, type ResponseTree } from '../responseTree';

const household = buildHouseholdSnapshot();
const child = buildChildLabourSnapshot();
const root: AnswerPath = { level: 'root' };
const member = (rowId: string): AnswerPath => ({ level: 'nested', parcelId: null, rosterKey: 'hh_roster', rowId });

/** Planter (45 ans), Awa (12 ans), Koffi (17 ans), Marie (19 ans). */
function homeWith(hasChildren: '01' | '00' | null): ResponseTree {
  let home = seedPlanterRespondent(emptyResponseTree(), 'Yao Kouassi');
  home = applyAnswer(household, home, member(PLANTER_ROW_ID), 'age', 45);
  home = addRosterRow(home, 'hh_roster', 'm-awa', 'Awa');
  home = addRosterRow(home, 'hh_roster', 'm-koffi', 'Koffi');
  home = addRosterRow(home, 'hh_roster', 'm-marie', 'Marie');
  home = applyAnswer(household, home, member('m-awa'), 'age', 12);
  home = applyAnswer(household, home, member('m-koffi'), 'age', 17);
  home = applyAnswer(household, home, member('m-marie'), 'age', 19);
  home = applyAnswer(household, home, root, 'respondent', PLANTER_ROW_ID);
  if (hasChildren) home = applyAnswer(household, home, root, 'has_children', hasChildren);
  return home;
}

function activeRows(tree: ResponseTree): string[] {
  return rosterRows(tree, root, 'hh_roster')
    .filter((row) => row.activity.active)
    .map((row) => row.rowId);
}

function linkTo(home: ResponseTree) {
  return [{ questionnaireId: HOUSEHOLD_QUESTIONNAIRE_ID, responseId: 'hh-1', templateVersion: 5, tree: home }];
}

function shown(tree: ResponseTree, key: string, path: AnswerPath, home: ResponseTree): boolean {
  const question = findQuestion(child, key);
  assert.ok(question, key);
  const self = questionSelf(question, tree, path, child);
  return isShown(enablementOf(question, contextFor(child, tree, path, self, { linkedResponses: linkTo(home) })));
}

describe('travail des enfants', () => {
  it('questionnaire enfant de A16 à G8, lié à la liste du ménage', () => {
    assert.equal(child.questionnaireId, CHILD_LABOUR_QUESTIONNAIRE_ID);
    assert.equal(child.category, 'protection_enfant');
    assert.equal(child.requiresRoster?.rosterKey, 'hh_roster');
    for (const key of ['cl_parents', 'cl_school_now', 'cl_act_7d', 'cl_hazard_12m', 'cl_start_age', 'cl_wb_mood', 'cl_injury', 'cl_division']) {
      assert.ok(findQuestion(child, key), key);
    }
    // A13 à A15 (prénom, sexe, âge) viennent du ménage : pas reposés.
    for (const key of ['age', 'sex', 'name']) assert.equal(findQuestion(child, key), null);
    const keys = new Set<string>();
    const visit = (sections: typeof child.sections) =>
      sections.forEach((section) => {
        section.questions.forEach((question) => {
          assert.equal(keys.has(question.stableKey), false, question.stableKey);
          keys.add(question.stableKey);
        });
        visit(section.sections ?? []);
      });
    visit(child.sections);
  });

  it('seuls les enfants de moins de 18 ans du ménage sont repris', () => {
    const home = homeWith('01');
    const tree = alignChildLabourRoster(emptyResponseTree(), home);
    assert.deepEqual(activeRows(tree), ['m-awa', 'm-koffi']);
    const picked = selectHouseholdSource(
      emptyResponseTree(),
      [{ responseId: 'hh-1', templateVersion: 5, tree: home }],
      alignChildLabourRoster
    );
    assert.deepEqual(activeRows(picked.tree), ['m-awa', 'm-koffi']);
  });

  it('scolarisation : les enfants de 4 à 17 ans, jamais le planteur', () => {
    let home = homeWith('01');
    home = addRosterRow(home, 'hh_roster', 'm-bebe', 'Bébé');
    home = applyAnswer(household, home, member('m-bebe'), 'age', 1);
    assert.deepEqual(activeRows(alignSchoolChildrenRoster(emptyResponseTree(), home)), ['m-awa', 'm-koffi']);
    assert.deepEqual(activeRows(alignChildLabourRoster(emptyResponseTree(), home)), ['m-awa', 'm-koffi', 'm-bebe']);
    assert.deepEqual(activeRows(alignSchoolChildrenRoster(emptyResponseTree(), homeWith('00'))), []);
  });

  it('personne quand le planteur répond Non', () => {
    const tree = alignChildLabourRoster(emptyResponseTree(), homeWith('00'));
    assert.deepEqual(activeRows(tree), []);
  });

  it('un enfant qui a eu 18 ans sort de la liste et garde ses réponses', () => {
    let home = homeWith('01');
    let tree = alignChildLabourRoster(emptyResponseTree(), home);
    tree = applyAnswer(child, tree, member('m-koffi'), 'cl_parents', '1');
    home = applyAnswer(household, home, member('m-koffi'), 'age', 18);
    tree = alignChildLabourRoster(tree, home);
    assert.deepEqual(activeRows(tree), ['m-awa']);
    home = applyAnswer(household, home, member('m-koffi'), 'age', 17);
    tree = alignChildLabourRoster(tree, home);
    assert.deepEqual(activeRows(tree), ['m-awa', 'm-koffi']);
    assert.equal(rosterRows(tree, root, 'hh_roster').find((row) => row.rowId === 'm-koffi')?.answers.cl_parents?.value, '1');
  });

  it('sauts : école, travail, heures selon l’âge, apprentissage', () => {
    const home = homeWith('01');
    let tree = alignChildLabourRoster(emptyResponseTree(), home);
    const awa = member('m-awa');
    assert.equal(shown(tree, 'cl_parents_why', awa, home), false);
    tree = applyAnswer(child, tree, awa, 'cl_parents', '4');
    assert.equal(shown(tree, 'cl_parents_why', awa, home), true);

    tree = applyAnswer(child, tree, awa, 'cl_school_now', '1');
    assert.equal(shown(tree, 'cl_class', awa, home), true);
    assert.equal(shown(tree, 'cl_school_ever', awa, home), false);
    tree = applyAnswer(child, tree, awa, 'cl_school_now', '0');
    assert.equal(shown(tree, 'cl_class', awa, home), false);
    assert.equal(shown(tree, 'cl_noschool_why', awa, home), true);

    tree = applyAnswer(child, tree, awa, 'cl_act_7d', ['F']);
    assert.equal(shown(tree, 'cl_hours_mon', awa, home), false);
    tree = applyAnswer(child, tree, awa, 'cl_act_7d', ['A']);
    // Awa a 12 ans : heures par jour, pas matin / après-midi.
    assert.equal(shown(tree, 'cl_hours_mon', awa, home), true);
    assert.equal(shown(tree, 'cl_days_morning', awa, home), false);
    assert.equal(shown(tree, 'cl_start_age', awa, home), true);

    assert.equal(shown(tree, 'cl_read_words', awa, home), false);
    tree = applyAnswer(child, tree, awa, 'cl_read_letters', '2');
    assert.equal(shown(tree, 'cl_read_words', awa, home), true);
    tree = applyAnswer(child, tree, awa, 'cl_read_letters', '0');
    assert.equal(shown(tree, 'cl_read_words', awa, home), false);
    assert.equal(shown(tree, 'cl_numbers', awa, home), true);
  });

  it('âge de début de travail pas plus grand que l’âge de l’enfant', () => {
    const home = homeWith('01');
    let tree = alignChildLabourRoster(emptyResponseTree(), home);
    const awa = member('m-awa');
    tree = applyAnswer(child, tree, awa, 'cl_act_7d', ['A']);
    const question = findQuestion(child, 'cl_start_age');
    assert.ok(question);
    tree = applyAnswer(child, tree, awa, 'cl_start_age', 15);
    const errors = collectUserFacing(child, tree, awa, question, 'validationRules', 'fr', { linkedResponses: linkTo(home) });
    assert.equal(errors.length, 1);
    tree = applyAnswer(child, tree, awa, 'cl_start_age', 9);
    assert.equal(collectUserFacing(child, tree, awa, question, 'validationRules', 'fr', { linkedResponses: linkTo(home) }).length, 0);
  });

  it('aucune règle ne cite une question inconnue', () => {
    const home = homeWith('01');
    const tree = alignChildLabourRoster(emptyResponseTree(), home);
    // Fields read from the household survey (age, list of members) are not declared here.
    const fromHousehold = new Set([...Object.keys(child.crossInstrumentFields ?? {}), 'hhlist']);
    const missing = collectDeveloperDiagnostics(child, tree, { linkedResponses: linkTo(home) }).filter(
      (item) =>
        item.evaluation.status === 'unresolved' &&
        item.evaluation.reason === 'MISSING_DEFINITION' &&
        !fromHousehold.has(String(item.evaluation.dependency))
    );
    assert.deepEqual(missing.map((item) => [item.questionKey, item.ruleId, item.evaluation]), []);
  });

  it('ménage : « Oui » sans enfant listé bloque, « Non » avec un enfant avertit', () => {
    const question = findQuestion(household, 'has_children');
    assert.ok(question);
    let home = seedPlanterRespondent(emptyResponseTree(), 'Yao Kouassi');
    home = applyAnswer(household, home, member(PLANTER_ROW_ID), 'age', 45);
    home = applyAnswer(household, home, root, 'respondent', PLANTER_ROW_ID);
    home = applyAnswer(household, home, root, 'has_children', '01');
    assert.equal(collectUserFacing(household, home, root, question, 'validationRules', 'fr').length, 1);
    home = addRosterRow(home, 'hh_roster', 'm-awa', 'Awa');
    home = applyAnswer(household, home, member('m-awa'), 'age', 12);
    assert.equal(collectUserFacing(household, home, root, question, 'validationRules', 'fr').length, 0);
    home = applyAnswer(household, home, root, 'has_children', '00');
    assert.equal(collectUserFacing(household, home, root, question, 'warningRules', 'fr').length, 1);
  });
});
