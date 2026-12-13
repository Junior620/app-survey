import type {
  QuestionDefinition,
  QuestionOptionDef,
  QuestionnaireDefinitionSnapshot,
  SectionDefinition,
} from '@appsurvey/shared/src/types/questionnaire';
import type { Expr, PaperCodeMap } from '@appsurvey/shared/src/types/ruleAst';
import { DISTANCE_RANGE_PAIRS } from '../distanceRanges';
import { OPTIONAL_QUESTIONS, withOptionalQuestions } from '../optionalQuestions';

export const HOUSEHOLD_QUESTIONNAIRE_ID = 'enquete-menage';
/**
 * Version 9: the children's name fields follow the number of children; sex « Masculin / Féminin »;
 * the cost to reach the input market is removed; secondary-school transport is vélo, moto, à pied
 * or transport public; electricity « par le réseau électrique » and a monthly cost of 0 F allowed.
 * Version 8: the secondary-school transport is asked when a listed child goes to school (the
 * separate « Scolarisation » questionnaire is removed).
 * Version 7: the roster lists only the children under 18 (count, then name, age, sex and
 * schooling of each child). Health, kinship, shocks and several service, housing and poverty
 * questions are removed.
 */
export const HOUSEHOLD_VERSION = 9;
/** First version where the planter is seeded at the top of the household roster. */
export const PLANTER_SEEDED_VERSION = 2;
/** From this version the roster holds only children: the planter is no longer seeded in it. */
export const CHILDREN_ONLY_VERSION = 7;
export const EDUCATION_QUESTIONNAIRE_ID = 'protection-enfant-education';

export const HOUSEHOLD_QUESTION_KEYS = [
  'children_nr',
  'hhlist',
  'age',
  'sex',
  'child_school',
  'tarrroad_km',
  'inpmarket_km',
  'primschool_km',
  'primschool_cost',
  'secschool_km',
  'secschool_trans',
  'secschool_cost',
  'electricity',
  'elec_source',
  'elec_cost',
  'water_source',
  'toilet_type',
  'toilet_share',
  'decent_house',
  'poverty_reason',
  'povertyreas_oth',
  'min_inc',
  'pov_medbills',
  'pov_school',
  'pov_schoolsupp',
] as const;

const YES: PaperCodeMap = { '1': '01', '0': '00' };
const UNKNOWN = 9888;
const APPROX = 'ATTENTION : Insister pour avoir une approximation !';
const POSITIVE = 'ERREUR : La valeur renseignée doit être supérieure à 0.';

