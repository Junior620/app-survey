import { evaluateVisit } from './evaluateChildProtection';
import { treeFromPayload } from './tree';
import type { RuleSet, VisitEvaluation } from './types';

/** One submission to recompute on the server (shape of protection_replay_pending(), migration 024). */
export type ReplayItem = {
  key: string;
  responseId: string;
  responseRevision: number;
  templateKey: string;
  templateVersion: string;
  visitDate: string | null;
  childPayload: unknown;
  householdPayload: unknown | null;
};

/**
 * Server replay: the same evaluation as the phone, from the stored answers (not from the phone's
 * result). Used by the Edge Function protection-replay and by the local end-to-end test.
 * Agricultural context hints are left out: they never change a result, a priority or the hash.
 */
export function replayVisit(item: ReplayItem, ruleSet: RuleSet): VisitEvaluation {
  const childTree = item.childPayload ? treeFromPayload(item.childPayload) : null;
  if (!childTree) throw new Error('Réponse enfant absente ou illisible sur le serveur.');
  return evaluateVisit({
    templateKey: item.templateKey,
    templateVersion: item.templateVersion,
    responseId: item.responseId,
    responseRevision: item.responseRevision,
    visitDate: item.visitDate ? new Date(item.visitDate).toISOString() : new Date(0).toISOString(),
    childTree,
    householdTree: item.householdPayload ? treeFromPayload(item.householdPayload) : null,
    ruleSet,
  });
}
