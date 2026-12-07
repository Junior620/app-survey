import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  displayLogin,
  loginIdToEmail,
  normalizeLoginId,
  resolveLoginEmail,
} from './loginIdentifier';

function idOf(input: string): string {
  const r = normalizeLoginId(input);
  assert.ok(r.ok, `expected ${input} to be accepted`);
  return r.loginId;
}

test('phone numbers ignore spaces, dots, dashes and the +225 prefix', () => {
  assert.equal(idOf('07 01 02 03 04'), '0701020304');
  assert.equal(idOf('07.01.02.03.04'), '0701020304');
  assert.equal(idOf('07-01-02-03-04'), '0701020304');
  assert.equal(idOf('+225 07 01 02 03 04'), '0701020304');
  assert.equal(idOf('00225 0701020304'), '0701020304');
  assert.equal(idOf('+33 6 12 34 56 78'), '33612345678');
});

test('short names are lower-cased and checked', () => {
  assert.equal(idOf('Kouassi.T'), 'kouassi.t');
  assert.equal(idOf('  agent_12 '), 'agent_12');
  assert.equal(normalizeLoginId('ab').ok, false);
  assert.equal(normalizeLoginId('kouamé').ok, false);
  assert.equal(normalizeLoginId('').ok, false);
  assert.equal(normalizeLoginId('0701').ok, false);
  assert.equal(normalizeLoginId('a@b.ci').ok, false);
});

test('sign-in input resolves to the same account however the number is typed', () => {
  const a = resolveLoginEmail('07 01 02 03 04');
  const b = resolveLoginEmail('+225 0701020304');
  assert.ok(a.ok && b.ok);
  assert.equal(a.email, b.email);
  assert.equal(a.email, loginIdToEmail('0701020304'));
});

test('real e-mails stay e-mails', () => {
  const r = resolveLoginEmail('  Agent@SCPB.ci ');
  assert.ok(r.ok);
  assert.equal(r.email, 'agent@scpb.ci');
  assert.equal(resolveLoginEmail('agent@').ok, false);
});

test('identifier accounts are shown by their identifier', () => {
  assert.equal(displayLogin(loginIdToEmail('0701020304')), '0701020304');
  assert.equal(displayLogin('agent@scpb.ci'), 'agent@scpb.ci');
  assert.equal(displayLogin(''), '');
});
