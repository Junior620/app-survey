import type {
  QuestionDefinition,
  QuestionnaireDefinitionSnapshot,
  QuestionOptionDef,
  SectionDefinition,
} from '@appsurvey/shared/src/types/questionnaire';
import type { Expr } from '@appsurvey/shared/src/types/ruleAst';
import { buildChildLabourSnapshot } from './childLabourSurvey';

/**
 * BROUILLON — « Travail des enfants » version 6. NOT PUBLISHED: ensureHouseholdSurveys does not
 * call it, and version 5 is untouched (every v5 question is kept with its key and options).
 * It fills the gaps listed in docs/protection-enfant/MATRICE.md so that each child can be
 * evaluated on facts: per-activity detail (role, date, ongoing, tools, products, loads, the last
 * week day by day, effect on school or rest), coercion asked only in a safe interview, the
 * child's assent and the right to stop, and the agent's own observation branch.
 * To be validated by the protection team before any publication; the engine reads it as
 * version '6-draft' (packages/clmrs-engine/src/individual/adapters.ts).
 */
export const CHILD_LABOUR_V6_DRAFT_VERSION = 6;
export const CHILD_LABOUR_V6_DRAFT_STATE = 'draft' as const;

const eq = (field: string, value: string): Expr => ({ kind: 'equals', field, value });
const has = (field: string, value: string): Expr => ({ kind: 'contains', field, value });
const any = (...conditions: Expr[]): Expr => ({ kind: 'or', conditions });

function opts(pairs: Array<[string, string]>, exclusive: string[] = []): QuestionOptionDef[] {
  return pairs.map(([stableKey, label], index) => ({
    stableKey,
    label,
    sortOrder: index + 1,
    ...(exclusive.includes(stableKey) ? { isExclusive: true } : {}),
  }));
}

const yesNoUnknown = opts([
  ['1', 'Oui'],
  ['0', 'Non'],
  ['9999', 'Ne sait pas'],
]);

/** Economic activities outside the hazardous list (« même pour la famille et sans paiement »). */
export const V6_ECONOMIC_OPTIONS: Array<[string, string]> = [
  ['EA', 'Champ : aide sans outil ni produit dangereux (ramassage, transport court…)'],
  ['EB', 'Vente ou commerce de produits (marché, boutique, colportage)'],
  ['EC', 'Autre activité en échange d’un revenu en espèces ou en nature (hors cacao compris)'],
];

const OBS_TASKS: Array<[string, string]> = [
  ['HA', 'Défrichage'],
  ['HB', 'Abattage des arbres'],
  ['HC', 'Brûlage'],
  ['HI', 'Écabossage à la machette'],
  ['HJ', 'Récolte à la machette ou à la faucille'],
  ['HK', 'Produits agrochimiques (mélange, épandage, nettoyage)'],
  ['HL', 'Engin motorisé'],
  ['HO', 'Port de charges lourdes'],
  ['EA', 'Aide aux champs sans danger apparent'],
];

