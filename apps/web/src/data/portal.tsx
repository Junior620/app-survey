import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { PortalDataSource } from './dataSource';
import type { Session } from '../domain/types';

type PortalState = {
  source: PortalDataSource;
  session: Session | null;
  ready: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
};

const PortalContext = createContext<PortalState | null>(null);

export function PortalProvider({ source, children }: { source: PortalDataSource; children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    source
      .currentSession()
      .then(setSession, () => setSession(null))
      .finally(() => setReady(true));
  }, [source]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      setSession(await source.signIn(email, password));
    },
    [source]
  );
  const signOut = useCallback(async () => {
    await source.signOut();
    clearCache();
    setSession(null);
  }, [source]);

  const value = useMemo(() => ({ source, session, ready, signIn, signOut }), [source, session, ready, signIn, signOut]);
  return <PortalContext.Provider value={value}>{children}</PortalContext.Provider>;
}

export function usePortal(): PortalState {
  const ctx = useContext(PortalContext);
  if (!ctx) throw new Error('PortalProvider manquant');
  return ctx;
}

/** Short cache so the header and a page asking the same thing make one call. */
const cache = new Map<string, { at: number; promise: Promise<unknown> }>();
const TTL_MS = 30_000;

export function clearCache(): void {
  cache.clear();
}

export function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.promise as Promise<T>;
  const promise = load();
  cache.set(key, { at: Date.now(), promise });
  promise.catch(() => cache.delete(key));
  return promise;
}

export type AsyncState<T> = { data: T | null; error: Error | null; loading: boolean; reload: () => void };

export function useAsync<T>(load: (() => Promise<T>) | null, deps: unknown[]): AsyncState<T> {
  const [state, setState] = useState<{ data: T | null; error: Error | null; loading: boolean }>({ data: null, error: null, loading: !!load });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!load) return;
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    load().then(
      (data) => alive && setState({ data, error: null, loading: false }),
      (error: Error) => alive && setState({ data: null, error, loading: false })
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { ...state, reload: () => setTick((t) => t + 1) };
}
