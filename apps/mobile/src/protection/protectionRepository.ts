import { getDatabase, nowIso, runTransaction, type DbTx } from '../data/db';
import { enqueueOutboxInTx } from '../data/repositories/outboxRepository';
import {
  isProtectionInstrument,
  linkedHouseholdId,
  saveProtectionInTx,
  type ProtectionContext,
  type ProtectionTx,
} from './protectionSubmission';

/** Agricultural survey of the same planter: read only for « à vérifier » context hints. */
const AGRICULTURAL_TEMPLATE = 'enquete-annuelle-exploitation';

type ResponseRow = {
  id: string;
  account_id: string;
  site_id: string | null;
  template_key: string;
  template_version: string;
  target_id: string | null;
  campaign_id: string | null;
  revision: number;
  payload_json: string | null;
  updated_at: string;
};

const parse = (json: string | null | undefined): unknown => {
  if (!json) return null;
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
};

/** Everything the engine needs for one submitted child survey, read inside the transaction. */
export async function protectionContextInTx(tx: DbTx, accountId: string, responseId: string): Promise<ProtectionContext | null> {
  const r = await tx.getFirstAsync<ResponseRow>(
    `SELECT id, account_id, site_id, template_key, template_version, target_id, campaign_id, revision, payload_json, updated_at
     FROM survey_responses WHERE id = ? AND account_id = ?`,
    [responseId, accountId]
  );
  if (!r || !isProtectionInstrument(r.template_key, r.template_version)) return null;
  const childPayload = parse(r.payload_json);
  const householdResponseId = linkedHouseholdId(childPayload);
  const household = householdResponseId
    ? await tx.getFirstAsync<{ payload_json: string | null }>(`SELECT payload_json FROM survey_responses WHERE id = ?`, [householdResponseId])
    : null;
  const agricultural = r.target_id
    ? await tx.getFirstAsync<{ payload_json: string | null }>(
        `SELECT payload_json FROM survey_responses
         WHERE template_key = ? AND target_id = ? AND business_status = 'submitted'
           AND (campaign_id IS ? OR ? IS NULL)
         ORDER BY updated_at DESC LIMIT 1`,
        [AGRICULTURAL_TEMPLATE, r.target_id, r.campaign_id, r.campaign_id]
      )
    : null;
  return {
    accountId,
    siteId: r.site_id,
    responseId: r.id,
    responseRevision: r.revision,
    templateKey: r.template_key,
    templateVersion: r.template_version,
    visitDate: r.updated_at,
    childPayload,
    householdPayload: parse(household?.payload_json),
    householdResponseId,
    agriculturalPayload: parse(agricultural?.payload_json),
  };
}

/** Run inside the survey's own transaction, right after the response row is written. */
export async function recordChildProtectionInTx(tx: DbTx, accountId: string, responseId: string): Promise<'queued' | 'retry' | 'skipped'> {
  const ctx = await protectionContextInTx(tx, accountId, responseId);
  if (!ctx) return 'skipped';
  return saveProtectionInTx(
    tx as unknown as ProtectionTx,
    ctx,
    (t, entityId, payload, key) =>
      enqueueOutboxInTx(t as unknown as DbTx, accountId, 'child_protection', entityId, 'create', payload, ctx.responseRevision, null, key),
    nowIso()
  );
}

/** Retry the evaluations the engine could not finish at « Terminer » (called before each push). */
export async function retryPendingProtection(accountId: string): Promise<number> {
  const db = await getDatabase();
  const jobs = await db.getAllAsync<{ response_id: string; attempts: number }>(
    `SELECT response_id, attempts FROM child_protection_retry WHERE account_id = ? AND attempts < 20 ORDER BY created_at ASC LIMIT 20`,
    [accountId]
  );
  let done = 0;
  for (const job of jobs) {
    let outcome: 'queued' | 'retry' | 'skipped' = 'retry';
    try {
      await runTransaction(db, async (tx) => {
        outcome = await recordChildProtectionInTx(tx, accountId, job.response_id);
        if (outcome === 'skipped') await tx.runAsync(`DELETE FROM child_protection_retry WHERE response_id = ?`, [job.response_id]);
      });
    } catch {
      outcome = 'retry';
    }
    if (outcome === 'retry') {
      await db.runAsync(`UPDATE child_protection_retry SET attempts = attempts + 1, updated_at = ? WHERE response_id = ?`, [nowIso(), job.response_id]);
    } else {
      done += 1;
    }
  }
  return done;
}
