import { AppState } from 'react-native';
import * as Updates from 'expo-updates';
import { CHECK_INTERVAL_MS, createUpdateDownloader } from './updatePolicy';

/**
 * New versions of the app without a new APK (screens, texts, calculations). Android parts still
 * need an APK. The library asks at each launch; an app kept open for days asks from here.
 */
export function startUpdateDownloads(): () => void {
  if (__DEV__ || !Updates.isEnabled) return () => undefined;
  const run = createUpdateDownloader({ check: Updates.checkForUpdateAsync, download: Updates.fetchUpdateAsync });
  const timer = setInterval(() => {
    if (AppState.currentState === 'active') void run();
  }, CHECK_INTERVAL_MS);
  const sub = AppState.addEventListener('change', (next) => {
    if (next === 'active') void run();
  });
  return () => {
    clearInterval(timer);
    sub.remove();
  };
}

/** True once a new version is on the phone and waits for the next launch. */
export function useUpdateReady(): boolean {
  return Updates.useUpdates().isUpdatePending;
}
