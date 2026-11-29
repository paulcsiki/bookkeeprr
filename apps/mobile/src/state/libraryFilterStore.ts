import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ContentType } from '@/api/schemas';

// HEALTH (formerly `status`) — server-reported per-series fulfilment state.
export type LibraryHealth = 'all' | 'complete' | 'missing' | 'downloading' | 'error';
// READING — derived from per-series readState plus an "unfinished" rollup
// (anything that is not fully finished, i.e. unread or in progress).
export type LibraryRead = 'all' | 'unfinished' | 'unread' | 'reading' | 'finished';
// MONITORING — whether bookkeeprr is actively watching for releases.
export type LibraryMon = 'all' | 'monitored' | 'unmonitored';
// ARRIVALS - a grabbed release landed this week (server's 7-day window).
export type LibraryFresh = 'all' | 'new';
// Phone grid cover size: 4 / 3 / 2 columns. Persisted per device.
export type LibraryCoverSize = 's' | 'm' | 'l';
export type LibrarySort =
  | 'added_at:desc'
  | 'added_at:asc'
  | 'updated:desc'
  | 'title:asc'
  | 'title:desc'
  | 'type'
  | 'volumes:desc'
  | 'progress:asc';
export type LibraryView = 'grid' | 'list';

interface LibraryFilterState {
  contentTypes: ContentType[];
  read: LibraryRead;
  mon: LibraryMon;
  health: LibraryHealth;
  fresh: LibraryFresh;
  sort: LibrarySort;
  view: LibraryView;
  coverSize: LibraryCoverSize;
  toggleContentType: (t: ContentType) => void;
  setContentTypes: (t: ContentType[]) => void;
  setRead: (r: LibraryRead) => void;
  setMon: (m: LibraryMon) => void;
  setHealth: (h: LibraryHealth) => void;
  setFresh: (f: LibraryFresh) => void;
  setCoverSize: (c: LibraryCoverSize) => void;
  setSort: (s: LibrarySort) => void;
  setView: (v: LibraryView) => void;
  /** Clears the content type and the facets; keeps sort and view. */
  clearFilters: () => void;
  reset: () => void;
  isFiltered: () => boolean;
  /** Number of active facets (reading, monitoring, arrivals, on disk). */
  facetCount: () => number;
  /** True when a type chip or a facet narrows the library (flat mode). Sort does not. */
  isNarrowed: () => boolean;
}

const DEFAULTS = {
  contentTypes: [] as ContentType[],
  read: 'all' as LibraryRead,
  mon: 'all' as LibraryMon,
  health: 'all' as LibraryHealth,
  fresh: 'all' as LibraryFresh,
  sort: 'added_at:desc' as LibrarySort,
  view: 'grid' as LibraryView,
};

export const COVER_SIZE_KEY = 'bookkeeprr-library-cover-size';
const COVER_SIZES: readonly string[] = ['s', 'm', 'l'];

export const useLibraryFilter = create<LibraryFilterState>((set, get) => ({
  ...DEFAULTS,
  coverSize: 'm',
  toggleContentType: (t) =>
    set((s) => ({
      contentTypes: s.contentTypes.includes(t)
        ? s.contentTypes.filter((x) => x !== t)
        : [...s.contentTypes, t],
    })),
  setContentTypes: (contentTypes) => set({ contentTypes }),
  setRead: (read) => set({ read }),
  setMon: (mon) => set({ mon }),
  setHealth: (health) => set({ health }),
  setFresh: (fresh) => set({ fresh }),
  setCoverSize: (coverSize) => {
    set({ coverSize });
    AsyncStorage.setItem(COVER_SIZE_KEY, coverSize).catch(() => undefined);
  },
  setSort: (sort) => set({ sort }),
  setView: (view) => set({ view }),
  clearFilters: () =>
    set({
      contentTypes: DEFAULTS.contentTypes,
      read: DEFAULTS.read,
      mon: DEFAULTS.mon,
      health: DEFAULTS.health,
      fresh: DEFAULTS.fresh,
    }),
  // Reset returns facets, sort and view to their defaults; the cover size is
  // a device preference and stays.
  reset: () => set(DEFAULTS),
  isFiltered: () => {
    const s = get();
    return (
      s.contentTypes.length > 0 ||
      s.read !== DEFAULTS.read ||
      s.mon !== DEFAULTS.mon ||
      s.health !== DEFAULTS.health ||
      s.fresh !== DEFAULTS.fresh ||
      s.sort !== DEFAULTS.sort
    );
  },
  facetCount: () => {
    const s = get();
    return (
      (s.read !== DEFAULTS.read ? 1 : 0) +
      (s.mon !== DEFAULTS.mon ? 1 : 0) +
      (s.health !== DEFAULTS.health ? 1 : 0) +
      (s.fresh !== DEFAULTS.fresh ? 1 : 0)
    );
  },
  isNarrowed: () => get().contentTypes.length > 0 || get().facetCount() > 0,
}));

/** Load the persisted cover size once at startup (bad or missing values keep M). */
export async function loadLibraryCoverSize(): Promise<void> {
  try {
    const v = await AsyncStorage.getItem(COVER_SIZE_KEY);
    if (v && COVER_SIZES.includes(v)) {
      useLibraryFilter.setState({ coverSize: v as LibraryCoverSize });
    }
  } catch {
    // keep the default
  }
}
void loadLibraryCoverSize();

/** Phone grid columns per cover size. */
export const COVER_SIZE_COLUMNS: Record<LibraryCoverSize, number> = { s: 4, m: 3, l: 2 };
