import { create } from 'zustand';
import type { AuthState, LoginCredentials, StoredSession, UserRole } from '@appsurvey/shared';
import { AuthService, checkConnectivity } from '../services/authService';
import {
  getOnboardingStatus,
  getStoredSession,
  setOnboardingStatus,
} from '../services/secureStore';
import { isSupabaseConfigured } from '../services/supabaseConfig';
import { prepareDeviceForAccount } from '../data/accountSwitch';
import { claimFieldCases, eraseFieldCases, finishFieldErasure } from '../protectionCases/device';

/** Without a session saved on this phone, how long to wait for the server before showing the login page. */
const REMOTE_RESTORE_TIMEOUT_MS = 6000;

const roleOf = (session: StoredSession): UserRole =>
  session.profile?.role || (session.user?.role as UserRole) || 'AGENT_TERRAIN';

/**
 * Brings the server session up to date in the background (new token, latest profile and role).
 * It never signs anyone out: without network, or if the server does not answer, the account stays
 * open on the phone with what it already knows, and Supabase renews the token when the network is back.
 */
async function refreshRemoteInBackground(
  set: (partial: Partial<AuthState>) => void,
  saved: StoredSession
): Promise<void> {
  const isOnline = await checkConnectivity(3000).catch(() => false);
  if (!isOnline) {
    set({ status: 'offline', isOffline: true });
    return;
  }
  const remote = await AuthService.restoreFromRemote(saved).catch((e: unknown) => {
    console.warn('[AuthStore] Background session refresh failed, staying signed in:', e);
    return null;
  });
  // Another account signed in meanwhile on this phone: leave it alone.
  if (useAuthStore.getState().user?.id !== saved.user?.id) return;
  if (remote && remote.user.id === saved.user?.id) {
    set({
      status: 'authenticated',
      user: remote.user,
      profile: remote.profile,
      userRole: roleOf(remote),
      isOffline: false,
      lastSyncAt: remote.savedAt,
    });
  } else {
    set({ status: 'authenticated', isOffline: false });
  }
}

export const useAuthStore = create<AuthState>((set, get) => ({
  status: 'unauthenticated',
  user: null,
  profile: null,
  userRole: null,
  isOffline: false,
  lastSyncAt: null,
  onboardingCompleted: false,
  rememberMe: true,
  error: null,

  initialize: async () => {
    // Signed out just before the phone stopped: the protection cases must still go.
    finishFieldErasure();
    try {
      set({ error: null });
      // 1. A session saved on this phone opens the app at once, whatever its age and with or
      //    without network: an expired token is renewed later, it never signs the user out.
      const [onboardingDone, saved] = await Promise.all([
        getOnboardingStatus().catch(() => false),
        getStoredSession().catch(() => null),
      ]);
      if (saved?.user) {
        set({
          status: 'authenticated',
          user: saved.user,
          profile: saved.profile,
          userRole: roleOf(saved),
          isOffline: false,
          lastSyncAt: saved.savedAt || new Date().toISOString(),
          onboardingCompleted: onboardingDone,
        });
        void refreshRemoteInBackground(set, saved);
        return;
      }

      // 2. Nothing saved here (« Rester connecté » unticked, first start): the server may still
      //    know the session.
      const restore = (async () => {
        const isOnline = await checkConnectivity(2500).catch(() => false);
        if (isSupabaseConfigured() && isOnline) {
          try {
            const remote = await AuthService.restoreFromRemote(null);
            if (remote) {
              set({
                status: 'authenticated',
                user: remote.user,
                profile: remote.profile,
                userRole: roleOf(remote),
                isOffline: false,
                lastSyncAt: remote.savedAt,
                onboardingCompleted: onboardingDone,
              });
              return;
            }
          } catch (e) {
            console.warn('[AuthStore] Remote restore failed:', e);
          }
        }
        set({
          status: isOnline ? 'unauthenticated' : 'offline',
          user: null,
          profile: null,
          userRole: null,
          isOffline: !isOnline,
          onboardingCompleted: onboardingDone,
        });
      })();
      const timeout = new Promise<void>((resolve) => setTimeout(resolve, REMOTE_RESTORE_TIMEOUT_MS));
      await Promise.race([restore, timeout]);
      if (!get().user) set({ onboardingCompleted: onboardingDone });
    } catch (err: unknown) {
      console.error('Error initializing AuthStore:', err);
      set({
        status: 'unauthenticated',
        user: null,
        profile: null,
        userRole: null,
        error:
          err instanceof Error
            ? err.message
            : "Erreur lors de l'initialisation de la session.",
      });
    }
  },

  login: async (credentials: LoginCredentials): Promise<boolean> => {
    try {
      set({ error: null });

      // Re-probe juste avant login (l'état init peut être un faux négatif émulateur).
      const isOnline = await checkConnectivity(4000).catch(() => false);
      set({ isOffline: !isOnline });

      const { user, profile, session } = await AuthService.login(credentials, !isOnline);
      await prepareDeviceForAccount(user.id);
      await claimFieldCases(user.id);

      const userRole = profile.role || (user.role as UserRole) || 'AGENT_TERRAIN';

      set({
        status: 'authenticated',
        user,
        profile,
        userRole,
        isOffline: false,
        rememberMe: credentials.rememberMe ?? true,
        lastSyncAt: session.savedAt,
        error: null,
      });

      return true;
    } catch (err: unknown) {
      console.error('Login error in AuthStore:', err);
      set({
        error:
          err instanceof Error ? err.message : 'Identifiants ou mot de passe incorrects.',
      });
      return false;
    }
  },

  logout: async () => {
    // First, and without network: the cases of the person leave the phone with them.
    await eraseFieldCases();
    try {
      await AuthService.logout();
    } catch (e) {
      console.warn('Logout error:', e);
    } finally {
      set({
        status: 'unauthenticated',
        user: null,
        profile: null,
        userRole: null,
        isOffline: false,
        error: null,
      });
    }
  },

  restoreSession: async (): Promise<boolean> => {
    try {
      const saved = await getStoredSession();
      if (saved?.user) {
        // Same rule as at start-up: a session saved on this phone stays open, expired token or not.
        set({
          status: get().isOffline ? 'offline' : 'authenticated',
          user: saved.user,
          profile: saved.profile,
          userRole: roleOf(saved),
          lastSyncAt: saved.savedAt,
        });
        void refreshRemoteInBackground(set, saved);
        return true;
      }
      if (isSupabaseConfigured()) {
        const remote = await AuthService.restoreFromRemote(null);
        if (remote) {
          set({
            status: 'authenticated',
            user: remote.user,
            profile: remote.profile,
            userRole: roleOf(remote),
            lastSyncAt: remote.savedAt,
            isOffline: false,
          });
          return true;
        }
      }
      return false;
    } catch {
      return false;
    }
  },

  setOnboardingCompleted: async (completed: boolean) => {
    await setOnboardingStatus(completed);
    set({ onboardingCompleted: completed });
  },

  clearError: () => set({ error: null }),

  refreshConnectivity: async (): Promise<boolean> => {
    const isOnline = await checkConnectivity(2000).catch(() => false);
    set({ isOffline: !isOnline });
    return isOnline;
  },
}));
