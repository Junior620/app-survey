import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildAnnualExploitationSnapshot } from '../annual/exploitationAgricole';
import { contextFor, evaluateExpr, findQuestion, UNKNOWN_CODE } from '../ruleEngine';
import { addRosterRow, emptyResponseTree, writeAnswer, setRosterRowActivity } from '../responseTree';
import { householdMembers, usesHouseholdMembers } from './householdLink';
import { specialAnswer } from '../specialValues';

const member = (rowId: string) => ({ level: 'nested' as const, parcelId: null, rosterKey: 'hh_roster', rowId });

describe('membres du ménage pour l’enquête annuelle', () => {
  it('reprend les membres actifs avec leur âge', () => {
    let tree = emptyResponseTree();
    tree = addRosterRow(tree, 'hh_roster', 'planteur', 'Jean');
    tree = addRosterRow(tree, 'hh_roster', 'm2', 'Awa');
    tree = addRosterRow(tree, 'hh_roster', 'm3', 'Paul');
    tree = writeAnswer(tree, member('planteur'), 'age', 45);
    tree = writeAnswer(tree, member('m2'), 'age', specialAnswer(UNKNOWN_CODE));
    tree = setRosterRowActivity(tree, 'hh_roster', 'm3', false);
    assert.deepEqual(householdMembers(tree), [
      { member_code: 'planteur', display_name: 'Jean', age: 45 },
      { member_code: 'm2', display_name: 'Awa', age: UNKNOWN_CODE },
    ]);
    assert.deepEqual(householdMembers(null), []);
  });

  it('« Qui décide de la vente ? » propose les membres de 6 ans et plus', () => {
    const annual = buildAnnualExploitationSnapshot();
    assert.equal(usesHouseholdMembers(annual), true);
    let household = emptyResponseTree();
    household = addRosterRow(household, 'hh_roster', 'planteur', 'Jean');
    household = addRosterRow(household, 'hh_roster', 'bebe', 'Bébé');
    household = writeAnswer(household, member('planteur'), 'age', 45);
    household = writeAnswer(household, member('bebe'), 'age', 2);
    const members = householdMembers(household);
    const question = findQuestion(annual, 'who_sell')!;
    const eligible = members.filter(
      (m) =>
        evaluateExpr(
          question.optionFilter!,
          contextFor(annual, emptyResponseTree(), { level: 'root' }, null, {
            optionCode: m.member_code,
            externalRosters: { hh_roster: members },
          })
        ).status === 'pass'
    );
    assert.deepEqual(eligible.map((m) => m.member_code), ['planteur']);
  });
});

describe('ménage version 7 : seuls les enfants sont listés', () => {
  it('le planteur est quand même proposé pour « Qui décide de la vente ? »', () => {
    let household = emptyResponseTree();
    household = addRosterRow(household, 'hh_roster', 'e1', 'Awa');
    household = writeAnswer(household, member('e1'), 'age', 12);
    assert.deepEqual(householdMembers(household, { name: 'Jean Kouam', age: 45 }), [
      { member_code: 'planteur', display_name: 'Jean Kouam', age: 45 },
      { member_code: 'e1', display_name: 'Awa', age: 12 },
    ]);
    assert.equal(householdMembers(null, { name: 'Jean', age: null })[0].age, UNKNOWN_CODE);
  });

  it('un ancien ménage qui liste déjà le planteur ne le double pas', () => {
    let household = emptyResponseTree();
    household = addRosterRow(household, 'hh_roster', 'planteur', 'Jean');
    household = writeAnswer(household, member('planteur'), 'age', 45);
    assert.equal(householdMembers(household, { name: 'Jean', age: 45 }).length, 1);
  });
});
