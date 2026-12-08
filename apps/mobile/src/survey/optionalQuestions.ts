import type { QuestionnaireDefinitionSnapshot, SectionDefinition } from '@appsurvey/shared';

/**
 * Questions the agent may leave empty: « Autre, précisez », amounts hard to estimate,
 * secondary details and modules needing material or long recall. Base questions and the
 * Oui / Non questions that open other questions stay required.
 */
export const OPTIONAL_QUESTIONS = {
  household: [
    'sick_treat_loc',
    'inpmarket_trans',
    'inpmarket_cost',
    'primschool_cost',
    'secschool_trans',
    'secschool_cost',
    'market_nr',
    'market_cost',
    'elec_cost',
    'cook_fuel_cost',
    'water_cost',
    'decent_house',
    'poverty_reason',
    'povertyreas_oth',
    'min_inc',
    'shock_income',
    'shock_assets',
  ],
  education: ['edu_attain'],
  childLabour: [
    // « Autre, précisez »
    'cl_parents_why_oth',
    'cl_noschool_why_oth',
    'cl_missed_why_oth',
    'cl_chores_7d_oth',
    'cl_chores_12m_oth',
    'cl_worked_for_oth',
    'cl_injury_oth',
    'cl_injury_conseq_oth',
    'cl_school_affected_oth',
    // B: details
    'cl_stop_class',
    'cl_stop_age',
    'cl_items',
    'cl_missed_days',
    'cl_missed_why',
    'cl_missed_far',
    // C11 days and hours, C13
    'cl_days_morning',
    'cl_days_afternoon',
    'cl_hours_mon',
    'cl_hours_tue',
    'cl_hours_wed',
    'cl_hours_thu',
    'cl_hours_fri',
    'cl_hours_sat',
    'cl_hours_sun',
    'cl_start_age',
    // E: well-being
    'cl_wb_mood',
    'cl_wb_calm',
    'cl_wb_energy',
    'cl_wb_rested',
    'cl_wb_interest',
    // F: details
    'cl_injury_times',
    'cl_injury_conseq',
    'cl_school_affected_how',
    // G: learning (needs the stimulus cards)
    'cl_read_letters',
    'cl_read_words',
    'cl_read_sentence',
    'cl_write_sentence',
    'cl_numbers',
    'cl_addition',
    'cl_multiplication',
    'cl_division',
  ],
  annual: [
    // « Autre, précisez »
    'parcelarr_oth',
    'crop_oth1',
    'ofert_unit_oth',
    'ofert_source_oth',
    'fertunit_oth',
    'fert_source_oth',
    'pestunit_oth',
    'pest_source_oth',
    'fungunit_oth',
    'fung_source_oth',
    'herb_unit_oth',
    'herb_source_oth',
    'worker_contract_oth',
    'worker_pay_oth',
    'buyertype_oth',
    'tree_food_oth',
    'tree_med_oth',
    'tree_fire_oth',
    'tree_timb_oth',
    'treespecies_oth',
    'erosion_control_oth',
    'seedling_oth',
    'weeding_oth',
    'pest_mgt_oth',
    'diseasemgt_oth',
    // Parcel estimates
    'parcel_sell',
    'parcel_pay',
    'treecrop_nr',
    // Inputs bought or on credit (quantity used, unit and weight stay required)
    ...['ofert', 'fert', 'pest', 'fung', 'herb'].flatMap((p) => [`${p}_buy`, `${p}_buy_val`, `${p}_cred`, `${p}_cred_val`]),
    // Worker pay
    'worker_cash',
    'worker_inkind',
    'worker_othvalue',
    // Post-harvest counts
    'ferment_dys',
    'fermentstir_nr',
    'drystir_nr',
    'sale_dys',
    // Main buyer details
    'mainbuyer_share',
    'buyer_yrs',
    'buyer_pay',
    'scale_type',
    'buyer_trans_km',
    'buyertrans_cost',
    'buyer_trust',
    // Cooperative details
    'coop_km',
    'coop_ben',
    // Trees
    'tree_nr',
    'trees_planted',
    'treesplant_share',
    'tree_prune',
    'treespecies_food',
    'treefood_rev',
    'treespecies_med',
    'treemed_rev',
    'treespecies_fire',
    'treefire_rev',
    'treespecies_timb',
    'treetimb_rev',
    'treespecies_shade',
    // Other details
    'mulch_type',
    'hunting_sell',
    'hunting_rev',
  ],
} as const;

/** Same definition with the listed questions not required. */
export function withOptionalQuestions(
  snapshot: QuestionnaireDefinitionSnapshot,
  keys: readonly string[]
): QuestionnaireDefinitionSnapshot {
  const optional = new Set(keys);
  const visit = (sections: SectionDefinition[]): SectionDefinition[] =>
    sections.map((section) => ({
      ...section,
      questions: section.questions.map((question) =>
        optional.has(question.stableKey) ? { ...question, required: false } : question
      ),
      ...(section.sections ? { sections: visit(section.sections) } : {}),
    }));
  return { ...snapshot, sections: visit(snapshot.sections) };
}
