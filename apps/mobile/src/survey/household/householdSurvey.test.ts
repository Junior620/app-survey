import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildEducationSnapshot, EDUCATION_QUESTION_KEYS } from './educationSurvey';
import {
  buildHouseholdSnapshot,
  EDUCATION_QUESTIONNAIRE_ID,
  HOUSEHOLD_QUESTION_KEYS,
  HOUSEHOLD_QUESTIONNAIRE_ID,
  HOUSEHOLD_VERSION,
  CHILDREN_ONLY_VERSION,
} from './householdSurvey';
import { collectHouseholdSignals } from './householdSignals';
import { alignEducationRoster, selectHouseholdSource } from './householdLink';
import { PLANTER_ROW_ID, seedPlanterRespondent } from './planterRespondent';
import { DISTANCE_RANGE_CODES } from '../distanceRanges';
import {
  applyAnswer,
  fillPlaceholders,
  collectDeveloperDiagnostics,
  collectUserFacing,
  computedValue,
  contextFor,
  enablementOf,
  findQuestion,
  isExplicitUnknown,
  isShown,
  questionSelf,
  walkQuestions,
} from '../ruleEngine';
import {
  addRosterRow,
  emptyResponseTree,
  renameRosterRow,
  rosterRows,
  setRosterRowActivity,
  type AnswerPath,
  type ResponseTree,
} from '../responseTree';

const household = buildHouseholdSnapshot();
const education = buildEducationSnapshot();
const root: AnswerPath = { level: 'root' };
const FORBIDDEN = [
  'ethnicity',
  'religion',
  'write',
  'school_age',
  'edu_yrs',
  'school_never',
  'primschool_trans',
  'market_trans',
  'mobile_net',
  'assetown',
  'shock_oth',
];

function memberPath(rowId: string, rosterKey = 'hh_roster'): AnswerPath {
  return { level: 'nested', parcelId: null, rosterKey, rowId };
}

function shown(
  definition: typeof household,
  tree: ResponseTree,
  key: string,
  path: AnswerPath,
  links?: Array<{ questionnaireId: string; responseId: string; templateVersion: number; tree: ResponseTree }>
): boolean {
  const question = findQuestion(definition, key);
  assert.ok(question);
  const self = questionSelf(question, tree, path, definition);
  return isShown(enablementOf(question, contextFor(definition, tree, path, self, { linkedResponses: links })));
}

function warnings(tree: ResponseTree, key: string, path: AnswerPath): string[] {
  const question = findQuestion(household, key);
  assert.ok(question);
  return collectUserFacing(household, tree, path, question, 'warningRules', 'fr');
}

