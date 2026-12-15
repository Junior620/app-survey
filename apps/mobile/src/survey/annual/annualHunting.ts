import type { QuestionDefinition, QuestionOptionDef, SectionDefinition } from '@appsurvey/shared/src/types/questionnaire';
import type { Expr } from '@appsurvey/shared/src/types/ruleAst';

export const HUNTING_QUESTION_KEYS = ['hunting_mths', 'hunting_freq', 'hunting_sell', 'hunting_rev'] as const;
/**
 * The question the hunting block depends on (added in version 13; before, the block could never
 * open). Version 15: « avez-vous chassé ? » is merged into it, with the answer « Aucun ».
 */
export const HUNTING_SOURCE_KEYS = ['hunt_type'] as const;

export const BUSHMEAT_TYPES: Array<[string, string]> = [
  ['001', 'Aulacode (agouti)'],
  ['002', 'Porc-épic'],
  ['003', 'Antilope ou biche'],
  ['004', 'Rat de Gambie'],
  ['005', 'Singe'],
  ['006', 'Oiseaux'],
  ['999', 'Autre animal'],
];

const RANGE = 'ERREUR : Hors gamme. Vérifiez !';
const POSITIVE = 'ERREUR : La valeur renseignée doit être supérieure à 0.';

function opts(pairs: Array<[string, string]>): QuestionOptionDef[] {
  return pairs.map(([stableKey, label], index) => ({ stableKey, label, sortOrder: index + 1 }));
}

function q(
  sectionId: string,
  stableKey: string,
  type: QuestionDefinition['type'],
  label: string,
  sortOrder: number,
  extra: Partial<QuestionDefinition> = {}
): QuestionDefinition {
  return {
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
    sortOrder,
    ...extra,
  };
}

function between(max: number): Expr {
  return {
    kind: 'and',
    conditions: [
      { kind: 'greaterThan', field: 'self', value: 0 },
      { kind: 'lessThanOrEqual', field: 'self', value: max },
    ],
  };
}

export function huntingSection(): SectionDefinition {
  const hunt = 'chasse';
  return {
    id: 'autres-activites',
    title: 'AUTRES ACTIVITÉS AGRICOLES',
    sortOrder: 7,
    visibility: null,
    questions: [
      q('autres-activites', 'hunt_type', 'multi_choice', 'Au cours des 12 derniers mois, quels animaux vous ou un membre de votre ménage avez-vous chassés ?', 2, {
        help: 'Plusieurs réponses possibles.',
        options: [
          ...opts(BUSHMEAT_TYPES),
          { stableKey: '000', label: 'Aucun, nous n’avons pas chassé', sortOrder: BUSHMEAT_TYPES.length + 1, isExclusive: true },
        ],
      }),
    ],
    sections: [
      {
        id: hunt,
        title: 'CHASSE',
        sortOrder: 3,
        visibility: null,
        // One row per animal chosen; « Aucun » makes no row, so nothing is asked.
        enablement: null,
        repeat: { rosterKey: 'bushmeat_roster', sourceQuestionKey: 'hunt_type', contextLabel: 'VIANDE SAUVAGE' },
        questions: [
          q(hunt, 'hunting_mths', 'integer', 'Au cours des 12 derniers mois, pendant combien de mois vous ou un membre de votre ménage avez-vous chassé %rostertitle% ?', 1, {
            config: { unit: 'mois' },
            validationRules: [{ id: 'V1', assertion: between(12), message: RANGE }],
          }),
          q(hunt, 'hunting_freq', 'single_choice', 'Au cours de ces mois, à quelle fréquence vous ou le membre de votre ménage êtes-vous allés chasser %rostertitle%, en moyenne ?', 2, {
            options: opts([
              ['01', 'Tous les jours'],
              ['02', 'Deux fois par semaine'],
              ['03', 'Chaque semaine'],
              ['04', 'Deux fois par mois'],
              ['05', 'Une fois par mois'],
            ]),
          }),
          q(hunt, 'hunting_sell', 'integer', 'Quelle part de %rostertitle% avez-vous vendue ?', 3, {
            help: 'en %',
            config: { unit: '%' },
            validationRules: [{ id: 'V1', assertion: between(100), message: RANGE }],
          }),
          q(hunt, 'hunting_rev', 'integer', 'Quelle a été la valeur totale reçue pour la vente de %rostertitle% ? (en FCFA)', 4, {
            help: 'Compris les produits transformés ! Estimer le prix en cas d’échange/de troc',
            config: { unit: 'FCFA' },
            enablement: { kind: 'notEquals', field: 'hunting_sell', value: 0 },
            validationRules: [{ id: 'V1', assertion: { kind: 'greaterThan', field: 'self', value: 0 }, message: POSITIVE }],
          }),
        ],
      },
    ],
  };
}
