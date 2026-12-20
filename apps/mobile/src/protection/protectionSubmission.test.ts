import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildProtectionSubmission,
  isProtectionInstrument,
  linkedHouseholdId,
  NEUTRAL_ACK,
  protectionKey,
  saveProtectionInTx,
  type ProtectionContext,
  type ProtectionTx,
} from './protectionSubmission';
import { PROTECTION_PROCEDURE } from './procedure';

// Fictional data only.
const ans = (value: unknown) => ({ value, activity: { active: true, reason: null } });
const row = (rowId: string, answers: Record<string, unknown>) => ({
  rowId,
  sourceValue: rowId,
  activity: { active: true },
  answers: Object.fromEntries(Object.entries(answers).map(([k, v]) => [k, ans(v)])),
  rosters: {},
});
const stored = (rows: ReturnType<typeof row>[], linked?: string) => ({
  flat: 1,
  meta: {
    responseShape: 'hierarchical',
    answers: {},
    rosters: { hh_roster: rows },
    ...(linked ? { linkedResponses: { household: { questionnaireId: 'enquete-menage', responseId: linked, templateVersion: 9 } } } : {}),
  },
});

const ctx = (over: Partial<ProtectionContext> = {}): ProtectionContext => ({
  accountId: 'compte-fictif',
  siteId: 'site-fictif',
  responseId: 'reponse-fictive',
  responseRevision: 1,
  templateKey: 'protection-enfant-travail',
  templateVersion: '5',
  visitDate: '2026-12-10T09:00:00.000Z',
  childPayload: stored([row('a', { cl_school_now: '1', cl_work_12m: ['HK'] }), row('b', { cl_school_now: '1', cl_work_12m: ['none'] })], 'menage-fictif'),
  householdPayload: stored([row('a', { age: 12 }), row('b', { age: 9 })]),
  householdResponseId: 'menage-fictif',
  ...over,
});

class FakeTx implements ProtectionTx {
  sql: Array<{ sql: string; params: unknown[] }> = [];
  async runAsync(sql: string, params: unknown[]) {
    this.sql.push({ sql, params });
  }
}

describe('protection au moment de « Terminer »', () => {
  it('reconnaît le questionnaire travail, pas l’enquête agricole', () => {
    assert.equal(isProtectionInstrument('protection-enfant-travail', '5'), true);
    assert.equal(isProtectionInstrument('enquete-annuelle-exploitation', '15'), false);
    assert.equal(linkedHouseholdId(ctx().childPayload), 'menage-fictif');
  });

  it('une évaluation par enfant, une seule entrée d’envoi par visite, clé stable', () => {
    const s = buildProtectionSubmission(ctx());
    assert.deepEqual(s.rows.map((r) => r.memberRowId), ['a', 'b']);
    assert.equal(s.outbox.idempotencyKey, protectionKey(ctx(), s.evaluation.ruleSetVersion));
    assert.equal(s.outbox.idempotencyKey, 'protection:compte-fictif:site-fictif:reponse-fictive:1:CM-PE/2026.0-draft');
    assert.equal(buildProtectionSubmission(ctx()).outbox.idempotencyKey, s.outbox.idempotencyKey);
    assert.notEqual(buildProtectionSubmission(ctx({ responseRevision: 2 })).outbox.idempotencyKey, s.outbox.idempotencyKey);
    assert.ok(!JSON.stringify(s).includes('unknown-child'));
  });

  it('ménage absent du téléphone : vérification d’identité, aucun enfant fictif', () => {
    const s = buildProtectionSubmission(ctx({ householdPayload: null }));
    assert.equal(s.rows.length, 0);
    assert.equal(s.evaluation.verificationsIdentite.length, 2);
  });

  it('dans la transaction : évaluations puis envoi ; panne du moteur → travail à reprendre, sans envoi', async () => {
    const tx = new FakeTx();
    const queued: string[] = [];
    const result = await saveProtectionInTx(tx, ctx(), async (_tx, _id, _p, key) => queued.push(key), '2026-12-10T09:00:00.000Z');
    assert.equal(result, 'queued');
    assert.equal(tx.sql.filter((s) => s.sql.includes('child_protection_evaluations')).length, 2);
    assert.equal(queued.length, 1);

    const failing = new FakeTx();
    const none: string[] = [];
    const retry = await saveProtectionInTx(failing, ctx(), async (_t, _i, _p, k) => none.push(k), 'now', () => {
      throw new Error('panne simulée');
    });
    assert.equal(retry, 'retry');
    assert.equal(none.length, 0);
    assert.ok(failing.sql[0]!.sql.includes('child_protection_retry'));
  });

  it('l’agent ne voit rien du résultat : accusé et procédure fixes', () => {
    const shown = JSON.stringify([NEUTRAL_ACK, PROTECTION_PROCEDURE]);
    for (const word of ['PE0', 'INDICES', 'ELEVEE', 'IMMEDIATE', 'priorit', 'signal', 'alerte', 'Alerte']) {
      assert.ok(!shown.includes(word), word);
    }
  });
});
