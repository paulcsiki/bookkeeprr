// Discover's filter per content type: the provider (source filter) and, for
// Suwayomi, the source (null = all preferred sources). Persisted on the device
// like web's Discover filter, so a reopened app shows the same shelves.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import type { ContentType } from '@/api/schemas';

export const DISCOVER_FILTER_KEY = 'discover/filter/v1';

type Saved = {
  providers: Partial<Record<ContentType, string>>;
  suwayomiSources: Partial<Record<'manga' | 'comic', string | null>>;
};

interface DiscoverFilterState extends Saved {
  hydrated: boolean;
  hydrate: () => Promise<void>;
  setProvider: (type: ContentType, provider: string) => void;
  setSuwayomiSource: (type: 'manga' | 'comic', sourceId: string | null) => void;
  reset: () => void;
}

const EMPTY: Saved = { providers: {}, suwayomiSources: {} };

function persist(s: Saved): void {
  AsyncStorage.setItem(
    DISCOVER_FILTER_KEY,
    JSON.stringify({ providers: s.providers, suwayomiSources: s.suwayomiSources }),
  ).catch(() => {
    /* best effort */
  });
}

/** Keeps only string values (null allowed for sources) from a stored blob. */
function clean(raw: unknown): Saved {
  if (!raw || typeof raw !== 'object') return EMPTY;
  const r = raw as { providers?: unknown; suwayomiSources?: unknown };
  const providers: Saved['providers'] = {};
  if (r.providers && typeof r.providers === 'object') {
    for (const [k, v] of Object.entries(r.providers)) {
      if (typeof v === 'string') providers[k as ContentType] = v;
    }
  }
  const suwayomiSources: Saved['suwayomiSources'] = {};
  if (r.suwayomiSources && typeof r.suwayomiSources === 'object') {
    for (const [k, v] of Object.entries(r.suwayomiSources)) {
      if ((k === 'manga' || k === 'comic') && (typeof v === 'string' || v === null)) {
        suwayomiSources[k] = v;
      }
    }
  }
  return { providers, suwayomiSources };
}

export const useDiscoverFilter = create<DiscoverFilterState>((set, get) => ({
  ...EMPTY,
  hydrated: false,
  hydrate: async () => {
    if (get().hydrated) return;
    try {
      const raw = await AsyncStorage.getItem(DISCOVER_FILTER_KEY);
      const saved = clean(raw ? JSON.parse(raw) : null);
      // A choice made before the read finished wins over the stored one.
      set((s) => ({
        providers: { ...saved.providers, ...s.providers },
        suwayomiSources: { ...saved.suwayomiSources, ...s.suwayomiSources },
        hydrated: true,
      }));
    } catch {
      set({ hydrated: true });
    }
  },
  setProvider: (type, provider) => {
    set((s) => ({ providers: { ...s.providers, [type]: provider } }));
    persist(get());
  },
  setSuwayomiSource: (type, sourceId) => {
    set((s) => ({ suwayomiSources: { ...s.suwayomiSources, [type]: sourceId } }));
    persist(get());
  },
  reset: () => set({ ...EMPTY, hydrated: false }),
}));

/** The saved Suwayomi source for a type (null: all preferred sources). */
export function useSuwayomiSource(type: ContentType | 'all'): string | null {
  return useDiscoverFilter((s) =>
    type === 'manga' || type === 'comic' ? (s.suwayomiSources[type] ?? null) : null,
  );
}