describe('enquête ménage et travail des enfants', () => {
  it('compte 25 questions ménage et 5 questions éducation', () => {
    const keys = [...HOUSEHOLD_QUESTION_KEYS];
    assert.equal(keys.length, 25);
    assert.equal(new Set(keys).size, 25);
    assert.deepEqual(walkQuestions(household.sections).map((question) => question.stableKey).sort(), [...keys].sort());
    assert.equal(EDUCATION_QUESTION_KEYS.length, 5);
    assert.equal(household.versionNumber, HOUSEHOLD_VERSION);
    assert.equal(household.category, 'menage');
    assert.equal(education.category, 'protection_enfant');
    assert.equal(education.childDetection, 'skip');
    assert.equal(household.childDetection, 'skip');
    for (const key of FORBIDDEN) {
      assert.equal(findQuestion(household, key), null);
      assert.equal(findQuestion(education, key), null);
    }
    // Version 7: removed on request.
    for (const key of [
      'respondent', 'has_children', 'relation', 'sick', 'sick_type', 'sick_treat', 'sick_treat_loc',
      'house_access', 'inpmarket_trans', 'market_nr', 'market_km', 'market_cost', 'light_fuel',
      'cook_fuel', 'cook_pay', 'cook_fuel_cost', 'water_pay', 'water_cost', 'poverty',
      'pov_rent', 'pov_bills', 'pov_trans', 'shock', 'shock_income', 'shock_assets', 'coping',
    ]) {
      assert.equal(findQuestion(household, key), null, key);
    }
    for (const key of ['sex', 'age', 'relation', 'coping', 'pov_school', 'pov_schoolsupp']) {
      assert.equal(findQuestion(education, key), null);
    }
    assert.deepEqual(education.referencePeriods?.schoolYear, "l'année scolaire en cours");
    assert.equal(findQuestion(education, 'school_now')?.label.includes('2023'), false);
    assert.ok(String(findQuestion(education, 'school_now')?.label).includes('%schoolYear%'));
  });

  it('nombre d’enfants, puis prénom, âge, sexe et école de chaque enfant', () => {
    const list = findQuestion(household, 'hhlist')!;
    let tree = applyAnswer(household, emptyResponseTree(), root, 'children_nr', 0);
    assert.equal(shown(household, tree, 'hhlist', root), false);
    tree = applyAnswer(household, tree, root, 'children_nr', 2);
    assert.equal(shown(household, tree, 'hhlist', root), true);
    // Two name fields appear at once; the agent fills them in.
    const [first, second] = rosterRows(tree, root, 'hh_roster');
    const m1 = first!.rowId;
    const m2 = second!.rowId;
    assert.equal(rosterRows(tree, root, 'hh_roster').length, 2);
    tree = renameRosterRow(tree, 'hh_roster', m1, 'Awa');
    tree = renameRosterRow(tree, 'hh_roster', m2, 'Koffi');
    const errorsOf = (t: ResponseTree) => collectUserFacing(household, t, root, list, 'validationRules', 'fr');
    assert.equal(errorsOf(tree).length, 0);
    const age = findQuestion(household, 'age')!;
    tree = applyAnswer(household, tree, memberPath(m1), 'age', 18);
    assert.ok(
      collectUserFacing(household, tree, memberPath(m1), age, 'validationRules', 'fr').some((message) => message.includes('17 ans'))
    );
    tree = applyAnswer(household, tree, memberPath(m1), 'age', 12);
    assert.equal(collectUserFacing(household, tree, memberPath(m1), age, 'validationRules', 'fr').length, 0);
    assert.equal(shown(household, tree, 'child_school', memberPath(m1)), true);
    assert.equal(
      fillPlaceholders('%rostertitle% est-il/elle scolarisé(e) ?', household, tree, memberPath(m2)),
      'Koffi est-il/elle scolarisé(e) ?'
    );
    tree = renameRosterRow(tree, 'hh_roster', m1, 'Awa Marie');
    assert.equal(rosterRows(tree, root, 'hh_roster')[0]?.rowId, m1);
    tree = setRosterRowActivity(tree, 'hh_roster', m1, false);
    const removed = rosterRows(tree, root, 'hh_roster')[0];
    assert.equal(removed?.activity.reason, 'roster_source_removed');
    assert.equal(removed?.answers.age?.value, 12);
    assert.ok(CHILDREN_ONLY_VERSION <= HOUSEHOLD_VERSION);
  });

  it('le nombre d’enfants affiche autant de champs pour les prénoms, prénoms gardés', () => {
    let tree = applyAnswer(household, emptyResponseTree(), root, 'children_nr', 3);
    let rows = rosterRows(tree, root, 'hh_roster').filter((r) => r.activity.active);
    assert.equal(rows.length, 3);
    assert.deepEqual(rows.map((r) => r.sourceValue), ['', '', '']);
    tree = renameRosterRow(tree, 'hh_roster', rows[0]!.rowId, 'Awa');
    tree = renameRosterRow(tree, 'hh_roster', rows[1]!.rowId, 'Bello');
    tree = applyAnswer(household, tree, root, 'children_nr', 1);
    rows = rosterRows(tree, root, 'hh_roster').filter((r) => r.activity.active);
    assert.deepEqual(rows.map((r) => r.sourceValue), ['Awa']);
    tree = applyAnswer(household, tree, root, 'children_nr', 2);
    rows = rosterRows(tree, root, 'hh_roster').filter((r) => r.activity.active);
    assert.deepEqual(rows.map((r) => r.sourceValue), ['Awa', 'Bello']);
    tree = applyAnswer(household, tree, root, 'children_nr', 0);
    assert.equal(rosterRows(tree, root, 'hh_roster').filter((r) => r.activity.active).length, 0);
  });

  it('électricité : 0 F accepté sans avertissement, réseau électrique', () => {
    const cost = findQuestion(household, 'elec_cost')!;
    const ok = (cost.warningRules ?? [])[0]!.assertion;
    assert.ok(ok.kind === 'or' && ok.conditions.some((c) => c.kind === 'equals' && c.value === 0));
    const source = findQuestion(household, 'elec_source')!;
    assert.equal(source.options[0]!.label, 'Par le réseau électrique');
    assert.deepEqual(findQuestion(household, 'sex')!.options.map((o) => o.label), ['MASCULIN', 'FÉMININ']);
  });

  it('services, logement et pauvreté : questions restantes toujours posées', () => {
    let tree = addRosterRow(emptyResponseTree(), 'hh_roster', 'm-1', 'Awa');
    assert.equal(shown(household, tree, 'tarrroad_km', root), true);
    assert.equal(shown(household, tree, 'inpmarket_km', root), true);
    assert.equal(shown(household, tree, 'poverty_reason', root), true);
    const missing = collectDeveloperDiagnostics(household, tree).find(
      (item) => item.questionKey === 'primschool_cost' && item.ruleId === 'enablement'
    );
    assert.equal(missing?.evaluation.status, 'unresolved');
    tree = applyAnswer(household, tree, root, 'secschool_trans', '007');
    assert.equal(shown(household, tree, 'secschool_cost', root), false);
    tree = applyAnswer(household, tree, root, 'secschool_trans', '005');
    assert.equal(shown(household, tree, 'secschool_cost', root), false);
    tree = applyAnswer(household, tree, root, 'secschool_trans', '006');
    assert.equal(shown(household, tree, 'secschool_cost', root), true);
    tree = applyAnswer(household, tree, root, 'secschool_trans', '001');
    assert.equal(shown(household, tree, 'secschool_cost', root), true);
    tree = applyAnswer(household, tree, root, 'electricity', '01');
    assert.equal(shown(household, tree, 'elec_cost', root), true);
    tree = applyAnswer(household, tree, root, 'electricity', '00');
    assert.equal(shown(household, tree, 'elec_cost', root), false);
    tree = applyAnswer(household, tree, root, 'poverty_reason', ['999']);
    assert.equal(shown(household, tree, 'povertyreas_oth', root), true);
    assert.equal(isExplicitUnknown(null), false);
    assert.equal(isExplicitUnknown(9888), true);
  });

  it('29-37 éducation lit l’âge du ménage et n’invente pas de membre', () => {
    let home = addRosterRow(emptyResponseTree(), 'hh_roster', 'm-1', 'Awa');
    home = applyAnswer(household, home, memberPath('m-1'), 'age', 2);
    const link = [{
      questionnaireId: HOUSEHOLD_QUESTIONNAIRE_ID,
      responseId: 'hh-1',
      templateVersion: 1,
      tree: home,
    }];
    let edu = alignEducationRoster(emptyResponseTree(), home);
    assert.equal(rosterRows(edu, root, 'hh_roster')[0]?.rowId, 'm-1');
    assert.equal(edu.rosters.hh_roster?.[0]?.answers.age, undefined);
    assert.equal(shown(education, edu, 'school_ever', memberPath('m-1'), link), false);
    assert.equal(shown(education, edu, 'read', memberPath('m-1'), link), false);
    home = applyAnswer(household, home, memberPath('m-1'), 'age', 4);
    link[0] = { ...link[0], tree: home };
    assert.equal(shown(education, edu, 'school_ever', memberPath('m-1'), link), true);
    assert.equal(shown(education, edu, 'read', memberPath('m-1'), link), false);
    home = applyAnswer(household, home, memberPath('m-1'), 'age', 8);
    link[0] = { ...link[0], tree: home };
    assert.equal(shown(education, edu, 'read', memberPath('m-1'), link), true);
    edu = applyAnswer(education, edu, memberPath('m-1'), 'school_ever', '01');
    assert.equal(shown(education, edu, 'edu', memberPath('m-1'), link), true);
    assert.equal(shown(education, edu, 'school_now', memberPath('m-1'), link), true);
    edu = applyAnswer(education, edu, memberPath('m-1'), 'school_ever', '00');
    assert.equal(shown(education, edu, 'edu', memberPath('m-1'), link), false);
    edu = applyAnswer(education, edu, memberPath('m-1'), 'school_ever', '01');
    edu = applyAnswer(education, edu, memberPath('m-1'), 'school_now', '01');
    assert.equal(shown(education, edu, 'edu_attain', memberPath('m-1'), link), true);
    const empty = selectHouseholdSource(emptyResponseTree(), []);
    assert.equal(empty.household, null);
    assert.equal(rosterRows(empty.tree, root, 'hh_roster').length, 0);
    assert.match(education.requiresRoster?.emptyMessage ?? '', /Enquête ménage/);
    const attain = collectDeveloperDiagnostics(education, edu, { linkedResponses: link }).find(
      (item) => item.evaluation.status === 'unresolved' && item.evaluation.dependency === 'edu_attain.optionFilter'
    );
    assert.ok(attain);
    assert.equal(findQuestion(education, 'edu_attain')?.options.length, 10);
  });

  it('38-44 signaux non nominatifs et lecture sans copie', () => {
    let tree = applyAnswer(household, emptyResponseTree(), root, 'pov_school', '0001');
    tree = applyAnswer(household, tree, root, 'pov_schoolsupp', '0001');
    const signals = collectHouseholdSignals(tree);
    assert.ok(signals.some((item) => item.signalCode === 'CHILD_LABOUR_CONTEXT_SCHOOL_FEES_DIFFICULTY'));
    assert.ok(signals.some((item) => item.signalCode === 'CHILD_LABOUR_CONTEXT_SCHOOL_SUPPLIES_DIFFICULTY'));
    assert.ok(signals.every((item) => item.memberRowId === null && item.status === 'UNCLASSIFIED'));
    tree = applyAnswer(household, tree, root, 'pov_school', '0000');
    tree = applyAnswer(household, tree, root, 'pov_schoolsupp', '0000');
    assert.equal(collectHouseholdSignals(tree).length, 0);
    let home = addRosterRow(emptyResponseTree(), 'hh_roster', 'm-1', 'Awa');
    home = applyAnswer(household, home, memberPath('m-1'), 'age', 10);
    const edu = alignEducationRoster(emptyResponseTree(), home);
    const link = [{ questionnaireId: HOUSEHOLD_QUESTIONNAIRE_ID, responseId: 'hh-1', templateVersion: 1, tree: home }];
    assert.equal(shown(education, edu, 'read', memberPath('m-1'), link), true);
    home = applyAnswer(household, home, memberPath('m-1'), 'age', 2);
    assert.equal(edu.rosters.hh_roster?.[0]?.answers.age, undefined);
    assert.equal(shown(education, edu, 'read', memberPath('m-1'), [{ ...link[0], tree: home }]), false);
  });

  it('45-48 lookup inverse, lien épinglé et réactivation', () => {
    let home = addRosterRow(emptyResponseTree(), 'hh_roster', 'm-1', 'Awa');
    let edu = alignEducationRoster(emptyResponseTree(), home);
    edu = applyAnswer(education, edu, memberPath('m-1'), 'edu', '0002');
    edu = applyAnswer(education, edu, memberPath('m-1'), 'school_now', '01');
    const linked = [{
      questionnaireId: EDUCATION_QUESTIONNAIRE_ID,
      responseId: 'edu-1',
      templateVersion: 1,
      tree: edu,
    }];
    assert.equal(linked.length, 1);
    // Version 8: school transport is asked when a listed child goes to school.
    const transport = findQuestion(household, 'secschool_trans')!;
    const schooled = applyAnswer(household, home, memberPath('m-1'), 'child_school', '01');
    assert.equal(enablementOf(transport, contextFor(household, schooled, root, null)).status, 'pass');
    const notSchooled = applyAnswer(household, home, memberPath('m-1'), 'child_school', '00');
    assert.equal(enablementOf(transport, contextFor(household, notSchooled, root, null)).status, 'fail');
    home = setRosterRowActivity(home, 'hh_roster', 'm-1', false);
    edu = alignEducationRoster(edu, home);
    const inactive = rosterRows(edu, root, 'hh_roster')[0];
    assert.equal(inactive?.activity.reason, 'roster_source_removed');
    assert.equal(inactive?.answers.edu?.value, '0002');
    assert.equal(inactive?.answers.school_now?.value, '01');
    home = setRosterRowActivity(home, 'hh_roster', 'm-1', true);
    edu = alignEducationRoster(edu, home);
    const restored = rosterRows(edu, root, 'hh_roster')[0];
    assert.equal(restored?.activity.active, true);
    assert.equal(restored?.answers.edu?.value, '0002');
    const first = selectHouseholdSource(emptyResponseTree(), [
      { responseId: 'hh-old', templateVersion: 1, tree: home },
      { responseId: 'hh-new', templateVersion: 1, tree: addRosterRow(emptyResponseTree(), 'hh_roster', 'm-9', 'Autre') },
    ]);
    assert.equal(first.tree.meta?.linkedResponses?.household?.responseId, 'hh-old');
    const kept = selectHouseholdSource(first.tree, [
      { responseId: 'hh-new', templateVersion: 1, tree: addRosterRow(emptyResponseTree(), 'hh_roster', 'm-9', 'Autre') },
      { responseId: 'hh-old', templateVersion: 1, tree: home },
    ]);
    assert.equal(kept.tree.meta?.linkedResponses?.household?.responseId, 'hh-old');
    assert.equal(rosterRows(kept.tree, root, 'hh_roster').some((row) => row.rowId === 'm-9'), false);
  });
});

describe('planteur et distances en plages', () => {
  it('les anciennes versions mettent le planteur en tête de liste', () => {
    const seeded = seedPlanterRespondent(emptyResponseTree(), '  Awa Ndiaye ');
    const rows = rosterRows(seeded, root, 'hh_roster');
    assert.equal(rows[0]?.rowId, PLANTER_ROW_ID);
    assert.equal(rows[0]?.sourceValue, 'Awa Ndiaye');
    // Version 7 lists only the children: no respondent question.
    assert.equal(findQuestion(household, 'respondent'), null);
  });

  it('un brouillon déjà rempli n’est pas modifié', () => {
    const draft = addRosterRow(emptyResponseTree(), 'hh_roster', 'm-1', 'Awa');
    assert.equal(seedPlanterRespondent(draft, 'Koffi'), draft);
  });

  it('les distances du ménage sont des plages', () => {
    for (const key of ['tarrroad_km', 'inpmarket_km', 'primschool_km', 'secschool_km']) {
      const question = findQuestion(household, key)!;
      assert.equal(question.type, 'single_choice', key);
      assert.deepEqual(question.options.map((option) => option.stableKey), DISTANCE_RANGE_CODES, key);
    }
  });
});
