import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

/**
 * The tablet shell's navigation mode, app-wide and remembered on the device
 * (never per screen):
 *   compact   iPad: floating top tab bar. Android: collapsed 96dp rail.
 *   expanded  iPad: glass sidebar.        Android: 256dp rail with labels.
 * iPad starts compact (Books style), Android starts compact (Play Books style).
 */
export type TabletNavMode = 'compact' | 'expanded';

export const TABLET_NAV_KEY = 'tablet-nav/v1';

interface TabletNavState {
  mode: TabletNavMode;
  hydrated: boolean;
  hydrate: () => Promise<void>;
  setMode: (m: TabletNavMode) => void;
  toggle: () => void;
}

function persist(mode: TabletNavMode): void {
  AsyncStorage.setItem(TABLET_NAV_KEY, mode).catch(() => {
    /* best effort */
  });
}

export const useTabletNav = create<TabletNavState>((set, get) => ({
  mode: 'compact',
  hydrated: false,
  hydrate: async () => {
    if (get().hydrated) return;
    try {
      const raw = await AsyncStorage.getItem(TABLET_NAV_KEY);
      set({ mode: raw === 'expanded' ? 'expanded' : 'compact', hydrated: true });
    } catch {
      set({ hydrated: true });
    }
  },
  setMode: (mode) => {
    set({ mode });
    persist(mode);
  },
  toggle: () => get().setMode(get().mode === 'compact' ? 'expanded' : 'compact'),
}));
