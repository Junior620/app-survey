/**
 * Fixed text of the « Procédure de protection » button: the same for every child and every
 * interview, available offline, and never derived from the answers.
 * DRAFT — to be validated by the protection team (contacts, numbers, conduct), see
 * docs/protection-enfant/REFERENTIEL.md. Until then it states only the general conduct.
 */
export const PROTECTION_PROCEDURE = {
  button: 'Procédure de protection',
  title: 'Procédure de protection',
  status: 'Texte provisoire, à valider par l’équipe de protection.',
  steps: [
    'Si un enfant est en danger grave maintenant (pulvérisation, blessure grave, menace) : faites cesser le danger si vous pouvez le faire sans risque, et éloignez l’enfant.',
    'Prévenez tout de suite votre responsable ou le référent protection de la coopérative, par téléphone.',
    'Ne confrontez pas la famille, ne promettez rien, ne prenez pas de photo de l’enfant.',
    'Si l’enfant ne veut plus répondre, arrêtez l’entretien. Ce n’est pas une faute.',
    'Notez seulement ce que vous avez vu vous-même, dans le bloc « Observation de l’agent » quand il existe.',
  ],
  close: 'Fermer',
} as const;
