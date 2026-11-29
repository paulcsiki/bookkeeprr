import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type MutableRefObject,
  type RefObject,
} from 'react';
import type { FlashListRef } from '@shopify/flash-list';
import { itemKey } from './libraryModel';
import { rowIndexOf, type VirtualRow } from './virtualRows';

/** Wait for the re-chunked rows to lay out before scrolling to the kept series. */
export const KEEP_SCROLL_DELAY_MS = 50;
/** Viewability reports during a re-chunk describe the old positions: ignore them this long. */
export const KEEP_MUTE_MS = 400;

type Viewable = { index: number | null; item?: unknown };

/** The key of the first series of a virtualized row (the series that stays at the top). */
export function firstKeyOfRow(row: VirtualRow): string | null {
  const it = row.kind === 'grid' ? row.items[0] : row.item;
  return it ? itemKey(it) : null;
}

/**
 * Keeps the first visible series at the top when the rows are re-chunked by a
 * turn (another column count) or a grid/list switch, which would otherwise leave
 * the same pixel offset on other series.
 *
 * What it remembers is the series' KEY, read from the viewable row, so it never
 * depends on which layout an index belonged to. `layoutKey` changes with the
 * layout (view and column count); `dataKey` changes when the filter, sort,
 * search or group changes the data, which forgets the place (the list starts at
 * the top there). A height-only window change (Android system bars hiding)
 * leaves both alone, so nothing moves. Timers are cleared on unmount and a
 * second turn inside the mute window restarts the wait.
 */
export function useKeepTopItem<R = VirtualRow>({
  listRef,
  layoutKey,
  dataKey,
  rowFirstKey,
  rowIndexOfKey,
  offset,
  topKeyRef,
  ready = true,
  onUnplaceable,
}: {
  listRef: RefObject<FlashListRef<R> | null>;
  layoutKey: string;
  dataKey: string;
  /**
   * The key of the first series a row shows. `null`: a chrome row at the top of
   * the page (facets, groups strip, a state): the user is at the top, so the
   * saved place is cleared. `undefined`: a row that is always on screen (the
   * sticky toolbar) and says nothing about where the user is: skipped.
   */
  rowFirstKey: (row: R) => string | null | undefined;
  /**
   * The list index of the row that shows a series now (current layout); `<= 0`
   * when it is already in the first series row (nothing to scroll to); `null`
   * when the series cannot be placed (deleted, or a tile this body does not
   * show): the saved series is dropped and `onUnplaceable` runs. Read when the
   * scroll happens, so it always sees the latest rows.
   */
  rowIndexOfKey: (key: string) => number | null;
  /** Pixels the target row is left below the list top (pinned bars). */
  offset: number;
  /**
   * Where the saved series lives. Pass a ref that outlives the screen (the
   * Library place) and a fold or unfold, which swaps the phone and tablet
   * bodies, restores the place by series from the new body's first layout.
   */
  topKeyRef?: MutableRefObject<string | null> | undefined;
  /** Rows exist (data loaded): a restore saved at mount waits for this. */
  ready?: boolean | undefined;
  /** A saved series could not be placed: fall back to the scroll fraction. */
  onUnplaceable?: (() => void) | undefined;
}) {
  const ownTopKey = useRef<string | null>(null);
  const topKey = topKeyRef ?? ownTopKey;
  const muted = useRef(false);
  const scrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const muteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ rowFirstKey, rowIndexOfKey, offset, onUnplaceable });
  latest.current = { rowFirstKey, rowIndexOfKey, offset, onUnplaceable };
  const seenLayout = useRef(layoutKey);
  const seenData = useRef(dataKey);

  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: Viewable[] }) => {
      if (muted.current) return;
      // The first row that tells where the user is (the sticky toolbar does not).
      let first: Viewable | null = null;
      let key: string | null = null;
      for (const v of viewableItems) {
        if (v.index === null || (first !== null && v.index >= (first.index ?? 0))) continue;
        const k = v.item === undefined ? null : latest.current.rowFirstKey(v.item as R);
        if (k === undefined) continue;
        first = v;
        key = k;
      }
      // Nothing viewable but chrome (or nothing at all): at the top of the page,
      // so a stale series must not pull the list back down later.
      topKey.current = key;
    },
    // `topKey` is a ref.
    [],
  );

  const scheduleRestore = useCallback(
    (key: string) => {
      muted.current = true;
      if (scrollTimer.current) clearTimeout(scrollTimer.current);
      if (muteTimer.current) clearTimeout(muteTimer.current);
      scrollTimer.current = setTimeout(() => {
        const { rowIndexOfKey: indexOf, offset: o, onUnplaceable: fallback } = latest.current;
        const index = indexOf(key);
        if (index === null) {
          // Gone or not shown here: a stale key must not keep the fraction restore off.
          topKey.current = null;
          fallback?.();
        } else if (index > 0) {
          void listRef.current?.scrollToIndex({ index, animated: false, viewOffset: -o });
        }
      }, KEEP_SCROLL_DELAY_MS);
      muteTimer.current = setTimeout(() => {
        muted.current = false;
      }, KEEP_MUTE_MS);
    },
    [listRef],
  );

  // A new body mounting with a saved place (a fold or unfold): put the series back
  // once there are rows to find it in (the data may still be loading: wait for it,
  // once; a place that never becomes placeable is simply not restored).
  const pendingMount = useRef<string | null>(topKey.current);
  useEffect(() => {
    const key = pendingMount.current;
    if (key === null || !ready) return;
    pendingMount.current = null;
    scheduleRestore(key);
  }, [ready, scheduleRestore]);

  useLayoutEffect(() => {
    if (seenData.current !== dataKey) {
      // New data (filter, sort, search, group): the list starts over at the top.
      seenData.current = dataKey;
      seenLayout.current = layoutKey;
      topKey.current = null;
      // A restore still waiting for rows belongs to the old data: drop it.
      pendingMount.current = null;
      return;
    }
    if (seenLayout.current === layoutKey) return;
    seenLayout.current = layoutKey;
    // A mount restore still waiting for rows will run once, in the latest layout
    // (the index is read when it scrolls): do not also jump now.
    if (pendingMount.current !== null) return;
    const key = topKey.current;
    if (key === null) return;
    scheduleRestore(key);
  }, [layoutKey, dataKey, scheduleRestore]);

  useLayoutEffect(
    () => () => {
      if (scrollTimer.current) clearTimeout(scrollTimer.current);
      if (muteTimer.current) clearTimeout(muteTimer.current);
    },
    [],
  );

  return onViewableItemsChanged;
}

/**
 * The phone Library's wiring of `useKeepTopItem`: rows are `VirtualRow`s of
 * `cols` series (or one per row in the list), indexed from the first series.
 * The first series row means "at the top" (the header is above it), so it is
 * not worth a scroll.
 */
export function phoneRowIndexOfKey(
  keys: readonly string[],
  cols: number,
  grid: boolean,
): (key: string) => number | null {
  return (key) => {
    const idx = keys.indexOf(key);
    if (idx < 0) return null;
    return idx > 0 ? rowIndexOf(idx, cols, grid) : -1;
  };
}

/** The phone's row key reader: the first series row says "at the top" (null). */
export function phoneRowFirstKey(firstSeriesKey: string | undefined) {
  return (row: VirtualRow): string | null => {
    const k = firstKeyOfRow(row);
    return k !== null && k === firstSeriesKey ? null : k;
  };
}
