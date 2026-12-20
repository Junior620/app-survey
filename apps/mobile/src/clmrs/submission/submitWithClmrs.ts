import type { SurveyAnswerMap } from '@appsurvey/shared';
import { getDatabase, newId, nowIso, runTransaction } from '../../data/db';
import { enqueueOutboxInTx } from '../../data/repositories/outboxRepository';
import { getSurveyResponse } from '../../data/repositories/surveyResponsesRepository';
import { getActiveCampaign } from '../../data/repositories/campaignsRepository';
import { recordChildProtectionInTx } from '../../protection/protectionRepository';

/**
 * The agent learns nothing about the child-protection result: the screen shows the same
 * acknowledgement for every survey (see src/protection/protectionSubmission.ts NEUTRAL_ACK).
 */
export type ClmrsSubmitResult = { ok: true; responseId: string };

/**
 * Submit a survey in ONE SQLite transaction: the response, its outbox entry, and — for the child
 * labour questionnaire — the individual child-protection evaluation (rule set CM-PE) with its own
 * outbox entry, or a retry job when the engine fails. Nothing is created for a child the household
 * roster cannot identify (no synthetic child).
 */
export async function submitSurveyWithClmrs(input: {
  accountId: string;
  responseId?: string | null;
  siteId: string | null;
  templateKey: string;
  templateVersion: string;
  targetType?: string | null;
  targetId?: string | null;
  answers: SurveyAnswerMap;
  meta?: Record<string, unknown>;
}): Promise<ClmrsSubmitResult> {
  const db = await getDatabase();
  const campaignId = (await getActiveCampaign())?.id ?? null;
  const ts = nowIso();
  const responseId = input.responseId ?? newId();
  const payload = { ...input.answers, meta: input.meta };

  await runTransaction(db, async (tx) => {
    const existing = await tx.getFirstAsync<{ id: string; revision: number }>(
      `SELECT id, revision FROM survey_responses WHERE id = ?`,
      [responseId]
    );

    if (existing) {
      const revision = existing.revision + 1;
      await tx.runAsync(
        `UPDATE survey_responses SET
          payload_json = ?, current_step = 1, business_status = 'submitted', updated_at = ?,
          revision = ?, transfer_status = 'pending',
          site_id = ?, target_type = ?, target_id = ?
         WHERE id = ?`,
        [JSON.stringify(payload), ts, revision, input.siteId, input.targetType ?? null, input.targetId ?? null, responseId]
      );
      await enqueueOutboxInTx(tx, input.accountId, 'survey_response', responseId, 'update', payload, revision);
    } else {
      await tx.runAsync(
        `INSERT INTO survey_responses (
          id, account_id, site_id, template_key, template_version, target_type, target_id,
          business_status, transfer_status, current_step, payload_json, created_at, updated_at, revision,
          campaign_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'submitted', 'pending', 1, ?, ?, ?, 1, ?)`,
        [
          responseId,
          input.accountId,
          input.siteId,
          input.templateKey,
          input.templateVersion,
          input.targetType ?? null,
          input.targetId ?? null,
          JSON.stringify(payload),
          ts,
          ts,
          campaignId,
        ]
      );
      await enqueueOutboxInTx(tx, input.accountId, 'survey_response', responseId, 'create', payload, 1);
    }

    await recordChildProtectionInTx(tx, input.accountId, responseId);
  });

  const saved = await getSurveyResponse(input.accountId, responseId);
  if (!saved) throw new Error('Soumission échouée (réponse absente).');
  return { ok: true, responseId };
}
