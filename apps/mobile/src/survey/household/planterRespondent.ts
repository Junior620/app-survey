import { ACTIVE, cloneTree, writeAnswer, type AnswerPath, type ResponseTree } from '../responseTree';
import type { SurveyAnswerValue } from '@appsurvey/shared';

/** Stable roster row for the planter: the household interview is always answered by the planter. */
export const PLANTER_ROW_ID = 'planteur';

/**
 * Puts the planter first in the household roster and records them as the respondent.
 * Only seeds an empty roster, so a draft the agent already filled is left as it is.
 */
export function seedPlanterRespondent(tree: ResponseTree, planterName: string): ResponseTree {
  const rows = tree.rosters.hh_roster ?? [];
  if (rows.length > 0) return tree;
  const next = cloneTree(tree);
  next.rosters.hh_roster = [
    {
      rowId: PLANTER_ROW_ID,
      sourceValue: planterName.trim(),
      activity: { ...ACTIVE },
      answers: {},
      rosters: {},
    },
  ];
  next.answers.respondent = { value: PLANTER_ROW_ID, activity: { ...ACTIVE } };
  return next;
}

/** Education level asked in the planter form; the codes are those of the education survey (« edu »). */
export const PLANTER_NEVER_SCHOOLED = 'jamais';
export const PLANTER_EDUCATION_LEVELS: ReadonlyArray<{ code: string; label: string }> = [
  { code: PLANTER_NEVER_SCHOOLED, label: 'Jamais allé à l’école' },
  { code: '0000', label: 'École commencée, aucun diplôme' },
  { code: '0002', label: 'Primaire' },
  { code: '0003', label: 'Brevet (premier cycle)' },
  { code: '0004', label: 'Baccalauréat' },
  { code: '0005', label: 'CAP (technique)' },
  { code: '0006', label: 'Probatoire (technique)' },
  { code: '0007', label: 'BT / BP / Bac technique' },
  { code: '0008', label: 'Études supérieures' },
  { code: '0009', label: 'Études coraniques' },
];

export function planterEducationLabel(code: string | null | undefined): string | null {
  return PLANTER_EDUCATION_LEVELS.find((l) => l.code === code)?.label ?? null;
}

export type PlanterProfile = { age: number | null; niveauScolarite: string | null };

/** Planter-row answers given in the planter form: not asked again in the household surveys. */
export const PLANTER_FORM_KEYS: ReadonlySet<string> = new Set(['age', 'school_ever', 'edu']);

const planterPath: AnswerPath = { level: 'nested', parcelId: null, rosterKey: 'hh_roster', rowId: PLANTER_ROW_ID };

function planterRow(tree: ResponseTree) {
  return (tree.rosters.hh_roster ?? []).find((row) => row.rowId === PLANTER_ROW_ID) ?? null;
}

function fillIfEmpty(tree: ResponseTree, key: string, value: SurveyAnswerValue): ResponseTree {
  const row = planterRow(tree);
  if (!row || value == null) return tree;
  const current = row.answers[key];
  if (current && current.value != null && current.value !== '') return tree;
  return writeAnswer(tree, planterPath, key, value);
}

/** Household survey: the planter's age comes from the planter form (only fills an empty answer). */
export function prefillPlanterHousehold(tree: ResponseTree, profile: PlanterProfile): ResponseTree {
  return fillIfEmpty(tree, 'age', profile.age);
}

/** Education survey: schooling of the planter from the planter form (only fills empty answers). */
export function prefillPlanterEducation(tree: ResponseTree, profile: PlanterProfile): ResponseTree {
  const level = profile.niveauScolarite;
  if (!level) return tree;
  if (level === PLANTER_NEVER_SCHOOLED) return fillIfEmpty(tree, 'school_ever', '00');
  return fillIfEmpty(fillIfEmpty(tree, 'school_ever', '01'), 'edu', level);
}

/** A planter-row question already answered from the planter form is not shown again. */
export function answeredInPlanterForm(path: AnswerPath, stableKey: string, value: SurveyAnswerValue): boolean {
  return (
    path.level === 'nested' &&
    path.rosterKey === 'hh_roster' &&
    path.rowId === PLANTER_ROW_ID &&
    PLANTER_FORM_KEYS.has(stableKey) &&
    value != null &&
    value !== '' &&
    !(Array.isArray(value) && value.length === 0)
  );
}
