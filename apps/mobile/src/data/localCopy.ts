import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { useSyncStatusStore } from '../stores/useSyncStatusStore';
import { getDatabase } from './db';
import {
  COOPERATIVE_COUNTS_SQL,
  SEARCH_PLANTERS_SQL,
  SEARCH_PLOTS_SQL,
  type CooperativeCounts,
  type SearchableCopy,
  type SearchPlanter,
  type SearchPlot,
} from './localCopyViews';

/** Counts of what this phone received (the whole cooperative, migration 019). */
export async function loadCooperativeCounts(): Promise<CooperativeCounts> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<CooperativeCounts>(COOPERATIVE_COUNTS_SQL);
  if (!row) throw new Error('Lecture de la base locale impossible.');
  return row;
}

export async function loadSearchableCopy(): Promise<SearchableCopy> {
  const db = await getDatabase();
  const planters = await db.getAllAsync<SearchPlanter>(SEARCH_PLANTERS_SQL);
  const plots = await db.getAllAsync<SearchPlot>(SEARCH_PLOTS_SQL);
  return { planters, plots };
}

export type LocalRead<T> = { data: T | null; failed: boolean; reload: () => void };

/**
 * Reads the phone's copy when the screen opens, then again after each background reception: at the
 * first sign-in the screen opens before anything has arrived. `read` must be a stable function.
 */
export function useLocalCopy<T>(read: () => Promise<T>): LocalRead<T> {
  const [state, setState] = useState<{ data: T | null; failed: boolean }>({ data: null, failed: false });

  const load = useCallback(
    (isCurrent: () => boolean = () => true) => {
      read().then(
        (data) => {
          if (isCurrent()) setState({ data, failed: false });
        },
        () => {
          // Figures already read stay on screen; only a first failed read is shown as an error.
          if (isCurrent()) setState((s) => ({ data: s.data, failed: s.data === null }));
        }
      );
    },
    [read]
  );

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      const isCurrent = () => alive;
      load(isCurrent);
      // autoSync refreshes this store at the end of every reception, for all roles.
      const unsubscribe = useSyncStatusStore.subscribe((s) => {
        if (s.phase !== 'syncing') load(isCurrent);
      });
      return () => {
        alive = false;
        unsubscribe();
      };
    }, [load])
  );

  const reload = useCallback(() => load(), [load]);
  return { ...state, reload };
}
