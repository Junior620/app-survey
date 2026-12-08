import type { QuestionnaireDefinitionSnapshot, SectionDefinition } from '@appsurvey/shared';

/** Questionnaires whose questions are shown with a number (1., 2., 3.…). */
const NUMBERED_CATEGORIES = new Set(['menage', 'enquete_annuelle']);

const cache = new WeakMap<QuestionnaireDefinitionSnapshot, Map<string, number>>();

/**
 * Fixed number of each question, in the order the form shows them. A question keeps its number
 * when others are skipped, so agents can say « question 12 » for the same question everywhere.
 */
export function questionNumbers(definition: QuestionnaireDefinitionSnapshot): Map<string, number> {
  const hit = cache.get(definition);
  if (hit) return hit;
  const numbers = new Map<string, number>();
  if (NUMBERED_CATEGORIES.has(String(definition.category ?? ''))) {
    const visit = (sections: SectionDefinition[]) => {
      for (const section of sections) {
        for (const question of section.questions) {
          if (!numbers.has(question.stableKey)) numbers.set(question.stableKey, numbers.size + 1);
        }
        visit(section.sections ?? []);
      }
    };
    visit(definition.sections);
  }
  cache.set(definition, numbers);
  return numbers;
}

/** « 12. Label » when the question is numbered, else the label unchanged. */
export function numberedLabel(definition: QuestionnaireDefinitionSnapshot, stableKey: string, label: string): string {
  const n = questionNumbers(definition).get(stableKey);
  return n ? `${n}. ${label}` : label;
}
