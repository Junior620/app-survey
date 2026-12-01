/**
 * GPS with the screen locked, for the walked contour (as GPS Waypoints): an Android foreground
 * service ("Relevé de parcelle en cours" notification) keeps receiving positions and hands them
 * to the capture screen. Opt-in, and only while the agent walks a contour.
 *
 * Needs a build that contains expo-task-manager; older builds report `unavailable`.
 */
import * as Location from 'expo-location';
import type { GpsFix } from './geometry';
import { toFix } from './useGpsStream';

export const BACKGROUND_WALK_TASK = 'scpb-background-walk';

type Listener = (fix: GpsFix) => void;
const listeners = new Set<Listener>();
/** Fixes received while no screen listens (the screen drains them when it subscribes again). */
const pending: GpsFix[] = [];
const MAX_PENDING = 5000;

type TaskManagerModule = typeof import('expo-task-manager');
let taskManager: TaskManagerModule | null = null;
let defined = false;

function emit(fix: GpsFix) {
  if (listeners.size === 0) {
    pending.push(fix);
    if (pending.length > MAX_PENDING) pending.shift();
    return;
  }
  listeners.forEach((l) => l(fix));
}

/** Must run when the JS bundle loads (root layout), so a restarted app still has the task. */
export function defineBackgroundWalkTask(): void {
  if (defined) return;
  defined = true;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    taskManager = require('expo-task-manager') as TaskManagerModule;
    taskManager.defineTask<{ locations?: Location.LocationObject[] }>(BACKGROUND_WALK_TASK, async ({ data, error }) => {
      if (error || !data?.locations) return;
      for (const loc of data.locations) emit(toFix(loc));
    });
  } catch {
    taskManager = null;
  }
}

export async function backgroundWalkAvailable(): Promise<boolean> {
  defineBackgroundWalkTask();
  if (!taskManager) return false;
  try {
    return await taskManager.isAvailableAsync();
  } catch {
    return false;
  }
}

export type BackgroundWalkStart = 'started' | 'denied' | 'unavailable' | 'error';

/**
 * Asks for "Allow all the time" (Android opens the location settings) and starts the service.
 */
export async function startBackgroundWalk(): Promise<BackgroundWalkStart> {
  if (!(await backgroundWalkAvailable())) return 'unavailable';
  try {
    const fg = await Location.requestForegroundPermissionsAsync();
    if (fg.status !== 'granted') return 'denied';
    const bg = await Location.requestBackgroundPermissionsAsync();
    if (bg.status !== 'granted') return 'denied';
    if (await Location.hasStartedLocationUpdatesAsync(BACKGROUND_WALK_TASK).catch(() => false)) return 'started';
    await Location.startLocationUpdatesAsync(BACKGROUND_WALK_TASK, {
      accuracy: Location.Accuracy.BestForNavigation,
      timeInterval: 1000,
      distanceInterval: 0,
      pausesUpdatesAutomatically: false,
      activityType: Location.ActivityType.Fitness,
      foregroundService: {
        notificationTitle: 'Relevé de parcelle en cours',
        notificationBody: 'SCPB Survey enregistre votre parcours, même écran verrouillé.',
        notificationColor: '#5B7A2E',
        killServiceOnDestroy: true,
      },
    });
    return 'started';
  } catch {
    return 'error';
  }
}

export async function stopBackgroundWalk(): Promise<void> {
  if (!taskManager) return;
  try {
    if (await Location.hasStartedLocationUpdatesAsync(BACKGROUND_WALK_TASK)) {
      await Location.stopLocationUpdatesAsync(BACKGROUND_WALK_TASK);
    }
  } catch {
    // Already stopped.
  }
  pending.length = 0;
}

/** Receives the background fixes; the fixes received while nobody listened come first. */
export function subscribeBackgroundWalk(listener: Listener): () => void {
  listeners.add(listener);
  const queued = pending.splice(0, pending.length);
  queued.forEach((f) => listener(f));
  return () => {
    listeners.delete(listener);
  };
}
