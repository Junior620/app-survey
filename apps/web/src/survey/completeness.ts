import type { QuestionDefinition, QuestionnaireDefinitionSnapshot, SectionDefinition } from '@appsurvey/shared';
import { resolveLocalized } from '@appsurvey/shared/src/i18n/localizedString';
import { contextFor, evaluateExpr, questionSelf } from '@mobile-survey/ruleEngine';
import { rosterRows, rowPath, type AnswerPath, type ResponseTree } from '@mobile-survey/responseTree';

/**
 * Completeness of one response against its own version, with the phone's own rule engine
 * (collectBlockingMessages): only questions that are required, active and evaluable count.
 * - a section or question whose condition fails is not applicable: not counted;
 * - a condition that cannot be evaluated here (unresolved) is counted apart as « non évaluable »;
 * - like the phone, info, list and multi-choice questions are not required answers.
 * The detection rules (CLMRS) are not run here.
 */

export type Completeness = {
  required: number;
  answered: number;
  notEvaluable: number;
  missing: Array<{ key: string; label: string; path: string }>;
};

const NOT_REQUIRED_TYPES = new Set(['info', 'list', 'multi_choice']);

export function computeCompleteness(definition: QuestionnaireDefinitionSnapshot, tree: ResponseTree): Completeness {
  const result: Completeness = { required: 0, answered: 0, notEvaluable: 0, missing: [] };

  const countRequired = (sections: SectionDefinition[]): number =>
    sections.reduce(
      (n, s) => n + s.questions.filter((q) => q.required && !NOT_REQUIRED_TYPES.has(q.type)).length + countRequired(s.sections ?? []),
      0
    );

  const visit = (question: QuestionDefinition, path: AnswerPath, trail: string) => {
    if (!question.required || NOT_REQUIRED_TYPES.has(question.type)) return;
    const self = questionSelf(question, tree, path, definition);
    if (question.enablementReview) {
      result.notEvaluable += 1;
      return;
    }
    if (question.enablement) {
      const gate = evaluateExpr(question.enablement, { ...contextFor(definition, tree, path, self), question });
      if (gate.status === 'fail') return;
      if (gate.status === 'unresolved') {
        result.notEvaluable += 1;
        return;
      }
    }
    result.required += 1;
    if (self == null || self === '') {
      result.missing.push({ key: question.stableKey, label: resolveLocalized(question.label, 'fr'), path: trail });
    } else {
      result.answered += 1;
    }
  };

  const walk = (sections: SectionDefinition[], path: AnswerPath, trail: string) => {
    for (const section of sections) {
      if (section.enablement) {
        const gate = evaluateExpr(section.enablement, contextFor(definition, tree, path, null));
        if (gate.status === 'fail') continue;
        if (gate.status === 'unresolved') {
          result.notEvaluable += countRequired([section]);
          continue;
        }
      }
      if (section.repeat) {
        for (const row of rosterRows(tree, path, section.repeat.rosterKey)) {
          if (!row.activity.active) continue;
          const next = rowPath(path, section.repeat.rosterKey, row.rowId);
          const rowTrail = `${trail ? `${trail} › ` : ''}${section.repeat.rosterKey}[${row.rowId}]`;
          for (const question of section.questions) visit(question, next, rowTrail);
          if (section.sections?.length) walk(section.sections, next, rowTrail);
        }
        continue;
      }
      for (const question of section.questions) visit(question, path, trail);
      if (section.sections?.length) walk(section.sections, path, trail);
    }
  };

  walk(definition.sections, { level: 'root' }, '');
  return result;
}
