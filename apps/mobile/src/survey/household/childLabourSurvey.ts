import type {
  QuestionDefinition,
  QuestionOptionDef,
  QuestionnaireDefinitionSnapshot,
  SectionDefinition,
} from '@appsurvey/shared/src/types/questionnaire';
import type { Expr } from '@appsurvey/shared/src/types/ruleAst';
import { HOUSEHOLD_QUESTIONNAIRE_ID } from './householdSurvey';
import { OPTIONAL_QUESTIONS, withOptionalQuestions } from '../optionalQuestions';

/**
 * Questionnaire enfant « Travail des enfants » (enquête de prévalence en zone cacaoyère),
 * à partir de A12. Un bloc par enfant de moins de 18 ans de la liste du ménage :
 * numéro d'ordre, prénom, sexe et âge (A12 à A15) viennent de l'Enquête ménage.
 */
export const CHILD_LABOUR_QUESTIONNAIRE_ID = 'protection-enfant-travail';
/** Version 2: « Autre, précisez », details and modules E, G are optional. */
export const CHILD_LABOUR_VERSION = 2;
export const CHILD_LABOUR_TITLE = 'Travail des enfants';
/** Members strictly under this age get a child block. */
export const CHILD_MAX_AGE_EXCLUSIVE = 18;
export const CHILD_LABOUR_EMPTY_MESSAGE =
  'Aucun enfant de moins de 18 ans dans l’Enquête ménage. Remplissez d’abord l’Enquête ménage : ' +
  'répondez « Oui » à « enfants de moins de 18 ans » et ajoutez chaque enfant avec son âge.';

function opts(pairs: Array<[string, string]>, exclusive: string[] = []): QuestionOptionDef[] {
  return pairs.map(([stableKey, label], index) => ({
    stableKey,
    label,
    sortOrder: index + 1,
    ...(exclusive.includes(stableKey) ? { isExclusive: true } : {}),
  }));
}

const yesNo = opts([
  ['1', 'Oui'],
  ['0', 'Non'],
]);

const eq = (field: string, value: string | number): Expr => ({ kind: 'equals', field, value });
const has = (field: string, value: string): Expr => ({ kind: 'contains', field, value });
const not = (condition: Expr): Expr => ({ kind: 'not', condition });
const any = (...conditions: Expr[]): Expr => ({ kind: 'or', conditions });
const all = (...conditions: Expr[]): Expr => ({ kind: 'and', conditions });
const oneOf = (field: string, ...codes: string[]): Expr => any(...codes.map((code) => eq(field, code)));

const CLASSES: Array<[string, string]> = [
  ['1', 'Maternelle'],
  ['2', 'CP1'],
  ['3', 'CP2'],
  ['4', 'CE1'],
  ['5', 'CE2'],
  ['6', 'CM1'],
  ['7', 'CM2'],
  ['8', '6ème'],
  ['9', '5ème'],
  ['10', '4ème'],
  ['11', '3ème'],
  ['12', '2nde'],
  ['13', '1ère'],
  ['14', 'Terminale'],
  ['15', '1ère Année BTS'],
  ['16', '2ème Année BTS'],
  ['17', 'Université'],
];

const ACTIVITIES: Array<[string, string]> = [
  ['A', 'Travailler ou aider dans le champ (de la famille ou d’une autre personne, par exemple une parcelle de cacao), un jardin potager, ou s’occuper d’animaux'],
  ['B', 'Aider dans une entreprise familiale ou de quelqu’un d’autre, avec ou sans rémunération, ou gérer sa propre entreprise'],
  ['C', 'Produire ou vendre des articles, objets d’artisanat, vêtements, produits alimentaires ou agricoles'],
  ['D', 'Exercer toute autre activité en échange d’un revenu en espèces ou en nature'],
  ['E', 'Aider aux tâches ménagères'],
  ['F', 'Aucune de ces activités'],
];

