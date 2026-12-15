import type { ImageSourcePropType } from 'react-native';

/** Pictures bundled with the app for photo-card questions (config.optionImages). */
export const SURVEY_IMAGES: Record<string, ImageSourcePropType> = {
  swollen_shoot_1: require('../../assets/survey/swollen-shoot-1.jpg'),
  swollen_shoot_2: require('../../assets/survey/swollen-shoot-2.jpg'),
  mirides: require('../../assets/survey/mirides.jpg'),
  pourriture_brune_1: require('../../assets/survey/pourriture-brune-1.jpg'),
  pourriture_brune_2: require('../../assets/survey/pourriture-brune-2.jpg'),
};
