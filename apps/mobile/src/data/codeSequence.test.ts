import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CODE_PREFIX, nextSequentialCode } from '@appsurvey/shared/src/codes/codeSequence';

describe('nextSequentialCode', () => {
  it('starts at 1 when nothing uses the prefix yet', () => {
    assert.equal(nextSequentialCode(CODE_PREFIX.site, []), 'SITE1');
    // The production site « C » was typed by hand: it does not count.
    assert.equal(nextSequentialCode(CODE_PREFIX.site, ['C']), 'SITE1');
  });

  it('follows the highest number, not the count', () => {
    assert.equal(nextSequentialCode(CODE_PREFIX.secteur, ['S1']), 'S2');
    assert.equal(nextSequentialCode(CODE_PREFIX.secteur, ['S1', 'S4', 'S2']), 'S5');
  });

  it('reads codes written with a dash, a space, zeros or small letters', () => {
    assert.equal(nextSequentialCode(CODE_PREFIX.cooperative, ['coop-02', 'COOP 7', ' COOP003 ']), 'COOP8');
  });

  it('ignores empty codes and other prefixes', () => {
    assert.equal(nextSequentialCode(CODE_PREFIX.cooperative, ['', null, undefined, 'C1', 'SITE9']), 'COOP1');
    // « S » must not read « SITE9 » or « SUD2 » as sector numbers.
    assert.equal(nextSequentialCode(CODE_PREFIX.secteur, ['SITE9', 'SUD2', 'S3']), 'S4');
  });
});