const HAZARDS: Array<[string, string]> = [
  ['A', 'Défrichage'],
  ['B', 'Abattage des arbres'],
  ['C', 'Brûlage des parcelles'],
  ['D', 'Chasse aux gibiers avec une arme'],
  ['E', 'Bûcheronnage (travail de bûcheron)'],
  ['F', 'Production de charbon de bois'],
  ['G', 'Dessouchage'],
  ['H', 'Trouaison'],
  ['I', 'Écabossage avec une machette ou tout autre outil tranchant'],
  ['J', 'Récolte avec une machette ou une faucille'],
  ['K', 'Manipulation de produits agrochimiques'],
  ['L', 'Conduite d’engins motorisés'],
  ['M', 'Travail de nuit (entre 19 h 00 et 7 h 00 du matin)'],
  ['N', 'Longues heures sur des tâches non dangereuses (plus de 4 h par jour les jours fériés ou de fin de semaine, ou 2 h par jour les jours d’école)'],
  ['O', 'Port de charges lourdes (fille 14-15 ans : plus de 8 kg ; fille 16-17 ans : plus de 10 kg ; garçon 14-15 ans : plus de 15 kg ; garçon 16-17 ans : plus de 20 kg)'],
  ['P', 'Aucune des tâches mentionnées'],
];

const CHORES: Array<[string, string]> = [
  ['A', 'Aller chercher de l’eau potable à un point d’eau'],
  ['B', 'Ramasser du bois pour la cuisine'],
  ['C', 'Faire les courses'],
  ['D', 'Cuisiner ou préparer la nourriture'],
  ['E', 'Faire la vaisselle ou nettoyer la maison'],
  ['F', 'Laver les vêtements'],
  ['G', 'S’occuper des enfants'],
  ['H', 'S’occuper d’une personne âgée ou malade'],
  ['I', 'Autres tâches ménagères'],
  ['J', 'Aucune de ces tâches'],
];

const DAYS: Array<[string, string]> = [
  ['mon', 'Lundi'],
  ['tue', 'Mardi'],
  ['wed', 'Mercredi'],
  ['thu', 'Jeudi'],
  ['fri', 'Vendredi'],
  ['sat', 'Samedi'],
  ['sun', 'Dimanche'],
];

const WELLBEING: Array<[string, string]> = [
  ['4', 'Tout le temps'],
  ['3', 'Souvent'],
  ['2', 'De temps en temps'],
  ['1', 'Pas souvent'],
  ['0', 'Jamais'],
];

const NO_ANSWER = 'ATTENTION : Ne pas lire les réponses à l’enfant.';

