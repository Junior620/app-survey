import * as Application from 'expo-application';
import Constants from 'expo-constants';

/**
 * Two numbers tell what runs on a phone:
 *  - the version (app.json « version »), which changes with every update downloaded in the background;
 *  - the number of the installed APK (« versionCode »), read from Android. The one of app.json would
 *    be wrong here: it comes with the update, not with the APK.
 */
export function runningVersion(): string | null {
  return Constants.expoConfig?.version ?? Application.nativeApplicationVersion ?? null;
}

export function installedBuild(): string | null {
  return Application.nativeBuildVersion ?? null;
}

export function appVersionLabel(): string | null {
  const version = runningVersion();
  const build = installedBuild();
  return version && build ? `${version} (${build})` : version;
}
