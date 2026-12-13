import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { randomReadingItems } from './readingCard';

describe('cartes de lecture (G1, G5)', () => {
  it('tire 3 lettres majuscules différentes', () => {
    for (let i = 0; i < 50; i += 1) {
      const items = randomReadingItems('letters');
      assert.equal(items.length, 3);
      assert.equal(new Set(items).size, 3);
      assert.ok(items.every((item) => /^[A-Z]$/.test(item)));
    }
  });

  it('tire 3 chiffres différents', () => {
    const items = randomReadingItems('digits');
    assert.equal(new Set(items).size, 3);
    assert.ok(items.every((item) => /^[0-9]$/.test(item)));
  });

  it('suit le hasard fourni (aléatoire, pas toujours les mêmes)', () => {
    assert.deepEqual(randomReadingItems('digits', 3, () => 0), ['0', '1', '2']);
    assert.deepEqual(randomReadingItems('digits', 3, () => 0.999), ['9', '8', '7']);
  });
});