function opts(pairs: Array<[string, string]>, exclusive?: string): QuestionOptionDef[] {
  return pairs.map(([stableKey, label], index) => ({
    stableKey,
    label,
    sortOrder: index + 1,
    ...(exclusive === stableKey ? { isExclusive: true } : {}),
  }));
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

const yesNo = opts([
  ['01', 'Oui'],
  ['00', 'Non'],
]);
const unknown = [{ code: UNKNOWN, label: 'Ne sais pas' }];
const fieldOneOf = (field: string, ...codes: string[]): Expr => ({
  kind: 'or',
  conditions: codes.map((code) => ({ kind: 'equals', field, value: code })),
});
const distanceRange = (): Pick<QuestionDefinition, 'options'> => ({
  options: opts(DISTANCE_RANGE_PAIRS),
});
const money = (): Pick<QuestionDefinition, 'specialValues' | 'warningRules' | 'config'> => ({
  config: { unit: 'FCFA' },
  specialValues: unknown,
  warningRules: [
    {
      id: 'W1',
      assertion: {
        kind: 'or',
        conditions: [
          { kind: 'equals', field: 'self', value: UNKNOWN },
          {
            kind: 'and',
            conditions: [
              { kind: 'greaterThanOrEqual', field: 'self', value: 100 },
              { kind: 'lessThanOrEqual', field: 'self', value: 7000000 },
            ],
          },
        ],
      },
      message: 'ATTENTION : Cela semble peu probable. Veuillez vérifier.',
    },
  ],
});

const difficulty = opts([
  ['0001', 'Oui'],
  ['0000', 'Non'],
  ['9888', 'Ne sais pas'],
  ['9777', 'Non concerné'],
]);

function buildHouseholdSnapshotBase(): QuestionnaireDefinitionSnapshot {
  const members = 'composition';
  const services = 'services';
  const housing = 'housing';
  const poverty = 'poverty';
  let n = 1;
  const next = () => n++;

  const childQuestions: QuestionDefinition[] = [
    q(members, 'age', 'integer', 'Quel âge a %rostertitle% ?', next(), {
      help: "Si l'âge est inconnu, il doit être estimé. Pour les enfants de moins de 1 an, reporter 0.",
      validationRules: [
        {
          id: 'V-child-age',
          assertion: {
            kind: 'and',
            conditions: [
              { kind: 'greaterThanOrEqual', field: 'self', value: 0 },
              { kind: 'lessThan', field: 'self', value: 18 },
            ],
          },
          message: 'ERREUR : Un enfant de cette liste doit avoir entre 0 et 17 ans.',
        },
      ],
    }),
    q(members, 'sex', 'single_choice', 'Sexe de %rostertitle%', next(), {
      options: opts([
        ['01', 'MASCULIN'],
        ['02', 'FÉMININ'],
      ]),
    }),
    q(members, 'child_school', 'single_choice', '%rostertitle% est-il/elle scolarisé(e) actuellement ?', next(), {
      options: yesNo,
      config: { codeMap: YES },
    }),
  ];

  const serviceQuestions: QuestionDefinition[] = [
    q(services, 'tarrroad_km', 'single_choice', 'À quelle distance de votre maison se trouve la prochaine route goudronnée ?', next(), {
      ...distanceRange(),
    }),
    q(services, 'inpmarket_km', 'single_choice', 'À quelle distance de votre maison se trouve le marché / boutique le plus proche où l’on trouve des intrants (engrais, insecticides) ?', next(), {
      help: 'Si l’acheteur lui livre, on prend quand même la distance à son magasin. S’il y en a plusieurs, prendre celui où les achats sont les plus fréquents.',
      ...distanceRange(),
    }),
    q(services, 'primschool_km', 'single_choice', 'À quelle distance de votre maison se trouve l’école primaire la plus proche ?', next(), {
      ...distanceRange(),
    }),
    q(services, 'primschool_cost', 'integer', 'Quel est le coût moyen d’un aller-retour à l’école (en FCFA) ?', next(), {
      enablement: { kind: 'notEquals', field: 'primschool_trans', value: 4 },
      ...money(),
      warningRules: [{ id: 'W', assertion: { kind: 'notEquals', field: 'self', value: UNKNOWN }, message: APPROX }],
    }),
    q(services, 'secschool_km', 'single_choice', 'À quelle distance de votre maison se trouve l’école secondaire la plus proche ?', next(), {
      ...distanceRange(),
    }),
    q(services, 'secschool_trans', 'single_choice', 'Comment votre ou vos enfant(s) se rendent habituellement à l’école secondaire ?', next(), {
      help: 'Si l’enfant ou les enfants vivent en internat, il s’agit du transport qu’il effectue entre son domicile et l’internat plutôt qu’un transport quotidien.',
      enablement: {
        kind: 'countCompare',
        rosterKey: 'hh_roster',
        where: { kind: 'equals', field: 'child_school', value: '01' },
        op: 'greaterThan',
        value: 0,
      },
      options: opts([
        ['005', 'Vélo'],
        ['006', 'Moto'],
        ['007', 'À pied'],
        ['001', 'Transport public'],
      ]),
    }),
    q(services, 'secschool_cost', 'integer', 'Quel est le coût moyen d’un aller-retour à l’école (en FCFA) ?', next(), {
      // Only a paid trip has a cost: moto or public transport.
      enablement: fieldOneOf('secschool_trans', '006', '001'),
      config: { unit: 'FCFA' },
    }),
  ];

  const housingQuestions: QuestionDefinition[] = [
    q(housing, 'electricity', 'single_choice', 'Dans votre maison, avez-vous accès à l’électricité ?', next(), {
      options: yesNo,
      config: { codeMap: YES },
    }),
    q(housing, 'elec_source', 'single_choice', 'Quelle est votre principale source d’électricité ?', next(), {
      options: opts([
        ['01', 'Par le réseau électrique'],
        ['02', 'Par des panneaux solaires'],
        ['03', 'Par un groupe électrogène'],
      ]),
    }),
    q(housing, 'elec_cost', 'integer', 'Combien payez-vous par mois pour l’éclairage et l’électricité ?', next(), {
      help: 'Mettre 0 si le ménage ne paie rien (par exemple avec des panneaux solaires déjà payés).',
      enablement: { kind: 'equals', field: 'electricity', value: '01' },
      ...money(),
      // 0 F is a real answer (nothing paid); otherwise the usual plausibility range.
      warningRules: [
        {
          id: 'W1',
          assertion: {
            kind: 'or',
            conditions: [
              { kind: 'equals', field: 'self', value: UNKNOWN },
              { kind: 'equals', field: 'self', value: 0 },
              {
                kind: 'and',
                conditions: [
                  { kind: 'greaterThanOrEqual', field: 'self', value: 100 },
                  { kind: 'lessThanOrEqual', field: 'self', value: 7000000 },
                ],
              },
            ],
          },
          message: 'ATTENTION : Cela semble peu probable. Veuillez vérifier.',
        },
      ],
    }),
    q(housing, 'water_source', 'single_choice', 'Quelle est la principale source d’approvisionnement en eau de boisson du ménage ?', next(), {
      options: opts([
        ['001', 'Eau courante dans le logement'],
        ['002', 'Eau courante dans l’enceinte mais à l’extérieur du logement'],
        ['003', 'Borne fontaine / Robinet public'],
        ['004', 'Camion-citerne ou similaire'],
        ['005', 'Puits (eau souterraine)'],
        ['006', 'Rivière, ruisseau, étang, lac'],
        ['007', 'Eau de pluie'],
        ['999', 'Autre'],
      ]),
      config: { codeMap: { '1': '001', '2': '002', '4': '004' } },
    }),
    q(housing, 'toilet_type', 'single_choice', 'Quel type de sanitaire votre ménage utilise-t-il ?', next(), {
      options: opts([
        ['001', 'Chasse d’eau avec/sans réservoir connectée à un système d’égouts/fosse septique/latrines'],
        ['002', 'Chasse d’eau reliée à un endroit inconnu/pas sûr'],
        ['003', 'Latrines améliorées ventilées (LAV)'],
        ['004', 'Latrines à fosses avec dalle'],
        ['005', 'Latrines à fosses sans dalle / trou ouvert'],
        ['006', 'Toilettes à compostage'],
        ['007', 'Seaux'],
        ['008', 'Toilettes/latrines suspendues'],
        ['009', 'Pas de toilettes / brousse / champ'],
        ['999', 'Autre'],
      ]),
    }),
    q(housing, 'toilet_share', 'single_choice', 'Le ménage partage-t-il ces sanitaires avec d’autres ménages ?', next(), {
      enablement: fieldOneOf('toilet_type', '001', '002', '003', '004', '005', '006', '007', '008', '999'),
      options: yesNo,
      config: { codeMap: YES },
    }),
    q(housing, 'decent_house', 'single_choice', 'Considérez-vous cette maison comme un « logement décent » au regard de ces critères ?', next(), {
      help: 'Réponse saisie par l’enquêteur.',
      options: opts([
        ['00', 'Inférieur à la norme de logement décent'],
        ['01', 'Répond à la norme de logement décent'],
        ['02', 'Supérieur à la norme de logement décent'],
      ]),
    }),
  ];

  const povertyQuestions: QuestionDefinition[] = [
    q(poverty, 'poverty_reason', 'multi_choice', 'Quelles sont selon vous, les trois principales causes de la pauvreté des ménages ?', next(), {
      validation: { maxSelections: 3 },
      help: 'La limite de trois causes vient du libellé de la question.',
      options: opts([
        ['001', 'Manque d’emplois'],
        ['002', 'Pas d’instruction'],
        ['003', 'Manque de terres'],
        ['004', 'Manque de troupeaux'],
        ['005', 'Manque de routes'],
        ['006', 'Manque d’eau/de pâturages'],
        ['007', 'Sécheresses fréquentes/Inondations'],
        ['008', 'Mauvaise gestion/corruption'],
        ['009', 'Cherté de la vie'],
        ['010', 'Mévente de produits agricoles'],
        ['011', 'Paresse'],
        ['012', 'Maladie/Invalidité'],
        ['999', 'Autre'],
      ]),
    }),
    q(poverty, 'povertyreas_oth', 'short_text', 'Autre. Précisez', next(), {
      enablement: { kind: 'contains', field: 'poverty_reason', value: '999' },
    }),
    q(poverty, 'min_inc', 'integer', 'Quel est le montant minimum mensuel nécessaire à votre ménage pour avoir une bonne vie ?', next(), {
      config: { unit: 'FCFA' },
      validationRules: [
        { id: 'V1', assertion: { kind: 'greaterThan', field: 'self', value: 0 }, message: 'ERREUR : La dépense renseignée doit être supérieure à 0.' },
      ],
    }),
    q(poverty, 'pov_medbills', 'single_choice', 'Au cours des 12 derniers mois, un membre du ménage a-t-il eu un épisode de maladie et rencontré des difficultés à faire face aux dépenses y afférentes ?', next(), { options: difficulty }),
    q(poverty, 'pov_school', 'single_choice', 'Au cours des 12 derniers mois, est-ce que le ménage a rencontré des difficultés à faire face aux dépenses relatives aux frais de scolarité des enfants ?', next(), { options: difficulty }),
    q(poverty, 'pov_schoolsupp', 'single_choice', 'Au cours des 12 derniers mois, est-ce que le ménage a rencontré des difficultés à faire face aux dépenses relatives aux livres et fournitures scolaires ?', next(), { options: difficulty }),
  ];

  const sections: SectionDefinition[] = [
    {
      id: members,
      title: 'Enfants du ménage',
      sortOrder: 1,
      visibility: null,
      questions: [
        // Version 7: only the children under 18 are listed; they feed the child surveys.
        q(members, 'children_nr', 'integer', 'Combien d’enfants de moins de 18 ans avez-vous dans votre ménage ?', 1, {
          help: 'Mettre 0 s’il n’y a aucun enfant de moins de 18 ans.',
          validationRules: [
            {
              id: 'V-range',
              assertion: {
                kind: 'and',
                conditions: [
                  { kind: 'greaterThanOrEqual', field: 'self', value: 0 },
                  { kind: 'lessThanOrEqual', field: 'self', value: 30 },
                ],
              },
              message: 'ERREUR : Le nombre d’enfants doit être entre 0 et 30.',
            },
          ],
        }),
        q(members, 'hhlist', 'list', 'Donnez le prénom de chaque enfant de moins de 18 ans', 2, {
          help: 'Un champ s’affiche pour chaque enfant. Pour chaque enfant, vous donnerez ensuite son âge, son sexe et s’il va à l’école.',
          config: { countFrom: 'children_nr' },
          enablement: { kind: 'greaterThan', field: 'children_nr', value: 0 },
          validationRules: [
            { id: 'V-numeric', assertion: { kind: 'labelsNotNumeric' }, message: 'ERREUR : Vous avez saisi un nombre et non un nom.' },
            {
              id: 'V-count',
              assertion: { kind: 'lengthEquals', field: 'self', other: 'children_nr' },
              message: 'ERREUR : Le nombre de prénoms doit être égal au nombre d’enfants indiqué (%children_nr%).',
            },
          ],
          warningRules: [
            {
              id: 'W-duplicate',
              assertion: { kind: 'labelsUnique' },
              message: 'Attention : Noms en double détectés. Veuillez utiliser un nom unique pour chaque enfant.',
            },
          ],
        }),
      ],
      sections: [
        {
          id: 'hh-members',
          title: 'Enfant',
          sortOrder: 2,
          visibility: null,
          questions: childQuestions,
          repeat: { rosterKey: 'hh_roster', sourceQuestionKey: 'hhlist', contextLabel: 'ENFANT' },
        },
      ],
    },
    { id: services, title: 'Accès aux services', sortOrder: 3, visibility: null, questions: serviceQuestions },
    { id: housing, title: 'Énergie, eau et assainissement', sortOrder: 4, visibility: null, questions: housingQuestions },
    { id: poverty, title: 'Pauvreté', sortOrder: 5, visibility: null, questions: povertyQuestions },
  ];

  return {
    questionnaireId: HOUSEHOLD_QUESTIONNAIRE_ID,
    versionNumber: HOUSEHOLD_VERSION,
    title: 'Enquête ménage',
    description: null,
    usage: 'questionnaire',
    category: 'menage',
    subjectType: 'planteur',
    instructions: null,
    confidentiality: 'standard',
    sections,
    answerRetention: 'inactive_branch',
    computedVariables: [{ stableKey: 'hhsize', expression: { kind: 'rosterLength', rosterKey: 'hh_roster' } }],
    reservations: [],
    childDetection: 'skip',
  };
}

export function buildHouseholdSnapshot(): QuestionnaireDefinitionSnapshot {
  return withOptionalQuestions(buildHouseholdSnapshotBase(), OPTIONAL_QUESTIONS.household);
}
