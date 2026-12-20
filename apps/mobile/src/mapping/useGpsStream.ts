import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import * as Location from 'expo-location';
import type { GpsFix } from './geometry';

export type GpsState =
  | 'idle'
  | 'requesting'
  | 'denied'
  | 'services_off'
  | 'watching'
  | 'error';

export function toFix(loc: Location.LocationObject): GpsFix {
  return {
    latitude: loc.coords.latitude,
    longitude: loc.coords.longitude,
    accuracy: loc.coords.accuracy ?? null,
    altitude: loc.coords.altitude ?? null,
    timestamp: loc.timestamp,
    mocked: loc.mocked === true,
  };
}

/**
 * Foreground GPS stream (one fix per second, best accuracy). It stops when the app leaves the
 * foreground (`interrupted` tells the screen so) and starts again by itself when the app is back.
 * Positions in the background come from the walk service (backgroundWalk.ts).
 */
export function useGpsStream(onFix?: (fix: GpsFix) => void) {
  const [state, setState] = useState<GpsState>('idle');
  const [lastFix, setLastFix] = useState<GpsFix | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [interrupted, setInterrupted] = useState(false);
  const subRef = useRef<Location.LocationSubscription | null>(null);
  /** A start in progress: a second call waits for it instead of opening a second stream. */
  const startingRef = useRef<Promise<boolean> | null>(null);
  const onFixRef = useRef(onFix);
  onFixRef.current = onFix;

  const stop = useCallback(() => {
    subRef.current?.remove();
    subRef.current = null;
    setState((s) => (s === 'watching' ? 'idle' : s));
  }, []);

  const openStream = useCallback(async () => {
    if (subRef.current) return true;
    setError(null);
    setInterrupted(false);
    setState('requesting');
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        setState('denied');
        return false;
      }
      if (!(await Location.hasServicesEnabledAsync())) {
        if (Platform.OS === 'android') {
          // Opens the system dialog that turns location on.
          await Location.enableNetworkProviderAsync().catch(() => undefined);
        }
        if (!(await Location.hasServicesEnabledAsync())) {
          setState('services_off');
          return false;
        }
      }
      subRef.current = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.BestForNavigation,
          timeInterval: 1000,
          distanceInterval: 0,
          mayShowUserSettingsDialog: true,
        },
        (loc) => {
          const fix = toFix(loc);
          setLastFix(fix);
          onFixRef.current?.(fix);
        },
        (reason) => {
          setError(reason);
          setState('error');
        }
      );
      setState('watching');
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setState('error');
      return false;
    }
  }, []);

  const start = useCallback((): Promise<boolean> => {
    if (subRef.current) return Promise.resolve(true);
    if (!startingRef.current) {
      startingRef.current = openStream().finally(() => {
        startingRef.current = null;
      });
    }
    return startingRef.current;
  }, [openStream]);

  useEffect(() => {
    /** The stream was running when the app left the foreground: restart it on return. */
    let resumeOnReturn = false;
    const sub = AppState.addEventListener('change', (next) => {
      if (next !== 'active' && subRef.current) {
        subRef.current.remove();
        subRef.current = null;
        resumeOnReturn = true;
        setInterrupted(true);
        setState('idle');
      } else if (next === 'active' && resumeOnReturn) {
        resumeOnReturn = false;
        void start();
      }
    });
    return () => {
      sub.remove();
      subRef.current?.remove();
      subRef.current = null;
    };
  }, [start]);

  return { state, lastFix, error, interrupted, start, stop };
}
