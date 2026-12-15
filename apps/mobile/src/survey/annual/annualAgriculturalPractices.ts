import type {
  QuestionDefinition,
  QuestionOptionDef,
  SectionDefinition,
} from '@appsurvey/shared/src/types/questionnaire';
import type { Expr, PaperCodeMap, ValueExpr } from '@appsurvey/shared/src/types/ruleAst';

/** Version 15: the practice questions after removing repeats and merging (see exploitationAgricole). */
export const PRACTICE_QUESTION_KEYS = [
  'tree_type',
  'tree_nr',
  'treesplant_share',
  'tree_prune',
  'tree_species',
  'tree_species_oth',
  'tree_rev',
  'trees_isle',
  'erosion',
  'erosion_control',
  'erosion_control_oth',
  'mulch_type',
  'seedling',
  'seedling_oth',
  'replant_prog',
  'weeding',
  'weeding_oth',
  'pests_photos',
  'pests_eff',
  'pests_photos_mgt',
  'pests_photos_mgt_oth',
  'insect_observe',
  'irrigation',
] as const;

/** Questions of version 14 removed or merged into another one in version 15. */
export const PRACTICE_REMOVED_KEYS = [
  'trees_incoc', 'trees_planted',
  'treespecies_food', 'tree_food_oth', 'treefood_sell', 'treefood_rev',
  'treespecies_med', 'tree_med_oth', 'treemed_sell', 'treemed_rev',
  'treespecies_fire', 'tree_fire_oth', 'treefire_sell', 'treefire_rev',
  'treespecies_timb', 'tree_timb_oth', 'treetimb_sell', 'treetimb_rev',
  'treespecies_shade', 'treespecies_oth',
  'mulching', 'pests', 'pest_mgt', 'pest_mgt_oth', 'diseases', 'diseases_eff',
  'disease_mgt', 'diseasemgt_oth', 'prune_cocoa', 'san_harvest',
] as const;


const UNKNOWN = 9888;
const APPROX = 'ATTENTION : Insister pour avoir une approximation !';
const POSITIVE = 'ERREUR : La valeur renseignée doit être supérieure à 0.';
const HERBICIDE_ERROR = 'ERREUR : Les herbicides ne figuraient pas dans la liste des intrants utilisés. Veuillez corriger les données.';
const PESTICIDE_ERROR = 'ERREUR : Les pesticides ne figuraient pas dans la liste des intrants utilisés. Veuillez corriger les données.';
const FUNGICIDE_ERROR = 'ERREUR : Les fongicides ne figuraient pas dans la liste des intrants utilisés. Veuillez corriger les données.';
/** Tree types whose products can be sold: fruit, medicinal, firewood, timber, other. */
const TREE_SALE_ROWS: PaperCodeMap = { '1': '001', '2': '002', '3': '003', '4': '004', '999': '999' };

const unknown = [{ code: UNKNOWN, label: 'Ne sais pas' }];
const yesNo: QuestionOptionDef[] = [
  { stableKey: '01', label: 'Oui', sortOrder: 1 },
  { stableKey: '00', label: 'Non', sortOrder: 2 },
];

const cacaoOnParcel: Expr = {
  kind: 'countCompare',
  rosterKey: 'parcel_roster',
  where: { kind: 'contains', field: 'crop', value: '00003' },
  op: 'greaterThan',
  value: 0,
};

export const TREE_SPECIES_OPTIONS: QuestionOptionDef[] = [
  ['001', 'Caféier'],
  ['002', 'Palmier à huile'],
  ['003', 'Colatier'],
  ['004', 'Avocatier'],
  ['005', 'Oranger'],
  ['006', 'Citronnier'],
  ['007', 'Mandarinier'],
  ['008', 'Mirabelle'],
  ['009', 'Manguier'],
  ['010', 'Andok (mangue sauvage)'],
  ['011', 'Papayer'],
  ['012', 'Goyavier'],
  ['013', 'Safoutier'],
  ['014', 'Figuier'],
  ['015', 'Ilomba'],
  ['016', 'Njansang'],
  ['999', 'Autre'],
].map(([stableKey, label], index) => ({ stableKey, label, sortOrder: index + 1 }));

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

function review(id: string, dependency: string, assertion: Expr, message: string) {
  return { id, reviewRequired: true as const, dependency, assertion, message };
}

function equals(field: string, value: string): Expr {
  return { kind: 'equals', field, value };
}

function contains(field: string, value: string): Expr {
  return { kind: 'contains', field, value };
}

function containsAny(field: string, values: string[]): Expr {
  return { kind: 'or', conditions: values.map((value) => contains(field, value)) };
}

