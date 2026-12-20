import {
  adapterFor,
  evaluateVisit,
  loadProtectionRuleSet,
  treeFromPayload,
  type ChildEvaluation,
  type TreeLike,
  type VisitEvaluation,
} from '@appsurvey/clmrs-engine/src/individual';

/**
 * Child protection at « Terminer » — pure part (no SQLite, testable with tsx).
 *
 * The result is NEVER shown to the agent: it is stored encrypted on the phone and sent to the
 * server, where the authorised staff (portal) see it. The agent only sees the neutral
 * acknowledgement below and the fixed « Procédure de protection » button.
 */

/** Same words for every survey, whatever the result. Tested: carries nothing about the child. */
export const NEUTRAL_ACK = {
  title: 'Enquête enregistrée',
  body: 'Réponse enregistrée sur ce téléphone. Elle sera envoyée à la prochaine synchronisation.',
} as const;

export function isProtectionInstrument(templateKey: string, templateVersion: string): boolean {
  return adapterFor(templateKey, templateVersion) !== null;
}

export type ProtectionContext = {
  accountId: string;
  siteId: string | null;
  responseId: string;
  responseRevision: number;
  templateKey: string;
  templateVersion: string;
  /** ISO date-time of the visit (submission time). */
  visitDate: string;
  /** Stored payload of the child survey ({ ...flat, meta: { answers, rosters, linkedResponses } }). */
  childPayload: unknown;
  /** Stored payload of the linked household response, or null when not on this phone. */
  householdPayload: unknown | null;
  householdResponseId: string | null;
  agriculturalPayload?: unknown | null;
};

export type LocalEvaluationRow = {
  id: string;
  accountId: string;
  siteId: string | null;
  responseId: string;
  responseRevision: number;
  memberRowId: string;
  ruleSetVersion: string;
  engineVersion: string;
  inputHash: string;
  resultatTravail: ChildEvaluation['resultatTravail'];
  prioriteProtection: ChildEvaluation['prioriteProtection'];
  completude: ChildEvaluation['completude'];
  evaluationJson: string;
};

export type ProtectionSubmission = {
  evaluation: VisitEvaluation;
  rows: LocalEvaluationRow[];
  outbox: { entityId: string; idempotencyKey: string; payload: Record<string, unknown> };
};

/** Linked household response id, as pinned by the child survey (meta.linkedResponses.household). */
export function linkedHouseholdId(payload: unknown): string | null {
  const meta = (payload as { meta?: { linkedResponses?: Record<string, { responseId?: string }> } } | null)?.meta;
  const id = meta?.linkedResponses?.household?.responseId;
  return typeof id === 'string' && id ? id : null;
}

/** One idempotency key per account, site, response, revision and rule-set version. */
export function protectionKey(ctx: Pick<ProtectionContext, 'accountId' | 'siteId' | 'responseId' | 'responseRevision'>, ruleSetVersion: string): string {
  return ['protection', ctx.accountId, ctx.siteId ?? '-', ctx.responseId, ctx.responseRevision, ruleSetVersion].join(':');
}

const asTree = (payload: unknown): TreeLike | null => (payload ? treeFromPayload(payload) : null);

/** Evaluate every child of the visit and prepare the local rows and the single outbox entry. Throws on engine failure. */
export function buildProtectionSubmission(ctx: ProtectionContext): ProtectionSubmission {
  const ruleSet = loadProtectionRuleSet();
  const childTree = asTree(ctx.childPayload);
  if (!childTree) throw new Error('Réponse enfant illisible.');
  const evaluation = evaluateVisit({
    templateKey: ctx.templateKey,
    templateVersion: ctx.templateVersion,
    responseId: ctx.responseId,
    responseRevision: ctx.responseRevision,
    visitDate: ctx.visitDate,
    childTree,
    householdTree: asTree(ctx.householdPayload),
    agriculturalTree: asTree(ctx.agriculturalPayload ?? null),
    ruleSet,
  });
  const key = protectionKey(ctx, evaluation.ruleSetVersion);
  const rows: LocalEvaluationRow[] = evaluation.enfants.map((c) => ({
    id: `${key}:${c.memberRowId}`,
    accountId: ctx.accountId,
    siteId: ctx.siteId,
    responseId: ctx.responseId,
    responseRevision: ctx.responseRevision,
    memberRowId: c.memberRowId,
    ruleSetVersion: evaluation.ruleSetVersion,
    engineVersion: evaluation.engineVersion,
    inputHash: c.inputHash,
    resultatTravail: c.resultatTravail,
    prioriteProtection: c.prioriteProtection,
    completude: c.completude,
    evaluationJson: JSON.stringify(c),
  }));
  return {
    evaluation,
    rows,
    outbox: {
      entityId: key,
      idempotencyKey: key,
      payload: {
        siteId: ctx.siteId,
        responseId: ctx.responseId,
        responseRevision: ctx.responseRevision,
        householdResponseId: ctx.householdResponseId,
        templateKey: ctx.templateKey,
        templateVersion: ctx.templateVersion,
        visitDate: ctx.visitDate,
        evaluation,
      },
    },
  };
}

/** Minimal transaction surface (expo-sqlite's runAsync), so this can be tested with a fake. */
export type ProtectionTx = {
  runAsync(sql: string, params: unknown[]): Promise<unknown>;
};
export type Enqueue = (
  tx: ProtectionTx,
  entityId: string,
  payload: Record<string, unknown>,
  idempotencyKey: string
) => Promise<unknown>;

/**
 * Inside the survey's own transaction: store the provisional evaluation and queue it; or, when the
 * engine fails, store a retry job (the survey itself stays saved). Never a synthetic child.
 */
export async function saveProtectionInTx(
  tx: ProtectionTx,
  ctx: ProtectionContext,
  enqueue: Enqueue,
  now: string,
  build: (c: ProtectionContext) => ProtectionSubmission = buildProtectionSubmission
): Promise<'queued' | 'retry'> {
  let submission: ProtectionSubmission;
  try {
    submission = build(ctx);
  } catch (e) {
    await tx.runAsync(
      `INSERT INTO child_protection_retry (response_id, account_id, revision, last_error, attempts, created_at, updated_at)
       VALUES (?, ?, ?, ?, 0, ?, ?)
       ON CONFLICT(response_id) DO UPDATE SET revision = excluded.revision, last_error = excluded.last_error, updated_at = excluded.updated_at`,
      [ctx.responseId, ctx.accountId, ctx.responseRevision, e instanceof Error ? e.message.slice(0, 300) : 'erreur', now, now]
    );
    return 'retry';
  }
  for (const r of submission.rows) {
    await tx.runAsync(
      `INSERT OR IGNORE INTO child_protection_evaluations (
         id, account_id, site_id, response_id, response_revision, member_row_id, rule_set_version,
         engine_version, input_hash, resultat_travail, priorite_protection, completude, evaluation_json, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        r.id, r.accountId, r.siteId, r.responseId, r.responseRevision, r.memberRowId, r.ruleSetVersion,
        r.engineVersion, r.inputHash, r.resultatTravail, r.prioriteProtection, r.completude, r.evaluationJson, now,
      ]
    );
  }
  await enqueue(tx, submission.outbox.entityId, submission.outbox.payload, submission.outbox.idempotencyKey);
  await tx.runAsync(`DELETE FROM child_protection_retry WHERE response_id = ?`, [ctx.responseId]);
  return 'queued';
}
