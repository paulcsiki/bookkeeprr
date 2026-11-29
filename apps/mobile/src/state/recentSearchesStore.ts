// Recent search terms for the global Search screen (library scope), newest
// first, at most four, persisted on the device. Pure reducers + a thin zustand
// store, like the other stores here.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

export const RECENT_SEARCHES_KEY = 'search/recent/v1';
export const RECENT_SEARCHES_MAX = 4;

/** Adds `term` to the front (case-insensitive dedupe), capped at four. */
export function pushRecent(list: readonly string[], term: string): string[] {
  const clean = term.trim().toLowerCase();
  if (!clean) return [...list];
  return [clean, ...list.filter((t) => t !== clean)].slice(0, RECENT_SEARCHES_MAX);
}

interface RecentSearchesState {
  terms: string[];
  hydrated: boolean;
  hydrate: () => Promise<void>;
  add: (term: string) => void;
  clear: () => void;
}

function persist(terms: string[]): void {
  AsyncStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(terms)).catch(() => {
    /* best effort */
  });
}

export const useRecentSearches = create<RecentSearchesState>((set, get) => ({
  terms: [],
  hydrated: false,
  hydrate: async () => {
    if (get().hydrated) return;
    try {
      const raw = await AsyncStorage.getItem(RECENT_SEARCHES_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      const terms = Array.isArray(parsed)
        ? parsed.filter((x): x is string => typeof x === 'string').slice(0, RECENT_SEARCHES_MAX)
        : [];
      set({ terms, hydrated: true });
    } catch {
      set({ hydrated: true });
    }
  },
  add: (term) => {
    const terms = pushRecent(get().terms, term);
    set({ terms });
    persist(terms);
  },
  clear: () => {
    set({ terms: [] });
    persist([]);
  },
}));