function buildChildLabourSnapshotBase(): QuestionnaireDefinitionSnapshot {
  let n = 1;
  const q = (
    sectionId: string,
    stableKey: string,
    type: QuestionDefinition['type'],
    label: string,
    extra: Partial<QuestionDefinition> = {}
  ): QuestionDefinition => ({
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
  const other = (sectionId: string, stableKey: string, field: string, code: string, label = 'Autre. Précisez') =>
    q(sectionId, stableKey, 'short_text', label, { enablement: has(field, code) });

  // ── A. Identification (A12 à A15 viennent de l'Enquête ménage) ──
  const a = 'cl-a';
  const identification = [
    q(a, 'cl_parents', 'single_choice', 'A16. Vis-tu avec ton père et ta mère (parents biologiques) ?', {
      help: 'Numéro d’ordre, prénom, sexe et âge de l’enfant (A12 à A15) sont repris de l’Enquête ménage.',
      options: opts([
        ['1', 'Oui, je vis avec mes deux parents biologiques'],
        ['2', 'Je vis avec ma mère'],
        ['3', 'Je vis avec mon père'],
        ['4', 'Non, je ne vis avec aucun de mes parents biologiques'],
      ]),
    }),
    q(a, 'cl_parents_why', 'single_choice', 'A17. Pourquoi est-ce que tu ne vis pas avec tes parents ?', {
      enablement: eq('cl_parents', '4'),
      options: opts([
        ['1', 'Décédé'],
        ['2', 'Divorcé(e) / séparé(e)'],
        ['3', 'Travaillent ailleurs'],
        ['4', 'L’enfant fréquente l’école en dehors du lieu de résidence de ses parents'],
        ['5', 'Abandonné par ses parents'],
        ['6', 'Confié aux soins d’un parent (par le parent)'],
        ['7', 'Autre'],
      ]),
    }),
    q(a, 'cl_parents_why_oth', 'short_text', 'A17. Autre raison. Précisez', { enablement: eq('cl_parents_why', '7') }),
  ];

  // ── B. Scolarisation ──
  const b = 'cl-b';
  const enrolled = eq('cl_school_now', '1');
  const notEnrolled = eq('cl_school_now', '0');
  const schooling = [
    q(b, 'cl_school_now', 'single_choice', 'B1. Est-ce que tu es inscrit(e) à l’école pour l’année scolaire en cours ?', { options: yesNo }),
    q(b, 'cl_school_ever', 'single_choice', 'B1.1. Es-tu déjà allé(e) à l’école ?', { enablement: notEnrolled, options: yesNo }),
    q(b, 'cl_stop_class', 'single_choice', 'B1.2. Dans quelle classe as-tu arrêté d’aller à l’école ?', {
      enablement: eq('cl_school_ever', '1'),
      options: opts(CLASSES),
    }),
    q(b, 'cl_stop_age', 'integer', 'B1.2. À quel âge as-tu arrêté d’aller à l’école ?', {
      enablement: eq('cl_school_ever', '1'),
      config: { unit: 'ans' },
      validationRules: [
        {
          id: 'V-stop-age',
          assertion: all(
            { kind: 'greaterThanOrEqual', field: 'self', value: 2 },
            { kind: 'lessThanOrEqual', field: 'self', value: { ref: 'age' } }
          ),
          message: 'ERREUR : L’âge d’arrêt ne peut pas dépasser l’âge de l’enfant.',
        },
      ],
    }),
    q(b, 'cl_noschool_why', 'multi_choice', 'B1.3. Si tu n’as jamais été à l’école ou si tu as arrêté d’y aller, pourquoi ?', {
      help: NO_ANSWER,
      enablement: notEnrolled,
      options: opts(
        [
          ['1', 'Frais d’inscription élevés'],
          ['2', 'Pas d’uniforme scolaire'],
          ['3', 'Coût élevé du matériel'],
          ['4', 'Je ne me sens pas en sécurité à l’école'],
          ['5', 'Absence de certificat de naissance'],
          ['6', 'L’école est trop loin de la maison'],
          ['7', 'Je dois aider aux activités agricoles'],
          ['8', 'Je dois aider aux tâches ménagères'],
          ['9', 'Manque d’enseignants / absence d’enseignants'],
          ['10', 'Trop vieux pour aller à l’école'],
          ['11', 'Je ne suis pas intéressé(e) par l’école'],
          ['12', 'Autre'],
          ['9998', 'Refuse de répondre'],
        ],
        ['9998']
      ),
    }),
    other(b, 'cl_noschool_why_oth', 'cl_noschool_why', '12'),
    q(b, 'cl_class', 'single_choice', 'B2.1. Quelle classe fais-tu ?', { enablement: enrolled, options: opts(CLASSES) }),
    q(b, 'cl_items', 'multi_choice', 'B3. Possèdes-tu chacun des articles suivants, en bon état, que tu ne partages avec aucun de tes frères et sœurs ou autres enfants ?', {
      enablement: enrolled,
      options: opts(
        [
          ['A', 'Uniforme scolaire'],
          ['B', 'Cahier d’exercices'],
          ['C', 'Livres'],
          ['D', 'Couverture'],
          ['E', 'Des instruments de géométrie'],
          ['F', 'Un paquet de crayons de couleur'],
          ['G', 'Stylo'],
          ['H', 'Crayon'],
          ['I', 'Basket (chaussures fermées) / Lêkê'],
          ['J', 'Sandale / Tapête'],
          ['K', 'Aucun de ces articles'],
        ],
        ['K']
      ),
    }),
    q(b, 'cl_missed', 'single_choice', 'B4. Est-ce que tu as déjà manqué les cours depuis le début de cette année scolaire ?', {
      enablement: enrolled,
      options: yesNo,
    }),
    q(b, 'cl_missed_days', 'single_choice', 'B4.1. Pendant combien de jours ?', {
      enablement: eq('cl_missed', '1'),
      options: opts([
        ['1', '1 à 3 jours'],
        ['2', '3 jours à 2 semaines'],
        ['3', '2 semaines ou plus'],
      ]),
    }),
    q(b, 'cl_missed_why', 'multi_choice', 'B4.2. Pourquoi ?', {
      help: NO_ANSWER,
      enablement: eq('cl_missed', '1'),
      options: opts(
        [
          ['1', 'Parce que j’étais malade / blessé(e)'],
          ['2', 'Parce que je devais aider aux champs'],
          ['3', 'Parce que je devais aider aux tâches ménagères'],
          ['4', 'Pas possible de se rendre à l’école (transport, problèmes sur la route, mauvais temps)'],
          ['5', 'Obligations dans le ménage / la communauté'],
          ['6', 'Obligations dans un lieu éloigné'],
          ['7', 'Je devais assister à des services religieux / des funérailles / une cérémonie sociale'],
          ['9', 'Je n’avais pas de vêtements propres ou de chaussures à porter'],
          ['10', 'Mes parents ne pouvaient pas me donner d’argent pour la nourriture'],
          ['11', 'L’enseignant était absent'],
          ['12', 'Parce que je ne me sentais pas en sécurité à l’école'],
          ['13', 'Autre'],
          ['9999', 'Pas de réponse'],
        ],
        ['9999']
      ),
    }),
    other(b, 'cl_missed_far', 'cl_missed_why', '6', 'B4.3. Obligations dans un lieu éloigné : peux-tu m’en dire plus à ce sujet ?'),
    other(b, 'cl_missed_why_oth', 'cl_missed_why', '13'),
  ];

  // ── C. Activités de l'enfant ──
  const c = 'cl-c';
  const workedWeek = not(has('cl_act_7d', 'F'));
  const workedYear = any(not(has('cl_act_7d', 'F')), not(has('cl_act_12m', 'F')), eq('cl_cocoa_7d', '1'), eq('cl_cocoa_12m', '1'));
  const fieldWork = any(has('cl_act_7d', 'A'), has('cl_act_12m', 'A'), eq('cl_cocoa_7d', '1'), eq('cl_cocoa_12m', '1'));
  const under10 = { kind: 'lessThan', field: 'age', value: 10 } as Expr;
  const tenOrMore = { kind: 'greaterThanOrEqual', field: 'age', value: 10 } as Expr;
  const activities = [
    q(c, 'cl_act_7d', 'multi_choice', 'C1. Au cours des 7 derniers jours, as-tu fait l’une des activités suivantes, même pendant une heure seulement ?', {
      help: 'Je vais maintenant t’interroger sur le travail que tu fais dans l’agriculture (dans les plantations de cacao et hors cacao) au cours des 7 derniers jours.',
      options: opts(ACTIVITIES, ['F']),
    }),
    q(c, 'cl_cocoa_7d', 'single_choice', 'C2. Au cours des 7 derniers jours, as-tu travaillé dans un champ de cacao pendant au moins une heure ?', {
      help:
        'Si l’enfant a accompagné un parent au champ sans faire aucun travail, indiquez « Non ». Le champ de cacao est la parcelle du ménage ou toute autre exploitation cacaoyère. ' +
        'Une heure peut être répartie sur plusieurs périodes (30 minutes un jour et 30 minutes un autre jour).',
      options: yesNo,
    }),
    q(c, 'cl_act_12m', 'multi_choice', 'C3. Au cours des 12 derniers mois, as-tu pratiqué l’une des activités suivantes, même pendant une heure seulement ?', {
      help: 'Maintenant, je voudrais que tu penses à ce que tu as fait il y a un peu plus longtemps : l’année passée.',
      options: opts(ACTIVITIES, ['F']),
    }),
    q(c, 'cl_cocoa_12m', 'single_choice', 'C4. Et au cours des 12 derniers mois, as-tu travaillé dans un champ de cacao pendant au moins une heure ?', {
      options: yesNo,
    }),
    q(c, 'cl_hazard_7d', 'multi_choice', 'C5. Au cours des 7 derniers jours, lesquels des travaux suivants as-tu faits ?', {
      options: opts(HAZARDS, ['P']),
    }),
    q(c, 'cl_hazard_12m', 'multi_choice', 'C6. Au cours des 12 derniers mois, lesquels des travaux suivants as-tu faits ?', {
      options: opts(HAZARDS, ['P']),
    }),
    q(c, 'cl_chores_7d', 'multi_choice', 'C9. Au cours des 7 derniers jours, as-tu effectué l’une des tâches suivantes pour ce ménage ?', {
      options: opts(CHORES, ['J']),
    }),
    other(c, 'cl_chores_7d_oth', 'cl_chores_7d', 'I', 'C9. Autres tâches ménagères. Précisez'),
    q(c, 'cl_chores_12m', 'multi_choice', 'C10. Et au cours des 12 derniers mois, as-tu effectué l’une des tâches suivantes pour ce ménage ?', {
      options: opts(CHORES, ['J']),
    }),
    other(c, 'cl_chores_12m_oth', 'cl_chores_12m', 'I', 'C10. Autres tâches ménagères. Précisez'),
    q(c, 'cl_days_morning', 'multi_choice', 'C11. Au cours des 7 derniers jours, quels jours as-tu travaillé le MATIN ?', {
      help: 'Enfant de moins de 10 ans : cochez les jours où l’enfant a travaillé le matin.',
      enablement: all(workedWeek, under10),
      options: opts([...DAYS, ['none', 'Aucun jour le matin']], ['none']),
    }),
    q(c, 'cl_days_afternoon', 'multi_choice', 'C11. Au cours des 7 derniers jours, quels jours as-tu travaillé l’APRÈS-MIDI ?', {
      help: 'Enfant de moins de 10 ans : cochez les jours où l’enfant a travaillé l’après-midi.',
      enablement: all(workedWeek, under10),
      options: opts([...DAYS, ['none', 'Aucun jour l’après-midi']], ['none']),
    }),
    ...DAYS.map(([code, day]) =>
      q(c, `cl_hours_${code}`, 'integer', `C11. ${day} : combien d’heures as-tu travaillé ?`, {
        help: 'Enfant de 10 ans ou plus : estimez le nombre d’heures travaillées ce jour-là (0 si pas de travail).',
        enablement: all(workedWeek, tenOrMore),
        config: { unit: 'heures' },
        validationRules: [
          {
            id: 'V-hours',
            assertion: all(
              { kind: 'greaterThanOrEqual', field: 'self', value: 0 },
              { kind: 'lessThanOrEqual', field: 'self', value: 24 }
            ),
            message: 'ERREUR : Le nombre d’heures doit être entre 0 et 24.',
          },
        ],
      })
    ),
    q(c, 'cl_worked_for', 'multi_choice', 'C12. Au cours des 12 derniers mois, pour qui as-tu travaillé ?', {
      enablement: workedYear,
      options: opts(
        [
          ['A', 'Mes parents'],
          ['B', 'Un autre membre de la famille'],
          ['C', 'Un ami de ma mère et de mon père'],
          ['D', 'Mon ami'],
          ['E', 'Un homme qui possède la plantation ou le champ'],
          ['F', 'Un entrepreneur qui loue la plantation ou le champ'],
          ['G', 'Moi-même'],
          ['H', 'Autre'],
          ['9999', 'Ne sait pas'],
        ],
        ['9999']
      ),
    }),
    other(c, 'cl_worked_for_oth', 'cl_worked_for', 'H'),
    q(c, 'cl_start_age', 'integer', 'C13. À quel âge as-tu commencé à travailler dans les champs ?', {
      enablement: fieldWork,
      config: { unit: 'ans' },
      validationRules: [
        {
          id: 'V-start-age',
          assertion: all(
            { kind: 'greaterThanOrEqual', field: 'self', value: 1 },
            { kind: 'lessThanOrEqual', field: 'self', value: { ref: 'age' } }
          ),
          message: 'ERREUR : L’âge de début ne peut pas dépasser l’âge de l’enfant.',
        },
      ],
    }),
  ];

  // ── E. Bien-être (WHO-5) ──
  const e = 'cl-e';
  const wellbeing = [
    ['cl_wb_mood', 'E1. Je me suis senti(e) bien et de bonne humeur'],
    ['cl_wb_calm', 'E2. Je me suis senti(e) calme et tranquille'],
    ['cl_wb_energy', 'E3. Je me suis senti(e) plein(e) d’énergie et en bonne santé'],
    ['cl_wb_rested', 'E4. Au matin, je me suis réveillé(e) en pleine forme'],
    ['cl_wb_interest', 'E5. J’ai fait plein de choses qui m’intéressaient pendant la journée'],
  ].map(([key, label], index) =>
    q(e, key, 'single_choice', `Au cours des deux dernières semaines : ${label}`, {
      help:
        index === 0
          ? 'Lisez : « Je vais dire une phrase. Pour chaque phrase, tu me diras si tu t’es senti(e) ainsi tout le temps, souvent, de temps en temps, pas souvent ou jamais. »'
          : null,
      options: opts(WELLBEING),
    })
  );

  // ── F. Blessures et douleurs ──
  const f = 'cl-f';
  const injured = all(not(has('cl_injury', 'M')), not(has('cl_injury', '9999')));
  const injuries = [
    q(f, 'cl_injury', 'multi_choice', 'F1. As-tu subi l’une des blessures suivantes liées aux travaux agricoles effectués pendant les 12 derniers mois ?', {
      help: NO_ANSWER,
      options: opts(
        [
          ['A', 'Plaies / coupures'],
          ['B', 'Fractures'],
          ['C', 'Morsures de serpents'],
          ['D', 'Piqûres d’insectes (abeilles, guêpes, scorpion…)'],
          ['H', 'Brûlures'],
          ['I', 'Démangeaisons ou égratignures'],
          ['J', 'Problèmes respiratoires, toux, douleur lors de la respiration'],
          ['K', 'Problèmes des yeux (yeux qui grattent, troubles de la vision)'],
          ['L', 'Autre'],
          ['M', 'Je n’ai eu aucune blessure'],
          ['9999', 'Ne sait pas / ne veut pas répondre'],
        ],
        ['M', '9999']
      ),
    }),
    other(f, 'cl_injury_oth', 'cl_injury', 'L'),
    q(f, 'cl_injury_times', 'single_choice', 'F2. Combien de fois te rappelles-tu avoir été blessé(e) en effectuant un travail agricole au cours des 12 derniers mois ?', {
      enablement: injured,
      options: opts([
        ['1', '1 à 2 fois'],
        ['2', '3 à 4 fois'],
        ['3', '5 fois ou plus'],
        ['9999', 'Ne sait pas / refuse de répondre'],
      ]),
    }),
    q(f, 'cl_injury_conseq', 'multi_choice', 'F3. Quelles ont été les conséquences de la blessure la plus grave dont tu te souviens ?', {
      help: NO_ANSWER,
      enablement: injured,
      options: opts(
        [
          ['A', 'Une douleur très forte'],
          ['B', 'J’étais très malade ou épuisé(e)'],
          ['C', 'J’ai dû subir un traitement dans un centre de santé'],
          ['D', 'J’ai dû subir un traitement dans un hôpital'],
          ['E', 'J’ai dû subir un traitement traditionnel'],
          ['F', 'Je ne pouvais pas continuer à travailler'],
          ['G', 'Je ne pouvais plus aller à l’école'],
          ['H', 'Autre'],
          ['9999', 'Ne sait pas / refuse de répondre'],
        ],
        ['9999']
      ),
    }),
    other(f, 'cl_injury_conseq_oth', 'cl_injury_conseq', 'H'),
    q(f, 'cl_school_affected', 'single_choice', 'F4. Est-ce que le travail dans les champs de cacao a affecté ta scolarité ou ton apprentissage à l’école de quelque manière que ce soit au cours des 12 derniers mois ?', {
      enablement: any(eq('cl_cocoa_7d', '1'), eq('cl_cocoa_12m', '1')),
      options: yesNo,
    }),
    q(f, 'cl_school_affected_how', 'multi_choice', 'F4.1. Si oui, comment ?', {
      help: NO_ANSWER,
      enablement: eq('cl_school_affected', '1'),
      options: opts(
        [
          ['A', 'J’ai manqué l’école parce que j’étais blessé(e)'],
          ['B', 'J’ai manqué l’école parce que j’étais malade'],
          ['C', 'J’étais très fatigué(e) pendant les leçons'],
          ['D', 'J’ai manqué l’école / les cours parce que je travaillais'],
          ['E', 'Je n’ai pas pu faire mes devoirs parce que je travaillais'],
          ['F', 'Je n’ai pas pu étudier pour les examens parce que je travaillais'],
          ['G', 'Je ne pouvais pas du tout aller à l’école'],
          ['X', 'Autre'],
          ['9999', 'Ne sait pas / refuse de répondre'],
        ],
        ['9999']
      ),
    }),
    other(f, 'cl_school_affected_oth', 'cl_school_affected_how', 'X'),
  ];

  // ── G. Apprentissage (cartes de stimulation) ──
  const g = 'cl-g';
  const refused: [string, string] = ['9999', 'L’enfant a refusé d’essayer'];
  const scoreOf3 = (what: string): QuestionOptionDef[] =>
    opts([
      ['0', `0 ${what} sur 3`],
      ['1', `1 ${what} sur 3`],
      ['2', `2 ${what} sur 3`],
      ['3', `3 ${what} sur 3`],
      refused,
    ]);
  const passFail = (failLabel: string, passLabel: string) =>
    opts([
      ['0', failLabel],
      ['1', passLabel],
      refused,
    ]);
  const MINUTE = 'Si l’enfant n’a pas terminé après 1 minute, dites « merci pour ton effort, continuons ».';
  const learning = [
    q(g, 'cl_read_letters', 'single_choice', 'G1. Je vais te montrer une lettre, pourrais-tu me la lire ?', {
      help:
        'Ce n’est pas un examen, c’est un jeu entre nous. Montrez les 3 cartes LETTRES l’une après l’autre et demandez à l’enfant de lire chaque lettre. ' +
        MINUTE,
      options: scoreOf3('lettre(s) lue(s)'),
    }),
    q(g, 'cl_read_words', 'single_choice', 'G2. Maintenant, essayons les mots, peux-tu les lire pour moi ?', {
      help: `Montrez les 3 cartes MOTS l’une après l’autre. ${MINUTE}`,
      enablement: oneOf('cl_read_letters', '1', '2', '3'),
      options: scoreOf3('mot(s) lu(s)'),
    }),
    q(g, 'cl_read_sentence', 'single_choice', 'G3. Maintenant essayons une phrase, peux-tu lire ceci pour moi ?', {
      help: `Montrez la carte PHRASE et demandez à l’enfant de la lire à haute voix. ${MINUTE}`,
      enablement: oneOf('cl_read_words', '1', '2', '3'),
      options: passFail('L’enfant n’a pas pu lire la phrase', 'L’enfant a pu lire la phrase'),
    }),
    q(g, 'cl_write_sentence', 'single_choice', 'G4. Essayons maintenant d’écrire une phrase. Peux-tu écrire la phrase suivante pour moi ?', {
      help: `Dictez une phrase simple, clairement, et répétez-la si nécessaire. Même avec des fautes d’orthographe, si l’enfant peut l’écrire, choisissez « a pu écrire ». ${MINUTE}`,
      enablement: eq('cl_read_sentence', '1'),
      options: passFail('L’enfant n’a pas pu écrire la phrase', 'L’enfant a pu écrire la phrase'),
    }),
    q(g, 'cl_numbers', 'single_choice', 'G5. Maintenant, jouons avec des chiffres. Peux-tu me dire quel est ce chiffre ?', {
      help: `Montrez les 3 cartes CHIFFRES l’une après l’autre. ${MINUTE}`,
      options: scoreOf3('chiffre(s) reconnu(s)'),
    }),
    q(g, 'cl_addition', 'single_choice', 'G6. Regarde cette addition et dis-moi le résultat.', {
      help: `Montrez la carte ADDITION. ${MINUTE}`,
      enablement: oneOf('cl_numbers', '1', '2', '3'),
      options: passFail('L’enfant n’a pas su faire l’addition', 'L’enfant a su faire l’addition'),
    }),
    q(g, 'cl_multiplication', 'single_choice', 'G7. Et maintenant, celle-là. Peux-tu me dire le résultat ?', {
      help: `Montrez la carte MULTIPLICATION. ${MINUTE}`,
      enablement: eq('cl_addition', '1'),
      options: passFail('L’enfant n’a pas su faire la multiplication', 'L’enfant a su faire la multiplication'),
    }),
    q(g, 'cl_division', 'single_choice', 'G8. Et cette dernière : peux-tu me dire le résultat ?', {
      help: 'Montrez la carte DIVISION. Si l’enfant n’a pas terminé après 1 minute, dites « merci pour ton effort ».',
      enablement: eq('cl_multiplication', '1'),
      options: passFail('L’enfant n’a pas su faire la division', 'L’enfant a su faire la division'),
    }),
  ];

  const sub = (id: string, title: string, sortOrder: number, questions: QuestionDefinition[]): SectionDefinition => ({
    id,
    title,
    sortOrder,
    visibility: null,
    questions,
  });

  return {
    questionnaireId: CHILD_LABOUR_QUESTIONNAIRE_ID,
    versionNumber: CHILD_LABOUR_VERSION,
    title: CHILD_LABOUR_TITLE,
    description: null,
    usage: 'questionnaire',
    category: 'protection_enfant',
    subjectType: 'planteur',
    instructions: 'Questionnaire enfant : à poser à chaque enfant de moins de 18 ans du ménage, après l’accord du parent.',
    confidentiality: 'standard',
    answerRetention: 'inactive_branch',
    crossInstrumentFields: {
      age: HOUSEHOLD_QUESTIONNAIRE_ID,
      sex: HOUSEHOLD_QUESTIONNAIRE_ID,
    },
    childDetection: 'skip',
    requiresRoster: {
      rosterKey: 'hh_roster',
      questionnaireId: HOUSEHOLD_QUESTIONNAIRE_ID,
      emptyMessage: CHILD_LABOUR_EMPTY_MESSAGE,
    },
    sections: [
      {
        id: 'cl',
        title: CHILD_LABOUR_TITLE,
        sortOrder: 1,
        visibility: null,
        questions: [],
        sections: [
          {
            id: 'cl-child',
            title: 'A. Identification de l’enfant',
            sortOrder: 1,
            visibility: null,
            repeat: {
              rosterKey: 'hh_roster',
              sourceQuestionKey: 'hhlist',
              contextLabel: 'ENFANT',
              contextDetailKey: 'age',
            },
            questions: identification,
            sections: [
              sub(b, 'B. Scolarisation', 2, schooling),
              sub(c, 'C. Activités de l’enfant', 3, activities),
              sub(e, 'E. Bien-être de l’enfant', 4, wellbeing),
              sub(f, 'F. Blessures et douleurs', 5, injuries),
              sub(g, 'G. Apprentissage (lecture et calcul)', 6, learning),
            ],
          },
        ],
      },
    ],
  };
}

export function buildChildLabourSnapshot(): QuestionnaireDefinitionSnapshot {
  return withOptionalQuestions(buildChildLabourSnapshotBase(), OPTIONAL_QUESTIONS.childLabour);
}
