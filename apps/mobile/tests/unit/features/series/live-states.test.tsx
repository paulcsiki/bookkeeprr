import { act, render, screen } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { VolumesTab } from '@/features/series/VolumesTab';
import { ChaptersTab } from '@/features/series/ChaptersTab';
import { useRefreshWhenNewlyOwned } from '@/api/hooks/useSeriesAcquisition';
import {
  SeriesAcquisition,
  type SeriesChapter,
  type SeriesDetail,
  type Volume,
} from '@/api/schemas';
import type { AcquiredUnit } from '@/features/series/model';
import type { UnitState } from '@/api/schemas';

jest.mock('@/components/Cover', () => ({
  Cover: () => null,
}));
jest.mock('@/api/hooks/useSeriesDetail', () => ({
  useSetChapterRead: () => ({ mutate: jest.fn() }),
}));

const s = {
  id: 1,
  title: 'Vinland Saga',
  contentType: 'manga',
  coverUrl: null,
  volumesList: [],
  totalChapters: 10,
} as unknown as SeriesDetail;

type LiveVol = AcquiredUnit<Volume>;
const vol = (id: number, extra: Partial<LiveVol> = {}): LiveVol => ({
  id,
  number: id,
  title: null,
  status: 'wanted',
  publishedAt: null,
  read: 'unread',
  ...extra,
});

const chap = (id: number, extra: Partial<AcquiredUnit<SeriesChapter>> = {}) =>
  ({
    id,
    number: String(id),
    numberSort: id,
    title: `Chapter ${id}`,
    released: null,
    volumeNumber: null,
    present: false,
    downloading: false,
    loose: false,
    read: false,
    fileId: null,
    ...extra,
  }) as AcquiredUnit<SeriesChapter>;

const noop = () => undefined;
function volumesTab(volumes: LiveVol[]) {
  return (
    <ThemeProvider>
      <VolumesTab
        s={s}
        volumes={volumes}
        admin={false}
        serverUrl="http://x"
        loose={[]}
        onVolume={noop}
        onFind={noop}
        onFindAll={noop}
        onReadChapter={noop}
      />
    </ThemeProvider>
  );
}
function chaptersTab(chapters: AcquiredUnit<SeriesChapter>[]) {
  return (
    <ThemeProvider>
      <ChaptersTab
        s={s}
        admin={false}
        chapters={chapters}
        loading={false}
        error={false}
        onRetry={noop}
        onRead={noop}
        onFind={noop}
      />
    </ThemeProvider>
  );
}

const label = (id: string) => screen.getByTestId(id).props.accessibilityLabel as string;