export function buildChildLabourV6DraftSnapshot(): QuestionnaireDefinitionSnapshot {
  const base = buildChildLabourSnapshot();
  const draft = JSON.parse(JSON.stringify(base)) as QuestionnaireDefinitionSnapshot;
  draft.versionNumber = CHILD_LABOUR_V6_DRAFT_VERSION;

  let n = 1000;
  const q = (sectionId: string, stableKey: string, type: QuestionDefinition['type'], label: string, extra: Partial<QuestionDefinition> = {}): QuestionDefinition => ({
    id: stableKey,
    stableKey,
    sectionId,
    type,
    label,
    help: null,
    required: true,
    config: {},
    validation: {},
    visibility: null,
    options: [],
    sortOrder: n++,
    ...extra,
  });

  const child = draft.sections[0]!.sections![0]!;

  // V0. Information, assent, right to stop. Asked before anything else, every time.
  const v0 = 'pe-v0';
  const assent = [
    q(v0, 'pe_info', 'info', 'Lisez à l’enfant : qui vous êtes, pourquoi vous posez ces questions, qu’il peut ne pas répondre et arrêter à tout moment, et que ses réponses restent confidentielles.', { required: false }),
    q(v0, 'pe_assent', 'single_choice', 'L’enfant accepte-t-il de répondre ? (parent ou tuteur déjà informé)', {
      help: 'Si l’enfant refuse ou demande à arrêter : n’insistez pas, arrêtez l’entretien.',
      options: opts([
        ['1', 'Oui, l’enfant accepte'],
        ['0', 'Non, l’enfant refuse'],
        ['2', 'L’entretien a été arrêté en cours'],
      ]),
    }),
    q(v0, 'pe_respondent', 'single_choice', 'Qui répond aux questions sur les activités ?', {
      enablement: eq('pe_assent', '1'),
      options: opts([
        ['1', 'L’enfant'],
        ['2', 'Un adulte du ménage'],
        ['3', 'L’enfant en présence d’un adulte'],
      ]),
    }),
    q(v0, 'pe_safe', 'single_choice', 'L’entretien a-t-il lieu dans des conditions sûres (à l’écart, sans pression, l’enfant est à l’aise) ?', {
      help: 'Si non, posez seulement les questions générales et ne posez pas la question sur la contrainte.',
      enablement: eq('pe_assent', '1'),
      options: opts([
        ['1', 'Oui'],
        ['0', 'Non'],
      ]),
    }),
  ];
  child.questions = [...assent, ...child.questions];

  const assented: Expr = eq('pe_assent', '1');
  for (const s of child.sections ?? []) s.enablement = assented;

  // C6: same key, same options, plus the economic activities outside the hazardous list.
  const activities = child.sections!.find((s) => s.id === 'cl-c')!;
  const c6 = activities.questions.find((x) => x.stableKey === 'cl_work_12m')!;
  const none = c6.options.find((o) => o.stableKey === 'none')!;
  c6.options = [
    ...c6.options.filter((o) => o.stableKey !== 'none'),
    ...V6_ECONOMIC_OPTIONS.map(([stableKey, label]) => ({ stableKey, label, sortOrder: 0 })),
    none,
  ].map((o, i) => ({ ...o, sortOrder: i + 1 }));
  c6.label = 'C6. Au cours des 12 derniers mois, quelles activités as-tu réalisées, même pour la famille et sans paiement ?';

  // C7. One row per activity chosen in C6.
  const d = 'pe-act';
  const roster = 'pe_act_roster';
  const detail: QuestionDefinition[] = [
    q(d, 'pe_role', 'single_choice', 'Pour cette activité, l’enfant a-t-il fait la tâche lui-même, était-il seulement présent, ou exposé à un danger sans faire la tâche ?', {
      options: opts([
        ['T', 'Il / elle a fait la tâche'],
        ['P', 'Seulement présent(e), sans danger'],
        ['X', 'Exposé(e) à un danger (produit, outil, feu…) sans faire la tâche'],
        ['9999', 'Ne sait pas'],
      ]),
    }),
    q(d, 'pe_last_date', 'date', 'Quand l’a-t-il fait pour la dernière fois ? (date estimée si besoin)'),
    q(d, 'pe_ongoing', 'single_choice', 'Le fait-il encore ?', { options: yesNoUnknown }),
    q(d, 'pe_freq', 'single_choice', 'À quelle fréquence ?', {
      required: false,
      options: opts([
        ['1', 'Chaque jour ou presque'],
        ['2', 'Chaque semaine'],
        ['3', 'Chaque mois'],
        ['4', 'Rarement'],
        ['9999', 'Ne sait pas'],
      ]),
    }),
    q(d, 'pe_paid', 'single_choice', 'Est-il payé (argent ou nature) pour cette activité ?', { required: false, options: yesNoUnknown }),
    q(d, 'pe_task_detail', 'short_text', 'Que faisait-il exactement ?', { required: false }),
    q(d, 'pe_tools', 'multi_choice', 'Quels outils utilisait-il ?', {
      options: opts(
        [
          ['MAC', 'Machette'],
          ['FAU', 'Faucille'],
          ['HAC', 'Hache'],
          ['TRO', 'Tronçonneuse'],
          ['PUL', 'Pulvérisateur'],
          ['AUC', 'Aucun outil'],
          ['9999', 'Ne sait pas'],
        ],
        ['AUC', '9999']
      ),
    }),
    q(d, 'pe_tool_adult', 'single_choice', 'Un adulte l’aidait-il ou le surveillait-il pendant l’usage de l’outil ?', {
      enablement: any(...['MAC', 'FAU', 'HAC', 'TRO', 'PUL'].map((t) => has('pe_tools', t))),
      options: yesNoUnknown,
    }),
    q(d, 'pe_chem_use', 'multi_choice', 'Pour les produits (pesticides, engrais chimiques…), qu’a-t-il fait ?', {
      help: 'Distinguez la manipulation (mélange, épandage, nettoyage du matériel) de la simple proximité.',
      enablement: has('cl_work_12m', 'HK'),
      options: opts(
        [
          ['MEL', 'Mélange ou préparation'],
          ['EPA', 'Épandage ou pulvérisation'],
          ['NET', 'Nettoyage du matériel ou des contenants'],
          ['PRO', 'Était à proximité pendant l’épandage'],
          ['9999', 'Ne sait pas'],
        ],
        ['9999']
      ),
    }),
    q(d, 'pe_load_kg', 'decimal', 'Poids habituel de la charge (kg, estimation)', { enablement: has('cl_work_12m', 'HO'), config: { unit: 'kg' } }),
    q(d, 'pe_load_mode', 'single_choice', 'Comment porte-t-il la charge ?', {
      enablement: has('cl_work_12m', 'HO'),
      options: opts([
        ['TETE', 'Sur la tête'],
        ['DOS', 'Sur le dos'],
        ['BRAS', 'Dans les bras'],
        ['BROU', 'Brouette ou chariot'],
      ]),
    }),
    q(d, 'pe_load_minutes', 'integer', 'Pendant combien de minutes la porte-t-il d’affilée ?', { enablement: has('cl_work_12m', 'HO'), config: { unit: 'minutes' } }),
    q(d, 'pe_days', 'multi_choice', 'Pendant la dernière semaine où il a fait cette activité, quels jours a-t-il travaillé ?', {
      options: opts(
        [
          ['LUN', 'Lundi'],
          ['MAR', 'Mardi'],
          ['MER', 'Mercredi'],
          ['JEU', 'Jeudi'],
          ['VEN', 'Vendredi'],
          ['SAM', 'Samedi'],
          ['DIM', 'Dimanche'],
          ['9999', 'Ne sait pas'],
        ],
        ['9999']
      ),
    }),
    q(d, 'pe_impact', 'multi_choice', 'Cette activité l’a-t-elle empêché… ?', {
      help: 'Seulement ce qui est dû à cette activité.',
      options: opts(
        [
          ['CLASSE', 'D’aller en classe'],
          ['DEVOIRS', 'De faire ses devoirs'],
          ['EXAMEN', 'De passer un examen'],
          ['REPOS', 'De se reposer'],
          ['none', 'Rien de cela'],
          ['9999', 'Ne sait pas'],
        ],
        ['none', '9999']
      ),
    }),
  ];
  const day = 'pe-day';
  const dayRows: QuestionDefinition[] = [
    q(day, 'pe_day_start', 'short_text', 'Heure de début (HH:MM)', { help: 'Exemple : 07:30' }),
    q(day, 'pe_day_end', 'short_text', 'Heure de fin (HH:MM, après minuit si besoin)', { help: 'Exemple : 12:00 (ou 01:00 si après minuit)' }),
    q(day, 'pe_day_pause', 'integer', 'Pauses ce jour-là (minutes)', { config: { unit: 'minutes' } }),
  ];
  const daySection: SectionDefinition = {
    id: day,
    title: 'Horaires de ce jour',
    sortOrder: 1,
    visibility: null,
    repeat: { rosterKey: 'pe_day_roster', sourceQuestionKey: 'pe_days', contextLabel: 'JOUR' },
    questions: dayRows,
  };
  const detailSection: SectionDefinition = {
    id: d,
    title: 'C7. Détail de chaque activité',
    sortOrder: 4,
    visibility: null,
    enablement: assented,
    repeat: { rosterKey: roster, sourceQuestionKey: 'cl_work_12m', contextLabel: 'ACTIVITÉ' },
    questions: detail,
    sections: [daySection],
  };

  // D. Coercion: only in a safe interview; minimum recorded, no confrontation.
  const dc = 'pe-d';
  const coercion: SectionDefinition = {
    id: dc,
    title: 'D. Si l’enfant refuse une tâche',
    sortOrder: 5,
    visibility: null,
    enablement: { kind: 'and', conditions: [assented, eq('pe_safe', '1')] },
    questions: [
      q(dc, 'pe_coercion', 'single_choice', 'Que se passe-t-il si tu refuses de faire cette tâche ?', {
        help: 'Ne lisez pas les réponses. Notez le minimum. Si l’enfant semble en danger, utilisez « Procédure de protection ».',
        options: opts([
          ['0', 'Rien de grave, il / elle peut refuser'],
          ['1', 'Punition, menace, ou dette à rembourser'],
          ['8888', 'Préfère ne pas répondre'],
        ]),
      }),
    ],
  };

  // O. What the trained agent saw personally: always reachable, even after a declared « none ».
  const o = 'pe-o';
  const observation: SectionDefinition = {
    id: o,
    title: 'O. Observation de l’agent (ne pas lire)',
    sortOrder: 6,
    visibility: null,
    questions: [
      q(o, 'pe_obs', 'single_choice', 'Avez-vous vous-même observé cet enfant pendant une activité ?', {
        help: 'Votre propre constat, distinct de ce qui a été déclaré.',
        options: opts([
          ['1', 'Oui, j’ai constaté une activité ou un danger'],
          ['0', 'J’ai observé l’enfant : rien de tel'],
          ['2', 'Je n’ai pas pu observer'],
        ]),
      }),
      q(o, 'pe_obs_acts', 'multi_choice', 'Qu’avez-vous constaté ?', { enablement: eq('pe_obs', '1'), options: opts(OBS_TASKS) }),
      q(o, 'pe_obs_role', 'single_choice', 'L’enfant…', {
        enablement: eq('pe_obs', '1'),
        options: opts([
          ['T', 'faisait la tâche'],
          ['X', 'était exposé(e) sans faire la tâche'],
          ['P', 'était seulement présent(e)'],
        ]),
      }),
      q(o, 'pe_obs_date', 'date', 'Date du constat', { enablement: eq('pe_obs', '1') }),
      q(o, 'pe_obs_danger_now', 'single_choice', 'Danger grave en cours (pulvérisation, blessure grave, menace immédiate) ?', {
        help: 'Si oui : ouvrez « Procédure de protection » maintenant, sans attendre la fin.',
        enablement: eq('pe_obs', '1'),
        options: opts([
          ['1', 'Oui'],
          ['0', 'Non'],
        ]),
      }),
    ],
  };

  child.sections = [...(child.sections ?? []), detailSection, coercion, observation].map((s, i) => ({ ...s, sortOrder: i + 2 }));
  return draft;
}
