import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { groupByInitial, planterDisplayName, sortByPlanterName } from './planterSort';

describe('ordre alphabétique des planteurs', () => {
  it('trie sur le nom affiché, sans tenir compte des majuscules ni des accents', () => {
    const rows = [
      { prenoms: 'paul', nom: 'ZE', code: 'A3' },
      { prenoms: 'Émile', nom: 'NGO', code: 'A1' },
      { prenoms: 'Awa', nom: 'BELLO', code: 'A2' },
      { prenoms: 'Eric', nom: 'MBA', code: 'A4' },
      { prenoms: '', nom: '', code: 'B9' },
    ];
    assert.deepEqual(sortByPlanterName(rows).map(planterDisplayName), ['Awa BELLO', 'B9', 'Émile NGO', 'Eric MBA', 'paul ZE']);
  });

  it('ne modifie pas la liste reçue', () => {
    const rows = [{ prenoms: 'B', nom: '' }, { prenoms: 'A', nom: '' }];
    sortByPlanterName(rows);
    assert.equal(rows[0]!.prenoms, 'B');
  });
});

describe('groupByInitial', () => {
  it('cuts the sorted names into letter groups, accents folded, others last', () => {
    const groups = groupByInitial([
      { prenoms: 'Émile', nom: 'Kouadio', code: 'P3' },
      { prenoms: 'Awa', nom: 'Traoré', code: 'P1' },
      { prenoms: 'eric', nom: 'N’Guessan', code: 'P2' },
      { prenoms: '', nom: '', code: '007' },
      { prenoms: 'Brice', nom: 'Yao', code: 'P4' },
    ]);
    assert.deepEqual(groups.map((g) => g.title), ['A', 'B', 'E', '#']);
    assert.deepEqual(groups[2]!.data.map((p) => p.code), ['P3', 'P2']);
  });
});
