/**
 * « Prendre ma position ici »: the agent stands on the spot (plantation, household) and one tap
 * records where it is. Used by the plot screen and the planter page.
 */
import * as Location from 'expo-location';
import { accuracyLevel, type MappingSettings } from './mappingSettings';
import type { PlantationPosition } from './plantationPosition';

/** Listens to the GPS a few seconds and keeps the most precise reading (stops early once excellent). */
async function readBestPosition(goodEnoughM: number, maxMs = 8000): Promise<Location.LocationObject | null> {
  let best: Location.LocationObject | null = null;
  let sub: Location.LocationSubscription | null = null;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, maxMs);
    Location.watchPositionAsync(
      { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 1000, distanceInterval: 0 },
      (loc) => {
        const acc = loc.coords.accuracy ?? Number.POSITIVE_INFINITY;
        if (!best || acc < (best.coords.accuracy ?? Number.POSITIVE_INFINITY)) best = loc;
        if (acc <= goodEnoughM) {
          clearTimeout(timer);
          resolve();
        }
      }
    )
      .then((s) => {
        sub = s;
      })
      .catch(() => {
        clearTimeout(timer);
        resolve();
      });
  });
  (sub as Location.LocationSubscription | null)?.remove();
  return best;
}

export type TakePositionResult =
  /** `weak`: usable, but the agent should confirm (medium or unknown accuracy). */
  | { ok: true; position: PlantationPosition; weak: boolean }
  | { ok: false; title: string; message: string };

export async function takeCurrentPosition(
  settings: Pick<MappingSettings, 'accuracyExcellentM' | 'accuracyAcceptableM' | 'accuracyWeakM' | 'allowExternalGnss'>
): Promise<TakePositionResult> {
  const perm = await Location.requestForegroundPermissionsAsync();
  if (!perm.granted) {
    return { ok: false, title: 'Permission refusée', message: 'Autorisez la localisation pour prendre la position.' };
  }
  if (!(await Location.hasServicesEnabledAsync().catch(() => true))) {
    return { ok: false, title: 'GPS désactivé', message: 'Activez la localisation du téléphone, puis réessayez.' };
  }
  const loc = await readBestPosition(settings.accuracyExcellentM);
  if (!loc) {
    return { ok: false, title: 'Pas de signal GPS', message: 'Placez-vous à découvert, loin des toits, puis réessayez.' };
  }
  if (loc.mocked && !settings.allowExternalGnss) {
    return {
      ok: false,
      title: 'Position refusée',
      message: 'Le téléphone donne une position fictive. Désactivez l’application de fausse position.',
    };
  }
  const accuracyM = loc.coords.accuracy != null ? Math.round(loc.coords.accuracy) : null;
  const level = accuracyLevel(accuracyM, settings);
  if (level === 'blocked') {
    return {
      ok: false,
      title: 'Précision trop faible',
      message: `Le GPS est précis à ${accuracyM} m seulement. Mettez-vous à découvert et réessayez.`,
    };
  }
  return {
    ok: true,
    weak: level === 'weak' || level === 'unknown',
    position: {
      lat: loc.coords.latitude,
      lng: loc.coords.longitude,
      accuracyM,
      altitude: loc.coords.altitude ?? null,
      capturedAt: new Date(loc.timestamp || Date.now()).toISOString(),
    },
  };
}

/** Question shown before keeping a medium-accuracy reading. */
export function weakPositionMessage(accuracyM: number | null): string {
  return accuracyM != null
    ? `Le GPS est précis à ${accuracyM} m. Enregistrer quand même cette position ?`
    : 'La précision du GPS est inconnue. Enregistrer quand même cette position ?';
}
