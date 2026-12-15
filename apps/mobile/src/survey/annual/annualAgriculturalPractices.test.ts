import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { buildAnnualExploitationSnapshot } from './exploitationAgricole';
import { COCOA_QUESTION_KEYS } from './annualCommercialisation';
import { PRACTICE_QUESTION_KEYS, PRACTICE_REMOVED_KEYS, TREE_SPECIES_OPTIONS } from './annualAgriculturalPractices';
import { planAnnualVersionRows } from './annualPublishPlan';
import {
  applyAnswer,
  collectDeveloperDiagnostics,
  collectUserFacing,
  computedValue,
  contextFor,
  enablementOf,
  evaluateExpr,
  findQuestion,
  questionSelf,
  walkQuestions,
} from '../ruleEngine';
import {
  addParcel,
  emptyResponseTree,
  findParcel,
  rosterRows,
  snapshotForResponse,
  type AnswerPath,
  type ResponseTree,
} from '../responseTree';
import { specialAnswer } from '../specialValues';

const definition = buildAnnualExploitationSnapshot();
const root: AnswerPath = { level: 'root' };
const EXCLUDED = ['trees_pos', 'trees_neg', 'insect_count', 'insect_record', 'agroforestry_roster', 'erosion_roster', 'pest_roster', 'disease_roster'];
const v3Raw = readFileSync(new URL('./fixtures/enquete-annuelle-v3.json', import.meta.url), 'utf8');
const v4Raw = readFileSync(new URL('./fixtures/enquete-annuelle-v4.json', import.meta.url), 'utf8');

function parcelPath(id: string): AnswerPath {
  return { level: 'parcel', parcelId: id };
}

function treeRow(id: string): AnswerPath {
  return { level: 'nested', parcelId: null, rosterKey: 'tree_roster', rowId: id };
}

function withCrop(codes: string[] | null, id = 'parcel-a'): ResponseTree {
  let tree = addParcel(emptyResponseTree(), id, 'Champ');
  if (codes) tree = applyAnswer(definition, tree, parcelPath(id), 'crop', codes);
  return tree;
}

function cacao(): ResponseTree {
  return withCrop(['00003']);
}

function sectionResult(tree: ResponseTree) {
  const section = definition.sections.find((item) => item.id === 'pratiques');
  assert.ok(section?.enablement);
  return evaluateExpr(section.enablement, contextFor(definition, tree, root, null));
}

function shown(key: string, tree: ResponseTree, path: AnswerPath = root): boolean {
  const question = findQuestion(definition, key);
  assert.ok(question, key);
  const self = questionSelf(question, tree, path, definition);
  return enablementOf(question, contextFor(definition, tree, path, self, { question })).status === 'pass';
}

function messages(key: string, tree: ResponseTree, kind: 'validationRules' | 'warningRules', path: AnswerPath = root): string[] {
  const question = findQuestion(definition, key)!;
  return collectUserFacing(definition, tree, path, question, kind, 'fr');
}

function reviews(tree: ResponseTree): string[] {
  return collectDeveloperDiagnostics(definition, tree).flatMap((item) =>
    item.evaluation.status === 'unresolved' && item.evaluation.reason === 'SOURCE_RULE_REVIEW_REQUIRED'
      ? [item.evaluation.dependency ?? '']
      : []
  );
}

function openTrees(types: string[]): ResponseTree {
  return applyAnswer(definition, cacao(), root, 'tree_type', types);
}

