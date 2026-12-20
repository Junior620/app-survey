import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import type { QuestionDefinition, SectionDefinition } from '@appsurvey/shared/src/types/questionnaire';
import { buildChildLabourSnapshot, CHILD_LABOUR_VERSION } from './childLabourSurvey';
import { buildChildLabourV6DraftSnapshot, CHILD_LABOUR_V6_DRAFT_STATE } from './childLabourSurveyV6Draft';

function questions(sections: SectionDefinition[] | undefined): QuestionDefinition[] {
  return (sections ?? []).flatMap((s) => [...s.questions, ...questions(s.sections)]);
}

describe('brouillon v6 « Travail des enfants »', () => {
  it('ne modifie pas la version 5 publiée', () => {
    const before = JSON.stringify(buildChildLabourSnapshot());
    buildChildLabourV6DraftSnapshot();
    assert.equal(JSON.stringify(buildChildLabourSnapshot()), before);
    assert.equal(CHILD_LABOUR_VERSION, 5);
  });

  it('garde chaque question v5 avec sa clé, et ajoute les blocs manquants', () => {
    const v5 = questions(buildChildLabourSnapshot().sections);
    const v6 = questions(buildChildLabourV6DraftSnapshot().sections);
    const keys = v6.map((q) => q.stableKey);
    assert.equal(new Set(keys).size, keys.length, 'clés uniques');
    for (const q of v5) {
      const same = v6.find((x) => x.stableKey === q.stableKey);
      assert.ok(same, q.stableKey);
      if (q.stableKey !== 'cl_work_12m') assert.deepEqual(same.options, q.options, q.stableKey);
    }
    for (const key of ['pe_assent', 'pe_respondent', 'pe_safe', 'pe_role', 'pe_last_date', 'pe_ongoing', 'pe_chem_use', 'pe_load_kg', 'pe_days', 'pe_day_start', 'pe_day_end', 'pe_day_pause', 'pe_impact', 'pe_coercion', 'pe_obs', 'pe_obs_acts', 'pe_obs_role', 'pe_obs_danger_now']) {
      assert.ok(keys.includes(key), key);
    }
    // C6 keeps all its v5 options and adds activities outside the hazardous list; « none » stays exclusive.
    const c6v5 = v5.find((q) => q.stableKey === 'cl_work_12m')!.options.map((o) => o.stableKey);
    const c6v6 = v6.find((q) => q.stableKey === 'cl_work_12m')!.options;
    for (const code of c6v5) assert.ok(c6v6.some((o) => o.stableKey === code), code);
    assert.equal(c6v6.find((o) => o.stableKey === 'none')?.isExclusive, true);
  });

  it('la branche d’observation reste accessible même sans accord ni activité déclarée', () => {
    const child = buildChildLabourV6DraftSnapshot().sections[0]!.sections![0]!;
    const obs = child.sections!.find((s) => s.id === 'pe-o')!;
    assert.equal(obs.enablement ?? null, null);
    const coercion = child.sections!.find((s) => s.id === 'pe-d')!;
    assert.ok(JSON.stringify(coercion.enablement).includes('pe_safe'), 'contrainte seulement en entretien sûr');
  });

  it('reste un brouillon : jamais publié par ensureHouseholdSurveys', () => {
    assert.equal(CHILD_LABOUR_V6_DRAFT_STATE, 'draft');
    const publisher = readFileSync(new URL('./ensureHouseholdSurveys.ts', import.meta.url), 'utf8');
    assert.ok(!publisher.includes('V6Draft'));
  });
});
