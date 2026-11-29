import { act, renderHook } from '@testing-library/react-native';
import { itemKey, type LibraryItem } from '@/features/library/libraryModel';
import { rowsOf } from '@/features/library/virtualRows';
import {
  KEEP_MUTE_MS,
  KEEP_SCROLL_DELAY_MS,
  firstKeyOfRow,
  phoneRowFirstKey,
  phoneRowIndexOfKey,
  useKeepTopItem,
} from '@/features/library/useKeepTopItem';

const item = (id: number) => ({ kind: 'series', series: { id } }) as unknown as LibraryItem;
const items = Array.from({ length: 40 }, (_, i) => item(i));
const keyList = items.map(itemKey);

type Props = {
  layoutKey: string;
  dataKey: string;
  grid: boolean;
  cols: number;
  offset: number;
};
const base: Props = { layoutKey: 'grid:3', dataKey: 'a', grid: true, cols: 3, offset: 100 };

async function setup() {
  const scrollToIndex = jest.fn().mockResolvedValue(undefined);
  const listRef = { current: { scrollToIndex } } as never;
  const hook = await renderHook(
    ({ grid, cols, ...p }: Props) =>
      useKeepTopItem({
        listRef,
        rowFirstKey: firstKeyOfRow,
        rowIndexOfKey: phoneRowIndexOfKey(keyList, cols, grid),
        ...p,
      }),
    {
      initialProps: base,
    },
  );
  // The viewable callback with the row that is first on screen.
  const see = (rowIndex: number, cols: number, grid: boolean) => {
    const row = rowsOf(items, cols, grid)[rowIndex]!;
    hook.result.current({ viewableItems: [{ index: rowIndex, item: row }] });
  };
  return { hook, see, scrollToIndex };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('useKeepTopItem', () => {
  it('a turn restores the first visible series in the new column count', async () => {
    const { hook, see, scrollToIndex } = await setup();
    await act(async () => see(4, 3, true)); // first series of row 4 at 3 cols = item 12
    await hook.rerender({ ...base, layoutKey: 'grid:4', cols: 4 });
    await act(async () => {
      jest.advanceTimersByTime(KEEP_SCROLL_DELAY_MS);
    });
    // item 12 at 4 columns is row 3, left below the pinned bars.
    expect(scrollToIndex).toHaveBeenCalledWith({ index: 3, animated: false, viewOffset: -100 });
  });

  it('a grid to list switch at the same column count keeps the place', async () => {
    const { hook, see, scrollToIndex } = await setup();
    await act(async () => see(2, 3, true)); // item 6
    await hook.rerender({ ...base, layoutKey: 'list:3', grid: false });
    await act(async () => {
      jest.advanceTimersByTime(KEEP_SCROLL_DELAY_MS);
    });
    expect(scrollToIndex).toHaveBeenCalledWith({ index: 6, animated: false, viewOffset: -100 });
  });

  it('a list to grid switch maps back to the row', async () => {
    const { hook, see, scrollToIndex } = await setup();
    await hook.rerender({ ...base, layoutKey: 'list:3', grid: false });
    await act(async () => see(7, 3, false)); // item 7
    await hook.rerender({ ...base, layoutKey: 'grid:3' });
    await act(async () => {
      jest.advanceTimersByTime(KEEP_SCROLL_DELAY_MS);
    });
    expect(scrollToIndex).toHaveBeenCalledWith({ index: 2, animated: false, viewOffset: -100 });
  });

  it('a second turn inside the mute window restores the original series, once', async () => {
    const { hook, see, scrollToIndex } = await setup();
    await act(async () => see(4, 3, true)); // item 12
    await hook.rerender({ ...base, layoutKey: 'grid:4', cols: 4 });
    // A viewable report while the rows settle describes old positions: ignored.
    await act(async () => {
      jest.advanceTimersByTime(10);
      see(0, 4, true);
    });
    await hook.rerender({ ...base, layoutKey: 'grid:3' });
    await act(async () => {
      jest.advanceTimersByTime(KEEP_MUTE_MS + 10);
    });
    expect(scrollToIndex).toHaveBeenCalledTimes(1);
    expect(scrollToIndex).toHaveBeenCalledWith({ index: 4, animated: false, viewOffset: -100 });
  });

  it('forgets the place when the data changes (sort, filter, search, group)', async () => {
    const { hook, see, scrollToIndex } = await setup();
    await act(async () => see(4, 3, true));
    await hook.rerender({ ...base, dataKey: 'b' });
    await hook.rerender({ ...base, dataKey: 'b', layoutKey: 'grid:4', cols: 4 });
    await act(async () => {
      jest.advanceTimersByTime(KEEP_MUTE_MS + 10);
    });
    expect(scrollToIndex).not.toHaveBeenCalled();
  });

  it('a height-only window change (Android system bars) moves nothing', async () => {
    const { hook, see, scrollToIndex } = await setup();
    await act(async () => see(4, 3, true));
    // The window got taller or shorter: same layout, different pinned offset.
    await hook.rerender({ ...base, offset: 64 });
    await hook.rerender({ ...base, offset: 100 });
    await act(async () => {
      jest.advanceTimersByTime(KEEP_MUTE_MS + 10);
    });
    expect(scrollToIndex).not.toHaveBeenCalled();
  });

  it('does nothing when the list was at the top', async () => {
    const { hook, see, scrollToIndex } = await setup();
    await act(async () => see(0, 3, true));
    await hook.rerender({ ...base, layoutKey: 'grid:4', cols: 4 });
    await act(async () => {
      jest.advanceTimersByTime(KEEP_MUTE_MS + 10);
    });
    expect(scrollToIndex).not.toHaveBeenCalled();
  });

  it('clears its timers on unmount', async () => {
    const { hook, see, scrollToIndex } = await setup();
    await act(async () => see(4, 3, true));
    await hook.rerender({ ...base, layoutKey: 'grid:4', cols: 4 });
    await hook.unmount();
    await act(async () => {
      jest.advanceTimersByTime(KEEP_MUTE_MS + 10);
    });
    expect(scrollToIndex).not.toHaveBeenCalled();
  });

  it('scroll down, back to the top, then rotate: stays at the top', async () => {
    const { hook, see, scrollToIndex } = await setup();
    await act(async () => see(4, 3, true)); // scrolled down
    await act(async () => see(0, 3, true)); // back at the first row
    await hook.rerender({ ...base, layoutKey: 'grid:4', cols: 4 });
    await act(async () => {
      jest.advanceTimersByTime(KEEP_MUTE_MS + 10);
    });
    expect(scrollToIndex).not.toHaveBeenCalled();
  });

  it('nothing viewable but the header (a long header at the top) clears the place', async () => {
    const { hook, see, scrollToIndex } = await setup();
    await act(async () => see(4, 3, true));
    await act(async () => hook.result.current({ viewableItems: [] }));
    await hook.rerender({ ...base, layoutKey: 'grid:4', cols: 4 });
    await act(async () => {
      jest.advanceTimersByTime(KEEP_MUTE_MS + 10);
    });
    expect(scrollToIndex).not.toHaveBeenCalled();
  });
});

describe('useKeepTopItem with chrome rows (tablet)', () => {
  type TRow = { kind: 'toolbar' | 'strip' | 'grid'; key: string };
  const rows: TRow[] = [
    { kind: 'toolbar', key: 't' },
    { kind: 'strip', key: 's' },
    { kind: 'grid', key: 'g1' },
    { kind: 'grid', key: 'g2' },
  ];
  const firstKey = (r: TRow) =>
    r.kind === 'toolbar' ? undefined : r.kind === 'strip' ? null : r.key;

  async function setupT(topKeyRef?: { current: string | null }) {
    const scrollToIndex = jest.fn().mockResolvedValue(undefined);
    const listRef = { current: { scrollToIndex } } as never;
    const hook = await renderHook(
      ({ layoutKey }: { layoutKey: string }) =>
        useKeepTopItem<TRow>({
          listRef,
          layoutKey,
          dataKey: 'a',
          rowFirstKey: firstKey,
          rowIndexOfKey: (k) => rows.findIndex((r) => r.key === k),
          offset: 64,
          topKeyRef,
        }),
      { initialProps: { layoutKey: 'grid:4' } },
    );
    const see = (...idx: number[]) =>
      hook.result.current({ viewableItems: idx.map((i) => ({ index: i, item: rows[i] })) });
    return { hook, see, scrollToIndex };
  }

  it('the always-visible sticky toolbar is skipped, not mistaken for the top', async () => {
    const { hook, see, scrollToIndex } = await setupT();
    await act(async () => see(0, 3)); // toolbar and the second grid row
    await hook.rerender({ layoutKey: 'grid:3' });
    await act(async () => {
      jest.advanceTimersByTime(KEEP_SCROLL_DELAY_MS);
    });
    expect(scrollToIndex).toHaveBeenCalledWith({ index: 3, animated: false, viewOffset: -64 });
  });

  it('back at the groups strip (a chrome row) clears the place', async () => {
    const { hook, see, scrollToIndex } = await setupT();
    await act(async () => see(0, 3));
    await act(async () => see(0, 1, 2)); // scrolled back: toolbar, strip, first grid row
    await hook.rerender({ layoutKey: 'grid:3' });
    await act(async () => {
      jest.advanceTimersByTime(KEEP_MUTE_MS + 10);
    });
    expect(scrollToIndex).not.toHaveBeenCalled();
  });

  it('a body that mounts with a saved place (a fold or unfold) restores that series', async () => {
    const place = { current: 'g2' as string | null };
    const { scrollToIndex } = await setupT(place);
    await act(async () => {
      jest.advanceTimersByTime(KEEP_SCROLL_DELAY_MS);
    });
    expect(scrollToIndex).toHaveBeenCalledWith({ index: 3, animated: false, viewOffset: -64 });
  });

  it('writes the place so the next body can use it', async () => {
    const place = { current: null as string | null };
    const { see } = await setupT(place);
    await act(async () => see(0, 3));
    expect(place.current).toBe('g2');
    await act(async () => see(0, 1));
    expect(place.current).toBeNull();
  });
});

describe('useKeepTopItem: unplaceable series, first row, late data', () => {
  type R = { kind: 'chrome' | 'row'; key: string };
  const rows: R[] = [
    { kind: 'chrome', key: 'strip' },
    { kind: 'row', key: 'a' },
    { kind: 'row', key: 'b' },
    { kind: 'row', key: 'c' },
  ];
  const firstKey = (r: R) => (r.kind === 'chrome' ? null : r.key === 'a' ? null : r.key);
  async function setupU(opts: {
    place?: { current: string | null };
    ready?: boolean;
    onUnplaceable?: () => void;
    present?: string[];
  }) {
    const scrollToIndex = jest.fn().mockResolvedValue(undefined);
    const listRef = { current: { scrollToIndex } } as never;
    const present = opts.present ?? ['a', 'b', 'c'];
    const hook = await renderHook(
      ({
        layoutKey,
        ready,
        dataKey = 'd',
      }: {
        layoutKey: string;
        ready: boolean;
        dataKey?: string;
      }) =>
        useKeepTopItem<R>({
          listRef,
          layoutKey,
          dataKey,
          rowFirstKey: firstKey,
          rowIndexOfKey: (k) => {
            const i = rows.findIndex((r) => r.key === k);
            if (i < 0 || !present.includes(k)) return null;
            return i > 1 ? i : -1;
          },
          offset: 10,
          topKeyRef: opts.place,
          ready,
          onUnplaceable: opts.onUnplaceable,
        }),
      { initialProps: { layoutKey: 'x', ready: opts.ready ?? true } },
    );
    return { hook, scrollToIndex };
  }

  it('the first series row counts as the top: nothing is saved, nothing scrolls on a turn', async () => {
    const place = { current: null as string | null };
    const { hook, scrollToIndex } = await setupU({ place });
    await act(async () => hook.result.current({ viewableItems: [{ index: 1, item: rows[1] }] }));
    expect(place.current).toBeNull();
    await hook.rerender({ layoutKey: 'y', ready: true });
    await act(async () => {
      jest.advanceTimersByTime(KEEP_MUTE_MS + 10);
    });
    expect(scrollToIndex).not.toHaveBeenCalled();
  });

  it('phoneRowFirstKey maps the first series row to null (at the top)', () => {
    const first = phoneRowFirstKey('s1');
    const row = (id: string) =>
      ({
        kind: 'list',
        key: id,
        first: false,
        item: { kind: 'series', series: { id: Number(id.slice(1)) } },
      }) as never;
    expect(first(row('s1'))).toBeNull();
    expect(first(row('s2'))).toBe('s2');
  });

  it('a saved series that cannot be placed is dropped and the fraction fallback runs', async () => {
    const place = { current: 'gone' as string | null };
    const fallback = jest.fn();
    const { scrollToIndex } = await setupU({ place, onUnplaceable: fallback, present: ['a'] });
    await act(async () => {
      jest.advanceTimersByTime(KEEP_SCROLL_DELAY_MS);
    });
    expect(scrollToIndex).not.toHaveBeenCalled();
    expect(fallback).toHaveBeenCalledTimes(1);
    expect(place.current).toBeNull();
  });

  it('a mount restore waits for the data, then runs once', async () => {
    const place = { current: 'c' as string | null };
    const { hook, scrollToIndex } = await setupU({ place, ready: false });
    await act(async () => {
      jest.advanceTimersByTime(KEEP_MUTE_MS + 10);
    });
    expect(scrollToIndex).not.toHaveBeenCalled();
    await hook.rerender({ layoutKey: 'x', ready: true });
    await act(async () => {
      jest.advanceTimersByTime(KEEP_SCROLL_DELAY_MS);
    });
    expect(scrollToIndex).toHaveBeenCalledTimes(1);
    expect(scrollToIndex).toHaveBeenCalledWith({ index: 3, animated: false, viewOffset: -10 });
    // Ready flipping again does not restore again.
    await hook.rerender({ layoutKey: 'x', ready: false });
    await hook.rerender({ layoutKey: 'x', ready: true });
    await act(async () => {
      jest.advanceTimersByTime(KEEP_MUTE_MS + 10);
    });
    expect(scrollToIndex).toHaveBeenCalledTimes(1);
  });

  it('a filter, sort, search or group change while waiting for rows drops the old restore', async () => {
    const place = { current: 'c' as string | null };
    const { hook, scrollToIndex } = await setupU({ place, ready: false });
    await hook.rerender({ layoutKey: 'x', ready: false, dataKey: 'other' });
    await hook.rerender({ layoutKey: 'x', ready: true, dataKey: 'other' });
    await act(async () => {
      jest.advanceTimersByTime(KEEP_MUTE_MS + 10);
    });
    expect(scrollToIndex).not.toHaveBeenCalled();
    expect(place.current).toBeNull();
  });

  it('a layout change while waiting for rows scrolls once, in the latest layout', async () => {
    const place = { current: 'c' as string | null };
    const { hook, scrollToIndex } = await setupU({ place, ready: false });
    await hook.rerender({ layoutKey: 'y', ready: false });
    await act(async () => {
      jest.advanceTimersByTime(KEEP_MUTE_MS + 10);
    });
    expect(scrollToIndex).not.toHaveBeenCalled();
    await hook.rerender({ layoutKey: 'y', ready: true });
    await act(async () => {
      jest.advanceTimersByTime(KEEP_MUTE_MS + 10);
    });
    expect(scrollToIndex).toHaveBeenCalledTimes(1);
  });
});
