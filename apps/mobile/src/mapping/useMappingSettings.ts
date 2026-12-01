import { useEffect } from 'react';
import { create } from 'zustand';
import { getMappingSettings } from '../data/repositories/mappingSettingsRepository';
import { DEFAULT_COOPERATIVE_ID } from '../data/syncConstants';
import { useAuthStore } from '../stores/useAuthStore';
import { DEFAULT_MAPPING_SETTINGS, type MappingSettings } from './mappingSettings';

type State = {
  settings: MappingSettings;
  loadedFor: string | null;
  load: (cooperativeId: string, force?: boolean) => Promise<MappingSettings>;
};

/** Mapping settings of the cooperative, read once from the local copy (pulled from the server). */
export const useMappingSettingsStore = create<State>((set, get) => ({
  settings: DEFAULT_MAPPING_SETTINGS,
  loadedFor: null,
  load: async (cooperativeId, force = false) => {
    if (!force && get().loadedFor === cooperativeId) return get().settings;
    const settings = await getMappingSettings(cooperativeId).catch(() => DEFAULT_MAPPING_SETTINGS);
    set({ settings, loadedFor: cooperativeId });
    return settings;
  },
}));

export function useCooperativeId(): string {
  const profile = useAuthStore((s) => s.profile);
  return profile?.cooperativeId ?? DEFAULT_COOPERATIVE_ID;
}

export function useMappingSettings(): MappingSettings {
  const cooperativeId = useCooperativeId();
  const settings = useMappingSettingsStore((s) => s.settings);
  const load = useMappingSettingsStore((s) => s.load);
  useEffect(() => {
    void load(cooperativeId);
  }, [cooperativeId, load]);
  return settings;
}
