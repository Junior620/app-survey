import {
  ACTIVE,
  cloneTree,
  rosterRows,
  type ResponseLink,
  type ResponseTree,
} from '../responseTree';
import { CHILD_MAX_AGE_EXCLUSIVE } from './childLabourSurvey';
import { EDUCATION_QUESTIONNAIRE_ID, HOUSEHOLD_QUESTIONNAIRE_ID } from './householdSurvey';
import { PLANTER_ROW_ID } from './planterRespondent';

export function pinnedHouseholdLink(tree: ResponseTree): ResponseLink | null {
  return tree.meta?.linkedResponses?.household ?? null;
}

export function withHouseholdLink(tree: ResponseTree, link: ResponseLink): ResponseTree {
  return {
    ...tree,
    meta: {
      ...tree.meta,
      linkedResponses: { ...tree.meta?.linkedResponses, household: link },
    },
  };
}

/** Copy member identity only. Answers already stored on the same rowId stay in place. */
export function alignEducationRoster(education: ResponseTree, household: ResponseTree | null): ResponseTree {
  if (!household) return education;
  const source = rosterRows(household, { level: 'root' }, 'hh_roster');
  const next = cloneTree(education);
  const existing = rosterRows(next, { level: 'root' }, 'hh_roster');
  const byId = new Map(existing.map((row) => [row.rowId, row]));
  const known = new Set(source.map((row) => row.rowId));
  for (const row of source) {
    const current = byId.get(row.rowId);
    const activity = row.activity.active ? { ...ACTIVE } : { active: false as const, reason: 'roster_source_removed' as const };
    if (!current) {
      existing.push({
        rowId: row.rowId,
        sourceValue: row.sourceValue,
        activity,
        answers: {},
        rosters: {},
      });
    } else {
      current.sourceValue = row.sourceValue;
      current.activity = activity;
    }
  }
  for (const row of existing) {
    if (!known.has(row.rowId) && row.activity.active) {
      row.activity = { active: false, reason: 'roster_source_removed' };
    }
  }
  next.rosters.hh_roster = existing;
  return next;
}

/**
 * Child surveys only keep the household's children: members under 18 (and from `minAge`),
 * never the planter, and nobody when the planter answered « Non » to « enfants de moins de 18 ans ».
 * Answers stay on the row, so a child shown again finds them back.
 */
function alignChildRoster(tree: ResponseTree, household: ResponseTree | null, minAge: number): ResponseTree {
  const next = alignEducationRoster(tree, household);
  if (!household) return next;
  const said = household.answers.has_children;
  const noChildren = said?.activity.active === true && said.value === '00';
  const ages = new Map(householdMembers(household).map((member) => [member.member_code, member.age]));
  for (const row of rosterRows(next, { level: 'root' }, 'hh_roster')) {
    if (!row.activity.active) continue;
    const age = ages.get(row.rowId);
    const child =
      !noChildren && row.rowId !== PLANTER_ROW_ID && age != null && age >= minAge && age < CHILD_MAX_AGE_EXCLUSIVE;
    if (!child) row.activity = { active: false, reason: 'branch_hidden' };
  }
  return next;
}

/** « Travail des enfants »: every child under 18. */
export function alignChildLabourRoster(tree: ResponseTree, household: ResponseTree | null): ResponseTree {
  return alignChildRoster(tree, household, 0);
}

/** First age with a schooling question (« a-t-il fait des études » is asked above 3 years). */
export const EDUCATION_MIN_AGE = 4;

/** « Scolarisation »: the children of school age, 4 to 17 years, never the planter. */
export function alignSchoolChildrenRoster(tree: ResponseTree, household: ResponseTree | null): ResponseTree {
  return alignChildRoster(tree, household, EDUCATION_MIN_AGE);
}

export function selectHouseholdSource(
  education: ResponseTree,
  households: Array<{ responseId: string; templateVersion: number; tree: ResponseTree }>,
  align: (tree: ResponseTree, household: ResponseTree | null) => ResponseTree = alignEducationRoster
): {
  tree: ResponseTree;
  household: { responseId: string; templateVersion: number; tree: ResponseTree } | null;
} {
  const pin = pinnedHouseholdLink(education);
  const chosen = pin
    ? (households.find((item) => item.responseId === pin.responseId) ?? null)
    : (households[0] ?? null);
  const base = chosen
    ? withHouseholdLink(education, {
        questionnaireId: HOUSEHOLD_QUESTIONNAIRE_ID,
        responseId: chosen.responseId,
        templateVersion: chosen.templateVersion,
      })
    : education;
  return { tree: align(base, chosen?.tree ?? null), household: chosen };
}

export function educationLinksForHousehold(
  householdResponseId: string,
  candidates: Array<{ responseId: string; templateVersion: number; tree: ResponseTree }>
): Array<{ questionnaireId: string; responseId: string; templateVersion: number; tree: ResponseTree }> {
  return candidates
    .filter((item) => item.tree.meta?.linkedResponses?.household?.responseId === householdResponseId)
    .map((item) => ({
      questionnaireId: EDUCATION_QUESTIONNAIRE_ID,
      responseId: item.responseId,
      templateVersion: item.templateVersion,
      tree: item.tree,
    }));
}

/** One household member as the annual survey offers them (who sells, who applies chemicals…). */
export type HouseholdMember = { member_code: string; display_name: string; age: number | null };

/**
 * Active members of a household response, with their age, for questions whose options
 * are the household members. Without this the annual survey has nobody to offer.
 */
export function householdMembers(
  household: ResponseTree | null,
  planter?: { name: string; age: number | null } | null
): HouseholdMember[] {
  const listed = listedMembers(household);
  // From household version 7 the roster lists only the children: the planter is added here.
  if (!planter || listed.some((member) => member.member_code === PLANTER_ROW_ID)) return listed;
  return [{ member_code: PLANTER_ROW_ID, display_name: planter.name, age: planter.age ?? UNKNOWN_AGE }, ...listed];
}

/** Age code « Ne sais pas »: still counts as an adult who can decide. */
const UNKNOWN_AGE = 9888;

function listedMembers(household: ResponseTree | null): HouseholdMember[] {
  if (!household) return [];
  return rosterRows(household, { level: 'root' }, 'hh_roster')
    .filter((row) => row.activity.active)
    .map((row) => {
      const stored = row.answers.age;
      const raw = stored?.activity.active ? stored.value : null;
      const age =
        typeof raw === 'number'
          ? raw
          : raw && typeof raw === 'object' && 'code' in raw
            ? Number((raw as { code: unknown }).code)
            : null;
      return {
        member_code: row.rowId,
        display_name: row.sourceValue || row.rowId,
        age: age != null && Number.isFinite(age) ? age : null,
      };
    });
}

/** True when some question offers the household members as options. */
export function usesHouseholdMembers(definition: { sections: Array<{ questions: Array<{ optionSource?: { rosterKey: string } | null }>; sections?: unknown[] }> }): boolean {
  const visit = (sections: typeof definition.sections): boolean =>
    sections.some(
      (section) =>
        section.questions.some((question) => question.optionSource?.rosterKey === 'hh_roster') ||
        visit((section.sections ?? []) as typeof definition.sections)
    );
  return visit(definition.sections);
}
