import type { QuestionDefinition, QuestionnaireDefinitionSnapshot, SectionDefinition, SurveyAnswerValue } from '@appsurvey/shared';
import { resolveLocalized } from '@appsurvey/shared/src/i18n/localizedString';
import {
  ACTIVE,
  readStored,
  rosterRows,
  rowPath,
  treeFromPayload,
  type AnswerPath,
  type ResponseTree,
  type RosterRow,
  type StoredAnswer,
} from '@mobile-survey/responseTree';
import { isSpecialAnswer, isSpecialObject, normalizeSpecialCode } from '@mobile-survey/specialValues';
import { fillPlaceholders } from '@mobile-survey/ruleEngine';
import { formatDayKey, formatNumber } from '../lib/format';
import { isMaskedValue } from '../security/masking';
import { CATEGORY_LABELS, type SensitiveCategory } from '../security/sensitiveKeys';

/**
 * Read-only view of one stored response, read with the definition of ITS OWN version.
 * Codes stay strings (00003, 0777 keep their leading zeros). Row ids are shown as stored:
 * nothing is invented for a row without an id.
 */

export type DisplayAnswer = {
  key: string;
  label: string;
  /** Repeat path, e.g. « parcel_roster[ALL] › worker_roster[w1] ». Empty at the root. */
  path: string;
  display: string;
  /** The code(s) as stored, for answers with options. */
  codes: string[];
  active: boolean;
  answered: boolean;
  special: boolean;
  masked: SensitiveCategory | null;
};

export type DisplayBlock = {
  id: string;
  title: string;
  path: string;
  /** Set for a repeated row. */
  row: { rosterKey: string; rowId: string; name: string | null; active: boolean } | null;
  answers: DisplayAnswer[];
  children: DisplayBlock[];
};

export type ReadResult =
  | { kind: 'definition'; blocks: DisplayBlock[]; extra: DisplayAnswer[] }
  /** No definition of this version: every stored key, raw. */
  | { kind: 'raw'; answers: DisplayAnswer[] };

const text = (value: Parameters<typeof resolveLocalized>[0]) => resolveLocalized(value, 'fr');

/** Hierarchical payload as a tree; a flat legacy payload becomes root answers. */
export function payloadTree(payload: Record<string, unknown>): ResponseTree {
  const tree = treeFromPayload(payload);
  if (tree) return tree;
  const answers: Record<string, StoredAnswer> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (key === 'meta') continue;
    answers[key] = { value: value as SurveyAnswerValue, activity: ACTIVE };
  }
  return { answers, rosters: {} };
}

function optionLabel(question: QuestionDefinition | null, code: string): string {
  const option = question?.options.find((o) => o.stableKey === code);
  return option ? `${text(option.label)} (${code})` : code;
}

export function displayValue(question: QuestionDefinition | null, value: unknown): { display: string; codes: string[]; special: boolean } {
  if (isMaskedValue(value)) return { display: `Masqué : ${CATEGORY_LABELS[value.masked]}`, codes: [], special: false };
  if (value == null || value === '') return { display: 'Sans réponse', codes: [], special: false };
  const answer = value as SurveyAnswerValue;
  if (isSpecialObject(answer) || (question && isSpecialAnswer(answer, question))) {
    const code = isSpecialObject(answer) ? normalizeSpecialCode(answer.code) : normalizeSpecialCode(answer as number);
    const declared = question?.specialValues?.find((s) => normalizeSpecialCode(s.code) === code);
    const label = declared ? text(declared.label) : code === '9888' ? 'Ne sais pas' : code;
    return { display: `${label} (${code})`, codes: [code], special: true };
  }
  if (answer !== null && typeof answer === 'object' && !Array.isArray(answer) && 'other' in answer) {
    return { display: `Autre : ${answer.text}`, codes: [], special: false };
  }
  if (Array.isArray(answer)) {
    const codes = answer.map(String);
    if (question?.type === 'list') return { display: codes.join(', ') || 'Aucun', codes: [], special: false };
    return { display: codes.map((c) => optionLabel(question, c)).join(' ; ') || 'Aucun', codes, special: false };
  }
  if (typeof answer === 'boolean') return { display: answer ? 'Oui' : 'Non', codes: [], special: false };
  if (typeof answer === 'number') {
    const unit = question?.config?.unit ? `\u00a0${question.config.unit}` : '';
    return { display: `${formatNumber(answer, 2)}${unit}`, codes: [], special: false };
  }
  const raw = String(answer);
  if (question && question.options.length > 0) return { display: optionLabel(question, raw), codes: [raw], special: false };
  if (question?.type === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(raw)) return { display: formatDayKey(raw), codes: [], special: false };
  if (question?.type === 'yes_no') {
    const yesNo: Record<string, string> = { yes: 'Oui', no: 'Non', unknown: 'Ne sais pas', refused: 'Refus', na: 'Sans objet' };
    return { display: yesNo[raw] ?? raw, codes: [], special: false };
  }
  if (question?.type === 'photo') return { display: 'Photo (non affichée dans le portail)', codes: [], special: false };
  return { display: raw, codes: [], special: false };
}

