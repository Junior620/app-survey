import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { paginate } from './pagination';

const hundred = Array.from({ length: 100 }, (_, i) => i + 1);

describe('pagination des listes', () => {
  it('cuts 100 rows into 5 pages of 20', () => {
    const p2 = paginate(hundred, 2);
    assert.equal(p2.pageCount, 5);
    assert.deepEqual([p2.from, p2.to, p2.total], [21, 40, 100]);
    assert.equal(p2.items[0], 21);
    assert.equal(paginate(hundred, 5).items.length, 20);
  });

  it('keeps the page within bounds', () => {
    assert.equal(paginate(hundred, 9).page, 5);
    assert.equal(paginate(hundred, 0).page, 1);
    assert.equal(paginate(hundred.slice(0, 7), 3).page, 1);
  });

  it('an empty list is one empty page', () => {
    const empty = paginate([], 1);
    assert.deepEqual([empty.page, empty.pageCount, empty.from, empty.to], [1, 1, 0, 0]);
  });
});
