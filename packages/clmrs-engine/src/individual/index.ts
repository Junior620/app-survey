/** Individual child-protection evaluation (rule set CM-PE). Import from '@appsurvey/clmrs-engine/src/individual'. */
import draftRuleSet from '../../packs/cm_pe_2026_draft.json';
import type { RuleSet } from './types';

export * from './types';
export * from './ageAtFacts';
export * from './tree';
export * from './adapters';
export * from './evaluateChildProtection';
export * from './replay';

/** The CM-PE rule set embedded in the app. DRAFT: fictional data and tests only. */
export function loadProtectionRuleSet(): RuleSet {
  return draftRuleSet as RuleSet;
}
