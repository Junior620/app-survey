import type { PortalProfile } from '../domain/types';
import { CHILD_QUESTIONNAIRES, CHILD_ROSTERS, NAMED_ROSTERS, mayRead, type SensitiveCategory } from './sensitiveKeys';

/**
 * Demo-mode copy of the server masking (migration 020, web_mask_payload). Same rules:
 * - a masked answer becomes { masked: '<category>' } and keeps its activity;
 * - a child or worker row keeps its rowId (never invented) but loses its name;
 * - a child questionnaire is emptied for a profile that may not read child data;
 * - a GPS value (GeoJSON in a string) is masked for every profile but the administrator.
 */

export type MaskedValue = { masked: SensitiveCategory };

export function isMaskedValue(value: unknown): value is MaskedValue {
  return !!value && typeof value === 'object' && typeof (value as { masked?: unknown }).masked === 'string';
}

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Obj = { [key: string]: Json };

function isObj(value: unknown): value is Obj {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function looksLikeGeo(value: Json): boolean {
  return typeof value === 'string' && /^\s*\{\s*"type"\s*:/.test(value) && value.includes('"coordinates"');
}

export type MaskResult = { payload: Record<string, unknown>; maskedCategories: SensitiveCategory[] };

export function maskPayload(input: {
  payload: Record<string, unknown>;
  templateKey: string;
  profile: PortalProfile;
  sensitiveKeys: Map<string, SensitiveCategory>;
}): MaskResult {
  const { profile, sensitiveKeys } = input;
  const masked = new Set<SensitiveCategory>();

  if ((CHILD_QUESTIONNAIRES as readonly string[]).includes(input.templateKey) && !mayRead(profile, 'enfant')) {
    return { payload: {}, maskedCategories: ['enfant'] };
  }

  const maskValue = (key: string, value: Json, inChildRow: boolean): Json => {
    let category: SensitiveCategory | undefined = sensitiveKeys.get(key);
    if (!category && inChildRow) category = 'enfant';
    if (!category && looksLikeGeo(value)) category = 'gps';
    if (category && !mayRead(profile, category) && value != null) {
      masked.add(category);
      return { masked: category };
    }
    return value;
  };

  const maskAnswers = (answers: Json, inChildRow: boolean): Json => {
    if (!isObj(answers)) return answers;
    const out: Obj = {};
    for (const [key, stored] of Object.entries(answers)) {
      if (isObj(stored) && 'value' in stored) {
        out[key] = { ...stored, value: maskValue(key, stored.value, inChildRow) };
      } else {
        out[key] = maskValue(key, stored, inChildRow);
      }
    }
    return out;
  };

  const maskRosters = (rosters: Json, inChildRow: boolean): Json => {
    if (!isObj(rosters)) return rosters;
    const out: Obj = {};
    for (const [rosterKey, rows] of Object.entries(rosters)) {
      const childRoster = inChildRow || (CHILD_ROSTERS as readonly string[]).includes(rosterKey);
      const nameCategory: SensitiveCategory | null = childRoster
        ? 'enfant'
        : (NAMED_ROSTERS as readonly string[]).includes(rosterKey)
          ? 'identite'
          : null;
      out[rosterKey] = Array.isArray(rows)
        ? rows.map((row) => {
            if (!isObj(row)) return row;
            const hideName = nameCategory != null && !mayRead(profile, nameCategory);
            if (hideName && nameCategory) masked.add(nameCategory);
            return {
              ...row,
              sourceValue: hideName ? null : (row.sourceValue ?? null),
              answers: maskAnswers(row.answers ?? {}, childRoster),
              rosters: maskRosters(row.rosters ?? {}, childRoster),
              ...(hideName && nameCategory ? { nameMasked: nameCategory } : {}),
            };
          })
        : rows;
    }
    return out;
  };

  const payload = input.payload as Obj;
  const meta = isObj(payload.meta) ? payload.meta : null;
  const hierarchical = meta?.responseShape === 'hierarchical';
  let result: Obj;
  if (hierarchical) {
    result = { ...payload, answers: maskAnswers(payload.answers ?? {}, false), rosters: maskRosters(payload.rosters ?? {}, false) };
    if (meta && (isObj(meta.answers) || isObj(meta.rosters))) {
      result.meta = { ...meta, answers: maskAnswers(meta.answers ?? {}, false), rosters: maskRosters(meta.rosters ?? {}, false) };
    }
  } else {
    // Flat legacy payload: { key: value, meta }.
    result = {};
    for (const [key, value] of Object.entries(payload)) result[key] = key === 'meta' ? value : maskValue(key, value, false);
  }
  return { payload: result, maskedCategories: [...masked].sort() };
}