describe('pratiques agricoles et agroforestières', () => {
  it('45. le snapshot V4 figé garde ses 47 pratiques, la v15 en pose 23', () => {
    assert.equal(PRACTICE_QUESTION_KEYS.length, 23);
    const previous = JSON.parse(v3Raw) as { versionNumber: number; sections: typeof definition.sections };
    const frozen = JSON.parse(v4Raw) as { versionNumber: number; sections: typeof definition.sections; computedVariables?: Array<{ stableKey: string }>; reservations?: string[] };
    assert.equal(frozen.versionNumber, 4);
    const before = walkQuestions(previous.sections).map((question) => question.stableKey);
    const frozenKeys = walkQuestions(frozen.sections).map((question) => question.stableKey);
    const v4Practices = frozenKeys.filter((key) => !before.includes(key));
    assert.equal(v4Practices.length, 47);
    for (const key of PRACTICE_REMOVED_KEYS) assert.ok(v4Practices.includes(key), key);
    for (const key of EXCLUDED) assert.equal(frozenKeys.includes(key), false, key);
    assert.equal(frozenKeys.includes('tree_roster'), false);
    assert.equal(frozenKeys.includes('hunting_mths'), false);
    assert.equal(frozen.computedVariables?.some((item) => item.stableKey === 'trees_rev'), true);
    assert.equal(frozen.reservations?.includes('TREE_SPECIES_OPTIONS_INCOMPLETE'), true);
    const live = walkQuestions(definition.sections).map((question) => question.stableKey);
    for (const key of PRACTICE_QUESTION_KEYS) assert.ok(live.includes(key), key);
    for (const key of PRACTICE_REMOVED_KEYS) assert.equal(live.includes(key), false, key);
  });

  it('1-3 le cacao est tri-state', () => {
    assert.equal(sectionResult(emptyResponseTree()).status, 'fail');
    assert.equal(sectionResult(withCrop(['00007'])).status, 'fail');
    assert.equal(sectionResult(cacao()).status, 'pass');
    let pending = withCrop(['00007'], 'parcel-a');
    pending = addParcel(pending, 'parcel-b', 'Autre');
    assert.equal(sectionResult(pending).status, 'unresolved');
  });

  it('4-11 arbres : une seule question de types, « Aucun arbre » sans ligne', () => {
    let tree = cacao();
    assert.equal(shown('tree_type', tree), true);
    tree = applyAnswer(definition, tree, root, 'tree_type', ['000']);
    assert.equal(rosterRows(tree, root, 'tree_roster').filter((row) => row.activity.active).length, 0);
    tree = applyAnswer(definition, tree, root, 'tree_type', ['001', '003']);
    const rows = rosterRows(tree, root, 'tree_roster').filter((row) => row.activity.active);
    assert.deepEqual(rows.map((row) => row.rowId).sort(), ['001', '003']);
    tree = applyAnswer(definition, tree, treeRow('001'), 'tree_nr', 4);
    tree = applyAnswer(definition, tree, root, 'tree_type', ['003']);
    const hidden = rosterRows(tree, root, 'tree_roster').find((row) => row.rowId === '001');
    assert.equal(hidden?.activity.reason, 'roster_source_removed');
    assert.equal(hidden?.answers.tree_nr?.value, 4);
    tree = applyAnswer(definition, tree, root, 'tree_type', ['001', '003']);
    const restored = rosterRows(tree, root, 'tree_roster').find((row) => row.rowId === '001');
    assert.equal(restored?.activity.active, true);
    assert.equal(restored?.answers.tree_nr?.value, 4);
    tree = applyAnswer(definition, tree, treeRow('003'), 'tree_nr', 0);
    assert.ok(messages('tree_nr', tree, 'validationRules', treeRow('003')).some((message) => message.includes('supérieure à 0')));
    tree = applyAnswer(definition, tree, treeRow('003'), 'tree_nr', specialAnswer(9888));
    assert.equal(messages('tree_nr', tree, 'validationRules', treeRow('003')).some((message) => message.includes('supérieure à 0')), false);
    assert.equal(shown('treesplant_share', tree, treeRow('001')), true);
    assert.deepEqual(findQuestion(definition, 'treesplant_share')?.options.length, 4);
  });

  it('12-20 espèces et vente demandées pour chaque type d’arbre', () => {
    let tree = openTrees(['001', '006']);
    assert.equal(shown('tree_species', tree, treeRow('001')), true);
    assert.equal(shown('tree_species', tree, treeRow('006')), true);
    assert.equal(shown('tree_rev', tree, treeRow('001')), true);
    assert.equal(shown('tree_rev', tree, treeRow('006')), false);
    tree = applyAnswer(definition, tree, treeRow('001'), 'tree_species', ['999']);
    assert.equal(shown('tree_species_oth', tree, treeRow('001')), true);
    tree = applyAnswer(definition, tree, treeRow('001'), 'tree_rev', 0);
    assert.equal(messages('tree_rev', tree, 'validationRules', treeRow('001')).length, 0);
    const codes = TREE_SPECIES_OPTIONS.map((option) => option.stableKey);
    assert.deepEqual(codes, ['001', '002', '003', '004', '005', '006', '007', '008', '009', '010', '011', '012', '013', '014', '015', '016', '999']);
  });

  it('21-32 pratiques, intrants et ravageurs', () => {
    let tree = cacao();
    tree = applyAnswer(definition, tree, root, 'erosion_control', ['999']);
    assert.equal(shown('erosion_control_oth', tree), true);
    assert.equal(findQuestion(definition, 'erosion_control')?.options.some((option) => option.isExclusive), false);
    assert.equal(shown('mulch_type', tree), true);
    assert.equal(findQuestion(definition, 'mulch_type')?.options[0]?.label, 'Pas de paillage');
    tree = applyAnswer(definition, tree, root, 'seedling', ['999']);
    assert.equal(shown('seedling_oth', tree), true);
    tree = applyAnswer(definition, tree, parcelPath('parcel-a'), 'inpused', ['05']);
    tree = applyAnswer(definition, tree, root, 'weeding', ['002']);
    assert.equal(messages('weeding', tree, 'validationRules').length, 0);
    tree = applyAnswer(definition, tree, parcelPath('parcel-a'), 'inpused', ['01']);
    assert.ok(messages('weeding', tree, 'validationRules').some((message) => message.includes('herbicides')));
    tree = applyAnswer(definition, tree, parcelPath('parcel-a'), 'inpused', null);
    assert.equal(messages('weeding', tree, 'validationRules').length, 0);
    const weeding = findQuestion(definition, 'weeding')!;
    const pending = evaluateExpr(weeding.validationRules![0].assertion, contextFor(definition, tree, root, ['002'], { question: weeding }));
    assert.equal(pending.status, 'unresolved');
  });

  it('33-41 ravageurs et maladies : une question photos, une gravité, un moyen de lutte', () => {
    const photos = findQuestion(definition, 'pests_photos')!;
    assert.deepEqual(photos.options.map((o) => o.stableKey), ['SS', 'MI', 'PB', '002', '003', 'D03', 'D04', 'D05', '999', '000']);
    assert.equal(photos.options.find((o) => o.stableKey === '000')?.isExclusive, true);
    assert.deepEqual(Object.keys(photos.config.optionImages ?? {}), ['SS', 'MI', 'PB']);
    let tree = applyAnswer(definition, cacao(), root, 'pests_photos', ['000']);
    assert.equal(shown('pests_eff', tree), false);
    tree = applyAnswer(definition, tree, root, 'pests_photos', ['D04']);
    assert.equal(shown('pests_eff', tree), true);
    assert.equal(shown('pests_photos_mgt', tree), true);
    tree = applyAnswer(definition, tree, root, 'pests_photos_mgt', ['999']);
    assert.equal(shown('pests_photos_mgt_oth', tree), true);
    assert.equal(findQuestion(definition, 'pests_photos_mgt')?.options.find((o) => o.stableKey === '000')?.isExclusive, true);
    tree = applyAnswer(definition, tree, parcelPath('parcel-a'), 'inpused', ['03', '04']);
    tree = applyAnswer(definition, tree, root, 'pests_photos_mgt', ['001', '002']);
    assert.equal(messages('pests_photos_mgt', tree, 'validationRules').length, 0);
    tree = applyAnswer(definition, tree, parcelPath('parcel-a'), 'inpused', ['01']);
    const errs = messages('pests_photos_mgt', tree, 'validationRules');
    assert.ok(errs.some((message) => message.includes('pesticides')));
    assert.ok(errs.some((message) => message.includes('fongicides')));
    const keys = walkQuestions(definition.sections).map((question) => question.stableKey);
    assert.equal(keys.includes('insect_count'), false);
    assert.equal(keys.includes('insect_record'), false);
  });

  it('44 et 50 les snapshots V2 et V3 restent immuables', () => {
    const v2Body = '{"version":2,"frozen":true}';
    const rows = planAnnualVersionRows(
      [
        { versionNumber: 2, state: 'published', definitionJson: v2Body },
        { versionNumber: 3, state: 'published', definitionJson: v3Raw },
        { versionNumber: 4, state: 'published', definitionJson: v4Raw },
      ],
      '{"version":4}'
    );
    const v2 = rows.find((row) => row.versionNumber === 2)!;
    const v3 = rows.find((row) => row.versionNumber === 3)!;
    const v4 = rows.find((row) => row.versionNumber === 4)!;
    assert.equal(v2.state, 'superseded');
    assert.equal(v2.definitionJson, v2Body);
    assert.equal(v3.state, 'superseded');
    assert.equal(v3.definitionJson, v3Raw);
    assert.equal(v4.state, 'superseded');
    assert.equal(v4.definitionJson, v4Raw);
    const loaded = snapshotForResponse(
      rows.map((row) => ({ versionNumber: row.versionNumber, state: row.state, body: row.definitionJson })),
      3
    );
    assert.equal(loaded?.body, v3Raw);
    const frozen = JSON.parse(v3Raw) as { versionNumber: number; sections: typeof definition.sections };
    assert.equal(frozen.versionNumber, 3);
    const frozenKeys = walkQuestions(frozen.sections).map((question) => question.stableKey);
    for (const key of COCOA_QUESTION_KEYS) assert.ok(frozenKeys.includes(key), key);
    assert.equal(COCOA_QUESTION_KEYS.every((key) => frozenKeys.includes(key)), true);
    // v15 removed coop_mem, ferment_stir and dry_stir from the live list; V3 keeps them.
    const v3Cocoa: readonly string[] = [...COCOA_QUESTION_KEYS, 'coop_mem', 'ferment_stir', 'dry_stir'];
    assert.equal(frozenKeys.filter((key) => v3Cocoa.includes(key)).length, 31);
    assert.equal(frozenKeys.includes('trees_incoc'), false);
  });

  it('46-49 revenu des arbres, intrant inactif et roster 999', () => {
    let tree = openTrees(['001', '003']);
    tree = applyAnswer(definition, tree, treeRow('001'), 'tree_rev', 80000);
    tree = applyAnswer(definition, tree, treeRow('003'), 'tree_rev', 5000);
    let revenue = computedValue(definition, tree, root, 'trees_rev');
    assert.equal(revenue.status === 'value' && revenue.value, 85000);
    tree = applyAnswer(definition, tree, root, 'tree_type', ['003']);
    revenue = computedValue(definition, tree, root, 'trees_rev');
    assert.equal(revenue.status === 'value' && revenue.value, 5000);
    tree = cacao();
    tree = applyAnswer(definition, tree, parcelPath('parcel-a'), 'inpused', ['05']);
    tree = applyAnswer(definition, tree, root, 'weeding', ['002']);
    const parcel = findParcel(tree, 'parcel-a');
    assert.ok(parcel?.answers.inpused);
    parcel!.answers.inpused.activity = { active: false, reason: 'branch_hidden' };
    assert.ok(messages('weeding', tree, 'validationRules').some((message) => message.includes('herbicides')));
    tree = openTrees(['001', '999']);
    const ids = rosterRows(tree, root, 'tree_roster').filter((row) => row.activity.active).map((row) => row.rowId).sort();
    assert.deepEqual(ids, ['001', '999']);
    assert.ok(reviews(tree).includes('tree_roster.enablement'));
    assert.equal(messages('tree_type', tree, 'warningRules').some((message) => message.includes('999')), false);
  });
});