function pathLabel(path: AnswerPath, rosterTrail: string[]): string {
  return path.level === 'root' ? '' : rosterTrail.join(' › ');
}

function toAnswer(question: QuestionDefinition | null, key: string, stored: StoredAnswer | null, path: string, label?: string): DisplayAnswer {
  const value = stored?.value ?? null;
  const shown = displayValue(question, value);
  return {
    key,
    label: label ?? (question ? text(question.label) : key),
    path,
    display: shown.display,
    codes: shown.codes,
    active: stored ? stored.activity.active : true,
    answered: value != null && value !== '',
    special: shown.special,
    masked: isMaskedValue(value) ? value.masked : null,
  };
}

/** Every key of a definition, to find stored answers that the definition does not know. */
function definedKeys(definition: QuestionnaireDefinitionSnapshot): Set<string> {
  const keys = new Set<string>();
  const walk = (sections: SectionDefinition[]) => {
    for (const s of sections) {
      s.questions.forEach((q) => keys.add(q.stableKey));
      if (s.sections) walk(s.sections);
    }
  };
  walk(definition.sections);
  (definition.computedVariables ?? []).forEach((v) => keys.add(v.stableKey));
  return keys;
}

function rawAnswers(tree: ResponseTree): DisplayAnswer[] {
  const out: DisplayAnswer[] = [];
  const visitRow = (row: RosterRow, trail: string[]) => {
    for (const [key, stored] of Object.entries(row.answers ?? {})) out.push(toAnswer(null, key, stored, trail.join(' › ')));
    for (const [rosterKey, rows] of Object.entries(row.rosters ?? {})) {
      for (const child of rows) visitRow(child, [...trail, `${rosterKey}[${child.rowId}]`]);
    }
  };
  visitRow({ rowId: '', sourceValue: '', activity: ACTIVE, answers: tree.answers, rosters: tree.rosters }, []);
  return out;
}

export function readResponse(definition: QuestionnaireDefinitionSnapshot | null, payload: Record<string, unknown>): ReadResult {
  const tree = payloadTree(payload);
  if (!definition) return { kind: 'raw', answers: rawAnswers(tree) };

  const known = definedKeys(definition);
  // Same %token% replacement as the phone (period of reference, roster title…).
  const questionLabel = (q: QuestionDefinition, at: AnswerPath): string => {
    const raw = text(q.label);
    try {
      return fillPlaceholders(raw, definition, tree, at);
    } catch {
      return raw;
    }
  };
  const used = new Set<string>();

  const walk = (sections: SectionDefinition[], path: AnswerPath, trail: string[]): DisplayBlock[] => {
    const blocks: DisplayBlock[] = [];
    for (const section of sections) {
      if (section.repeat) {
        const rosterKey = section.repeat.rosterKey;
        rosterRows(tree, path, rosterKey).forEach((row, index) => {
          const next = rowPath(path, rosterKey, row.rowId);
          const rowTrail = [...trail, `${rosterKey}[${row.rowId}]`];
          const label = pathLabel(next, rowTrail);
          const name = row.sourceValue == null || row.sourceValue === '' ? null : String(row.sourceValue);
          blocks.push({
            id: `${section.id}:${label}`,
            title: `${text(section.title)} — ${name ?? `ligne ${index + 1}`}`,
            path: label,
            row: { rosterKey, rowId: row.rowId, name, active: row.activity.active },
            answers: section.questions.map((q) => {
              used.add(`${label}|${q.stableKey}`);
              return toAnswer(q, q.stableKey, readStored(tree, next, q.stableKey), label, questionLabel(q, next));
            }),
            children: section.sections ? walk(section.sections, next, rowTrail) : [],
          });
        });
        continue;
      }
      const label = pathLabel(path, trail);
      blocks.push({
        id: `${section.id}:${label}`,
        title: text(section.title),
        path: label,
        row: null,
        answers: section.questions.map((q) => {
          used.add(`${label}|${q.stableKey}`);
          return toAnswer(q, q.stableKey, readStored(tree, path, q.stableKey), label, questionLabel(q, path));
        }),
        children: section.sections ? walk(section.sections, path, trail) : [],
      });
    }
    return blocks;
  };

  const blocks = walk(definition.sections, { level: 'root' }, []);
  // Stored answers outside the definition are kept visible, never dropped.
  const extra = rawAnswers(tree).filter((a) => !used.has(`${a.path}|${a.key}`) && !known.has(a.key));
  return { kind: 'definition', blocks, extra };
}