describe('volume tiles', () => {
  const cases: [UnitState, Partial<LiveVol>, string][] = [
    ['missing', {}, 'Not on disk'],
    ['searching', {}, 'Searching'],
    ['queued', { client: 'qbittorrent' }, 'Queued · qBittorrent'],
    ['downloading', { progress: 0.42 }, '42%'],
    ['importing', {}, 'Importing'],
    ['upcoming', {}, 'Not out yet'],
    ['unmonitored', {}, 'Not monitored'],
  ];
  it.each(cases)('%s tile carries its state in the label', async (state, extra, text) => {
    await render(volumesTab([vol(7, { state, ...extra })]));
    expect(label('unit-tile-7')).toContain(text);
    expect(screen.getAllByText(new RegExp(text)).length).toBeGreaterThan(0);
  });

  it('shows a progress bar when downloading, an indeterminate bar when importing', async () => {
    await render(volumesTab([vol(1, { state: 'downloading', progress: 0.5 })]));
    expect(screen.getByTestId('unit-bar-1')).toBeTruthy();
    expect(screen.getByTestId('unit-bar-1-fill').props.style.width).toBe('50%');
    await render(volumesTab([vol(2, { state: 'importing' })]));
    expect(screen.getByTestId('unit-indeterminate-2')).toBeTruthy();
  });

  it('shows BellOff for unmonitored and a warn dot for searching', async () => {
    await render(volumesTab([vol(1, { state: 'unmonitored' }), vol(2, { state: 'searching' })]));
    expect(screen.getByTestId('unit-bell-off-1')).toBeTruthy();
    expect(screen.getByTestId('unit-dot-2')).toBeTruthy();
  });

  it('keeps one tile size in every state', async () => {
    const states: UnitState[] = [
      'missing',
      'searching',
      'queued',
      'downloading',
      'importing',
      'upcoming',
      'unmonitored',
    ];
    await render(volumesTab(states.map((st, i) => vol(i + 1, { state: st, progress: 0.3 }))));
    const sizes = states.map((_, i) => {
      const f = StyleSheet.flatten(screen.getByTestId(`unit-tile-${i + 1}`).props.style);
      return `${String(f.width)}|${String(f.height)}|${String(f.aspectRatio)}`;
    });
    expect(new Set(sizes).size).toBe(1);
    const outer = states.map((_, i) => {
      const f = StyleSheet.flatten(screen.getByTestId(`vol-${i + 1}`).props.style);
      return `${String(f.width)}|${String(f.height)}`;
    });
    expect(new Set(outer).size).toBe(1);
  });

  it('flashes Imported once per unit per mount', async () => {
    jest.useFakeTimers();
    try {
      const { rerender } = await render(
        volumesTab([vol(3, { state: 'importing', status: 'downloading' })]),
      );
      expect(screen.queryByText('Imported')).toBeNull();
      await rerender(volumesTab([vol(3, { status: 'imported', libraryFileId: 9 })]));
      expect(screen.getByText('Imported')).toBeTruthy();
      await act(async () => {
        jest.advanceTimersByTime(1400);
      });
      expect(screen.getByText('Imported')).toBeTruthy();
      await act(async () => {
        jest.advanceTimersByTime(100);
      });
      expect(screen.queryByText('Imported')).toBeNull();
      await rerender(volumesTab([vol(3, { state: 'importing', status: 'downloading' })]));
      await rerender(volumesTab([vol(3, { status: 'imported', libraryFileId: 9 })]));
      expect(screen.queryByText('Imported')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not flash for a unit that was owned from the start', async () => {
    await render(volumesTab([vol(3, { status: 'imported', libraryFileId: 9 })]));
    expect(screen.queryByText('Imported')).toBeNull();
  });
});

describe('chapter rows', () => {
  const cases: [UnitState, Partial<AcquiredUnit<SeriesChapter>>, string][] = [
    ['missing', {}, 'Not on disk'],
    ['searching', {}, 'Searching'],
    ['queued', { client: 'rtorrent' }, 'Queued · rTorrent'],
    ['downloading', { progress: 0.07 }, '7%'],
    ['importing', {}, 'Importing'],
    ['upcoming', {}, 'Not out yet'],
    ['unmonitored', {}, 'Not monitored'],
  ];
  it.each(cases)('%s row carries its state in the label', async (state, extra, text) => {
    await render(chaptersTab([chap(4, { state, ...extra })]));
    expect(label('chapter-row-4')).toContain(text);
    expect(screen.getAllByText(new RegExp(text)).length).toBeGreaterThan(0);
  });

  it('keeps the status caption to one line', async () => {
    await render(chaptersTab([chap(4, { state: 'queued', client: 'qbittorrent' })]));
    expect(screen.getByText(/^Queued/).props.numberOfLines).toBe(1);
  });

  it('draws the thin bar and indeterminate bar', async () => {
    await render(
      chaptersTab([
        chap(1, { state: 'downloading', progress: 0.5 }),
        chap(2, { state: 'importing' }),
      ]),
    );
    expect(screen.getByTestId('unit-bar-1')).toBeTruthy();
    expect(screen.getByTestId('unit-indeterminate-2')).toBeTruthy();
  });

  it('flashes Imported when a chapter lands', async () => {
    jest.useFakeTimers();
    try {
      const { rerender } = await render(chaptersTab([chap(5, { state: 'importing' })]));
      await rerender(chaptersTab([chap(5, { present: true, fileId: 3 })]));
      expect(screen.getByText('Imported')).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('useRefreshWhenNewlyOwned seeding', () => {
  const acq = (state: string) =>
    SeriesAcquisition.parse({
      seriesId: 7,
      unitTargeting: 'exact',
      jobs: { searching: false, importing: false, hydrating: false },
      counts: { owned: 0, total: 1, inFlight: 0 },
      units: [{ unitId: 5, kind: 'volume', number: 1, state }],
    });
  const setup = () => {
    const qc = new QueryClient();
    const spy = jest.spyOn(qc, 'invalidateQueries');
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    return { spy, wrapper };
  };
  const { renderHook } = jest.requireActual('@testing-library/react-native');

  it('refreshes when acquisition shows owned but the detail does not', async () => {
    const { spy, wrapper } = setup();
    await renderHook(() => useRefreshWhenNewlyOwned('7', acq('owned'), new Set<string>()), {
      wrapper,
    });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('does not refresh when the detail already shows it owned', async () => {
    const { spy, wrapper } = setup();
    await renderHook(() => useRefreshWhenNewlyOwned('7', acq('owned'), new Set(['volume:5'])), {
      wrapper,
    });
    expect(spy).not.toHaveBeenCalled();
  });

  it('clears the refreshed mark when a unit leaves owned, so it can refresh again', async () => {
    const { spy, wrapper } = setup();
    const { rerender } = await renderHook(
      ({ a }: { a: SeriesAcquisition }) => useRefreshWhenNewlyOwned('7', a, new Set<string>()),
      { wrapper, initialProps: { a: acq('downloading') } },
    );
    await rerender({ a: acq('owned') });
    expect(spy).toHaveBeenCalledTimes(1);
    await rerender({ a: acq('downloading') });
    await rerender({ a: acq('owned') });
    expect(spy).toHaveBeenCalledTimes(2);
  });
});

describe('Find all missing slot', () => {
  const missingVol = vol(1, { status: 'wanted' });
  const adminTab = (detail: LiveVol[], live: LiveVol[]) => (
    <ThemeProvider>
      <VolumesTab
        s={{ ...s, volumesList: detail } as SeriesDetail}
        volumes={live}
        admin
        serverUrl="http://x"
        loose={[]}
        onVolume={noop}
        onFind={noop}
        onFindAll={noop}
        onReadChapter={noop}
      />
    </ThemeProvider>
  );

  it('stays put while polling turns missing tiles into searching', async () => {
    const { rerender } = await render(adminTab([missingVol], [missingVol]));
    expect(screen.getByTestId('btn-find-all-missing')).toBeTruthy();
    await rerender(adminTab([missingVol], [vol(1, { state: 'searching' })]));
    expect(screen.getByTestId('btn-find-all-missing')).toBeTruthy();
  });

  it('keeps its slot once shown, even after nothing is missing', async () => {
    const owned = vol(1, { status: 'imported', libraryFileId: 9 });
    const { rerender } = await render(adminTab([missingVol], [missingVol]));
    await rerender(adminTab([owned], [owned]));
    const btn = screen.getByTestId('btn-find-all-missing');
    expect(btn.props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
  });

  it('has no slot when nothing was ever missing', async () => {
    const owned = vol(1, { status: 'imported', libraryFileId: 9 });
    await render(adminTab([owned], [owned]));
    expect(screen.queryByTestId('btn-find-all-missing')).toBeNull();
  });
});
