import { create } from 'zustand';
import * as SecureStore from 'expo-secure-store';

const SITE_KEY = 'scpb_current_site_id';
const COOP_KEY = 'scpb_current_site_cooperative_id';

interface SiteContextState {
  currentSiteId: string | null;
  /**
   * Cooperative opened inside the current site: a site_cooperatives id, NO_COOPERATIVE for the
   * planters without one, or null when none is chosen (the whole site).
   */
  currentCooperativeId: string | null;
  hydrated: boolean;
  hydrate: () => Promise<void>;
  setCurrentSiteId: (siteId: string | null) => Promise<void>;
  setCurrentCooperativeId: (cooperativeId: string | null) => Promise<void>;
}

async function persist(key: string, value: string | null) {
  try {
    if (value) await SecureStore.setItemAsync(key, value);
    else await SecureStore.deleteItemAsync(key);
  } catch {
    /* ignore persist errors */
  }
}

export const useSiteContext = create<SiteContextState>((set, get) => ({
  currentSiteId: null,
  currentCooperativeId: null,
  hydrated: false,

  hydrate: async () => {
    try {
      const [id, coop] = await Promise.all([
        SecureStore.getItemAsync(SITE_KEY),
        SecureStore.getItemAsync(COOP_KEY),
      ]);
      set({ currentSiteId: id, currentCooperativeId: id ? coop : null, hydrated: true });
    } catch {
      set({ currentSiteId: null, currentCooperativeId: null, hydrated: true });
    }
  },

  setCurrentSiteId: async (siteId) => {
    // A cooperative belongs to one site: changing site forgets it.
    const siteChanged = get().currentSiteId !== siteId;
    set(siteChanged ? { currentSiteId: siteId, currentCooperativeId: null } : { currentSiteId: siteId });
    await persist(SITE_KEY, siteId);
    if (siteChanged) await persist(COOP_KEY, null);
  },

  setCurrentCooperativeId: async (cooperativeId) => {
    set({ currentCooperativeId: cooperativeId });
    await persist(COOP_KEY, cooperativeId);
  },
}));