function inputDeclared(code: string): Expr {
  return {
    kind: 'countCompare',
    rosterKey: 'parcel_roster',
    where: contains('inpused', code),
    op: 'greaterThan',
    value: 0,
  };
}

function requiresInput(selfCode: string, inputCode: string): Expr {
  return {
    kind: 'or',
    conditions: [
      { kind: 'not', condition: contains('self', selfCode) },
      inputDeclared(inputCode),
    ],
  };
}

function section(
  id: string,
  title: string,
  sortOrder: number,
  questions: QuestionDefinition[],
  extra: Partial<SectionDefinition> = {}
): SectionDefinition {
  return { id, title, sortOrder, visibility: null, questions, ...extra };
}

/** Version 15: the sale amount is asked once per tree type (tree_roster), summed here. */
export function treesRevenueExpression(): ValueExpr {
  return { kind: 'sumRoster', rosterKey: 'tree_roster', field: 'tree_rev', unknownCode: UNKNOWN };
}

export function agriculturalPracticesSection(): SectionDefinition {
  const agro = 'agroforesterie';
  const rows = 'tree-rows';
  const suite = 'agro-suite';
  const farm = 'pratiques-agricoles';
  const problemSeen = containsAny('pests_photos', ['SS', 'MI', 'PB', '002', '003', 'D03', 'D04', 'D05', '999']);
  const treeRosterRule: Expr = {
    kind: 'and',
    conditions: [
      { kind: 'isAnswered', field: 'tree_type' },
      { kind: 'not', condition: contains('tree_type', '999') },
    ],
  };
  return section('pratiques', 'PRATIQUES AGRICOLES ET AGROFORESTIÈRES', 6, [], {
    enablement: cacaoOnParcel,
    sections: [
      section(agro, 'PRATIQUES AGROFORESTIÈRES', 1, [
        // Version 15: « avez-vous des arbres ? » and « de quels types ? » are one question.
        q(agro, 'tree_type', 'multi_choice', 'Quels types d’arbres (sauf bananiers) avez-vous dans vos parcelles de cacao ?', 2, {
          help: 'SAUF les BANANIERS ! Plusieurs réponses possibles.',
          options: [
            ...opts([
              ['001', 'Arbres fruitiers ou pour manger (feuilles, graines, fabrication de vin) SAUF BANANIERS'],
              ['002', 'Arbres médicament / propriétés médicinales'],
              ['003', 'Arbres pour bois de chauffage'],
              ['004', 'Arbres pour bois de construction / bois d’œuvre'],
              ['005', 'Fourrage arbre'],
              ['006', 'Arbres d’ombrage'],
              ['007', 'Arbre décoratif'],
              ['999', 'Autre'],
            ]),
            { stableKey: '000', label: 'Aucun arbre (sauf bananiers)', sortOrder: 9, isExclusive: true },
          ],
          warningRules: [
            review('enablement', 'tree_roster.enablement', treeRosterRule, 'SOURCE RULE NOT EXECUTED PENDING REVIEW'),
          ],
        }),
      ], {
        sections: [
          // Version 15: species and sales are asked here, for each type chosen (before: one block of
          // 4 questions per type after the list).
          section(rows, '', 2, [
            q(rows, 'tree_nr', 'integer', 'Combien de %rostertitle% avez-vous dans vos parcelles de cacao en tout ?', 3, {
              specialValues: unknown,
              validationRules: [{ id: 'V1', assertion: { kind: 'greaterThan', field: 'self', value: 0 }, message: POSITIVE }],
              warningRules: [
                review('total', 'trees_total', { kind: 'notEquals', field: 'self', value: 999 }, 'SOURCE RULE NOT EXECUTED PENDING REVIEW'),
                { id: 'W2', assertion: { kind: 'notEquals', field: 'self', value: UNKNOWN }, message: APPROX },
              ],
            }),
            // Version 15: « certains ont-ils été plantés ? » and « la majorité ? » are one question.
            q(rows, 'treesplant_share', 'single_choice', 'Ces %rostertitle% sont-ils plantés ou naturellement présents ?', 5, {
              help: 'Plantés : par l’agriculteur ou par quelqu’un d’autre. Naturels : ils étaient déjà là.',
              options: opts([
                ['0011', 'Tous plantés'],
                ['0001', 'Surtout plantés'],
                ['0002', 'Surtout naturellement présents'],
                ['0022', 'Tous naturellement présents'],
              ]),
            }),
            q(rows, 'tree_prune', 'single_choice', 'Taillez-vous ces %rostertitle% ?', 6, {
              help: 'L’élagage consiste à supprimer les branches et les chupons pour éviter l’infestation par les insectes.',
              options: yesNo,
            }),
            q(rows, 'tree_species', 'multi_choice', 'Quelles espèces de %rostertitle% avez-vous ?', 7, {
              options: TREE_SPECIES_OPTIONS,
            }),
            q(rows, 'tree_species_oth', 'short_text', 'Autre. Précisez', 8, {
              enablement: contains('tree_species', '999'),
            }),
            q(rows, 'tree_rev', 'integer', 'Combien avez-vous gagné au total %refperiod% en vendant les produits de %rostertitle% (en FCFA) ?', 9, {
              help: 'Fruits, feuilles, écorce, bois… Mettre 0 si rien n’a été vendu.',
              // Not asked for fodder, shade and decorative trees: their products are not sold.
              enablement: { kind: 'rowCodeInList', paperValues: [1, 2, 3, 4, 999], codeMap: TREE_SALE_ROWS },
              config: { unit: 'FCFA' },
              specialValues: unknown,
              validationRules: [{ id: 'V1', assertion: { kind: 'greaterThanOrEqual', field: 'self', value: 0 }, message: 'ERREUR : La valeur ne peut pas être négative.' }],
              warningRules: [{ id: 'W1', assertion: { kind: 'notEquals', field: 'self', value: UNKNOWN }, message: APPROX }],
            }),
          ], {
            repeat: { rosterKey: 'tree_roster', sourceQuestionKey: 'tree_type', contextLabel: 'TYPE D\'ARBRE' },
          }),
          section(suite, '', 3, [
            q(suite, 'trees_isle', 'single_choice', 'Avez-vous des lignes d’arbres ou des îlots d’arbres dans ou autour de l’une de vos parcelles ?', 7, {
              help: 'Raisons possibles : gestion des ravageurs et des maladies ou protection de la biodiversité.',
              options: yesNo,
            }),
          ]),
        ],
      }),
      section(farm, 'PRATIQUES AGRICOLES', 2, [
        q(farm, 'erosion', 'single_choice', 'Observez-vous une érosion/perte de sol sur votre parcelle (l’une de vos parcelles) ?', 26, {
          help: 'L’érosion est principalement causée par les fortes pluies et le vent.',
          options: opts([
            ['00', 'Pas d’érosion/perte de sol'],
            ['01', 'Légère érosion/perte de sol'],
            ['02', 'Érosion modérée/perte de sol'],
            ['03', 'Forte érosion/perte de sol'],
            ['04', 'Érosion sévère/perte de sol'],
          ]),
        }),
        q(farm, 'erosion_control', 'multi_choice', 'Sur votre ou vos parcelle(s), appliquez-vous des mesures de contrôle de l’érosion ?', 27, {
          options: opts([
            ['000', 'Aucun'],
            ['001', 'Fossés de drainage'],
            ['002', 'Terrasses'],
            ['003', 'Arbres'],
            ['004', 'Buissons'],
            ['005', 'Bandes de gazon'],
            ['006', 'Sacs de sable'],
            ['007', 'Bunds d’eau'],
            ['008', 'L’herbe de vétiver'],
            ['999', 'Autre'],
          ]),
        }),
        q(farm, 'erosion_control_oth', 'short_text', 'Autre. Précisez', 28, {
          enablement: contains('erosion_control', '999'),
        }),
        // Version 15: « pratiquez-vous le paillage ? » and « quel type ? » are one question.
        q(farm, 'mulch_type', 'single_choice', 'Quel type de paillage utilisez-vous sur vos parcelles ?', 30, {
          help: 'Le paillage consiste à répandre du matériel végétal sec ou des racines de plantain autour de la base des arbres de cacao, notamment pour conserver l’humidité du sol et limiter les mauvaises herbes.',
          options: opts([
            ['000', 'Pas de paillage'],
            ['001', 'Branches issues de la coupe de l’arbre'],
            ['002', 'Coques et cabosses de cacao'],
            ['003', 'Résidus d’autres plantes cultivées sur la parcelle'],
            ['004', 'Plastique'],
            ['999', 'Autre'],
          ]),
        }),
        q(farm, 'seedling', 'multi_choice', 'Comment avez-vous acquis les plants des cacaoyers ?', 31, {
          options: opts([
            ['001', 'Semis direct'],
            ['002', 'Repiquage'],
            ['003', 'Bouturage'],
            ['004', 'Greffage'],
            ['999', 'Autre'],
          ]),
        }),
        q(farm, 'seedling_oth', 'short_text', 'Autre. Précisez', 32, {
          enablement: contains('seedling', '999'),
        }),
        q(farm, 'replant_prog', 'single_choice', 'Dans vos parcelles de cacao, replantez-vous des cacaoyers sous les vieux cacaoyers ou à côté des arbres vieux ou morts ?', 33, {
          help: 'Replantation progressive, quand un arbre meurt.',
          options: yesNo,
        }),
        q(farm, 'weeding', 'multi_choice', 'Quelle méthode de désherbage utilisez-vous ?', 34, {
          options: opts([
            ['001', 'Désherbage manuel'],
            ['002', 'Herbicides'],
            ['003', 'Travail du sol'],
            ['004', 'Défrichage par le feu'],
            ['005', 'Inondation'],
            ['006', 'Rotation des cultures / cultures intercalaires'],
            ['000', 'Aucune méthode de désherbage'],
            ['999', 'Autre'],
          ]),
          validationRules: [{ id: 'V1', assertion: requiresInput('002', '05'), message: HERBICIDE_ERROR }],
        }),
        q(farm, 'weeding_oth', 'short_text', 'Autre. Précisez', 35, {
          enablement: contains('weeding', '999'),
        }),
        // Version 15: pests (ravageurs), diseases and the photo question are one question; the two
        // « gravité » questions are one; the three « moyens de lutte » questions are one; pruning and
        // sanitary harvest are answers of « moyens de lutte ».
        q(farm, 'pests_photos', 'multi_choice', 'Quels ravageurs et maladies avez-vous constatés %refperiod% dans vos parcelles de cacao ?', 36, {
          help: 'Montrez les photos au planteur et cochez chaque problème qu’il reconnaît. Plusieurs réponses possibles.',
          options: [
            ...opts([
              ['SS', 'Swollen shoot'],
              ['MI', 'Mirides (capsides)'],
              ['PB', 'Pourriture brune'],
              ['002', 'Foreurs de tiges'],
              ['003', 'Rats, souris, écureuils'],
              ['D03', 'Anthracnose'],
              ['D04', 'Chancre'],
              ['D05', 'Dieback'],
              ['999', 'Autre'],
            ]),
            { stableKey: '000', label: 'Aucun de ces problèmes', sortOrder: 10, isExclusive: true },
          ],
          config: {
            optionImages: {
              SS: ['swollen_shoot_1', 'swollen_shoot_2'],
              MI: ['mirides'],
              PB: ['pourriture_brune_1', 'pourriture_brune_2'],
            },
          },
        }),
        q(farm, 'pests_eff', 'single_choice', 'Ces ravageurs ou maladies ont-ils fait baisser fortement votre récolte de cacao %refperiod% ?', 37, {
          enablement: problemSeen,
          options: yesNo,
        }),
        q(farm, 'pests_photos_mgt', 'multi_choice', 'Quels sont les moyens de lutte que vous utilisez contre les ravageurs et les maladies ?', 38, {
          help: 'Plusieurs réponses possibles.',
          options: [
            ...opts([
              ['001', 'Traitement insecticide (par exemple contre les mirides)'],
              ['002', 'Traitement fongicide (par exemple contre la pourriture brune)'],
              ['009', 'Biopesticides ou lutte biologique'],
              ['008', 'Pièges (à phéromones ou autres)'],
              ['003', 'Récolte sanitaire : enlever et détruire les cabosses malades'],
              ['004', 'Taille, égourmandage et réglage de l’ombrage'],
              ['005', 'Désherbage régulier de la plantation'],
              ['006', 'Arrachage et destruction des cacaoyers malades (swollen shoot)'],
              ['007', 'Replantation avec des plants améliorés ou tolérants'],
              ['010', 'Récolter fréquemment'],
              ['011', 'Répartir les cabosses au lieu de les laisser en un gros tas'],
              ['012', 'Cultures barrières ou cultures associées'],
              ['999', 'Autre'],
            ]),
            { stableKey: '000', label: 'Aucun moyen de lutte', sortOrder: 14, isExclusive: true },
          ],
          validationRules: [
            { id: 'V1', assertion: requiresInput('001', '03'), message: PESTICIDE_ERROR },
            { id: 'V2', assertion: requiresInput('002', '04'), message: FUNGICIDE_ERROR },
          ],
        }),
        q(farm, 'pests_photos_mgt_oth', 'short_text', 'Autre. Précisez', 39, {
          enablement: contains('pests_photos_mgt', '999'),
        }),
        q(farm, 'insect_observe', 'single_choice', 'Sur vos parcelles de cacao, avez-vous (ou quelqu’un d’autre) pratiqué des observations afin d’établir la présence d’insectes avant de procéder à un traitement %refperiod% ?', 40, {
          help: 'Observation : Chercher les insectes présents (sans nécessairement les compter).',
          options: yesNo,
        }),
        q(farm, 'irrigation', 'single_choice', 'Dans votre parcelle (vos parcelles) de cacao, pratiquez-vous l’irrigation ?', 47, {
          help: 'Irrigation : apporter de l’eau au pied des cacaoyers, au moyen de petits canaux ou de tuyaux.',
          options: yesNo,
        }),
      ]),
    ],
  });
}
