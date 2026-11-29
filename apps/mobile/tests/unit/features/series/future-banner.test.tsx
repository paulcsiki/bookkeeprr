import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { ChaptersTab } from '@/features/series/ChaptersTab';
import { AcquisitionSlots } from '@/features/series/AcquisitionSlots';
import { ApiError } from '@/api/client';
import type { SeriesAcquisition } from '@/api/schemas';

const mockMutate = jest.fn();
jest.mock('@/api/hooks/useSeriesDetail', () => ({
  useSetChapterRead: () => ({ mutate: jest.fn() }),
  useUpdateSeries: () => ({ mutate: mockMutate }),
}));
const mockToast = jest.fn();
jest.mock('@/components/kit', () => ({
  ...jest.requireActual('@/components/kit'),
  toast: (...a: unknown[]) => mockToast(...a),
}));

const unit = (id: number, state: string, kind = 'volume') => ({
  kind,
  unitId: id,
  state,
  progress: null,
  releaseTitle: null,
  indexer: null,
});
const acq = (extra: Record<string, unknown> = {}): SeriesAcquisition =>
  ({
    seriesId: 3,
    unitTargeting: 'exact',
    jobs: { searching: false, importing: false, hydrating: false },
    counts: { owned: 1, total: 4, inFlight: 0 },
    monitoring: 'future',
    seriesDownloads: 0,
    units: [unit(1, 'owned'), unit(2, 'unmonitored'), unit(3, 'unmonitored'), unit(4, 'queued')],
    ...extra,
  }) as unknown as SeriesAcquisition;

function ui(
  a: SeriesAcquisition | undefined,
  o: { admin?: boolean; monitoring?: string; onNot?: boolean; kind?: 'volume' | 'chapter' } = {},
  qc = new QueryClient(),
) {
  return (
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <AcquisitionSlots
          acquisition={a}
          kind={o.kind ?? 'volume'}
          seriesId={3}
          monitoring={o.monitoring}
          hasNotOnDisk={o.onNot ?? false}
          one="volume"
          many="volumes"
          admin={o.admin ?? true}
          onOpenActivity={jest.fn()}
        />
      </ThemeProvider>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  mockMutate.mockReset();
  mockToast.mockReset();
});

describe('future monitoring banner', () => {
  it('shows copy with the unmonitored count and Monitor all', async () => {
    await render(ui(acq()));
    expect(
      screen.getByText('Only new volumes are watched. 2 earlier volumes are not monitored.'),
    ).toBeTruthy();
    expect(screen.getByText('Monitor all')).toBeTruthy();
  });

  it('is absent unless monitoring is future with an unmonitored unit', async () => {
    await render(ui(acq({ monitoring: 'all' })));
    expect(screen.queryByTestId('future-banner')).toBeNull();
    await render(ui(acq({ monitoring: undefined })));
    expect(screen.queryByTestId('future-banner')).toBeNull();
    await render(ui(acq({ units: [unit(1, 'owned'), unit(2, 'queued')] })));
    expect(screen.queryByTestId('future-banner')).toBeNull();
  });

  it('gives admins a full-width sentence with Monitor all on its own row', async () => {
    await render(
      ui(acq({ units: [unit(2, 'unmonitored')], counts: { owned: 0, total: 120, inFlight: 0 } })),
    );
    const text = screen.getByText(/^Only new volumes are watched/);
    // Not squeezed beside the button: up to three lines, and the button is
    // not in the same row as the sentence.
    expect(text.props.numberOfLines).toBeGreaterThanOrEqual(3);
    // Nearest ancestor laid out as a row must not also hold the button.
    type Node = { parent: Node | null; props: { style?: unknown } };
    let row = (text as unknown as Node).parent;
    const isRow = (n: Node) =>
      (StyleSheet.flatten(n.props.style as StyleProp<ViewStyle>) as ViewStyle | undefined)
        ?.flexDirection === 'row';
    while (row && !isRow(row)) {
      row = row.parent;
    }
    expect(row).toBeTruthy();
    expect(within(row as never).queryByTestId('btn-monitor-all')).toBeNull();
    expect(screen.getByTestId('btn-monitor-all')).toBeTruthy();
    // The slot is fixed and tall enough for three lines plus the button row.
    const slot = StyleSheet.flatten(screen.getByTestId('future-banner-slot').props.style);
    const banner = StyleSheet.flatten(screen.getByTestId('future-banner').props.style);
    expect(slot.height).toBe(banner.height);
    expect(slot.height).toBeGreaterThanOrEqual(110);
  });

  it('keeps the compact slot for non-admins', async () => {
    await render(ui(acq(), { admin: false }));
    const slot = StyleSheet.flatten(screen.getByTestId('future-banner-slot').props.style);
    expect(slot.height).toBe(64);
  });

  it('hides Monitor all for non-admins but keeps the sentence', async () => {
    await render(ui(acq(), { admin: false }));
    expect(screen.getByTestId('future-banner')).toBeTruthy();
    expect(screen.queryByText('Monitor all')).toBeNull();
  });

  it('reserves the slot from the first render, before data arrives', async () => {
    await render(ui(undefined, { monitoring: 'future', onNot: true }));
    expect(screen.getByTestId('future-banner-slot')).toBeTruthy();
    expect(screen.queryByTestId('future-banner')).toBeNull();
  });

  it('PATCHes monitoring all, shows a spinner and stays disabled after success', async () => {
    mockMutate.mockImplementation((_p, o) => o.onSuccess?.());
    const qc = new QueryClient();
    const inv = jest.spyOn(qc, 'invalidateQueries');
    await render(ui(acq(), {}, qc));
    await fireEvent.press(screen.getByText('Monitor all'));
    expect(mockMutate).toHaveBeenCalledWith({ monitoring: 'all' }, expect.any(Object));
    expect(screen.getByTestId('monitor-all-spinner')).toBeTruthy();
    expect(inv).toHaveBeenCalledWith({ queryKey: ['series', 3, 'acquisition'] });
    await fireEvent.press(screen.getByText('Monitor all'));
    expect(mockMutate).toHaveBeenCalledTimes(1);
  });

  it('stops the spinner when the refresh after a successful change fails', async () => {
    mockMutate.mockImplementation((_p, o) => o.onSuccess?.());
    const qc = new QueryClient();
    // The acquisition poll is failing: the banner can't learn the new state.
    await qc
      .fetchQuery({
        queryKey: ['series', 3, 'acquisition'],
        queryFn: () => Promise.reject(new Error('offline')),
        retry: false,
      })
      .catch(() => undefined);
    await render(ui(acq(), {}, qc));
    await fireEvent.press(screen.getByText('Monitor all'));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(screen.queryByTestId('monitor-all-spinner')).toBeNull();
    expect(screen.getByTestId('btn-monitor-all').props.accessibilityState.disabled).toBe(false);
  });

  it('toasts the server message on failure and re-enables the button', async () => {
    mockMutate.mockImplementation((_p, o) =>
      o.onError?.(new ApiError(403, { error: 'Admins only' }, 'PATCH failed: 403')),
    );
    await render(ui(acq()));
    await fireEvent.press(screen.getByText('Monitor all'));
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'Could not change monitoring',
        sub: 'Admins only',
        tone: 'err',
      }),
    );
    expect(screen.queryByTestId('monitor-all-spinner')).toBeNull();
    await act(async () => {});
  });
});

describe('chapters tab nouns', () => {
  it('says chapters for a manga chapter series', async () => {
    const a = acq({
      units: [unit(1, 'owned', 'chapter'), unit(2, 'unmonitored', 'chapter')],
    });
    await render(
      <QueryClientProvider client={new QueryClient()}>
        <ThemeProvider>
          <ChaptersTab
            s={
              {
                id: 3,
                title: 'X',
                contentType: 'manga',
                monitoring: 'future',
                volumesList: [],
              } as never
            }
            admin
            chapters={[]}
            acquisition={a}
            loading={false}
            error={false}
            onRetry={jest.fn()}
            onRead={jest.fn()}
            onFind={jest.fn()}
          />
        </ThemeProvider>
      </QueryClientProvider>,
    );
    expect(
      screen.getByText('Only new chapters are watched. 1 earlier chapter is not monitored.'),
    ).toBeTruthy();
  });
});

describe('series targeting strip', () => {
  it('shows the count and opens Activity when targeting is series', async () => {
    const onOpen = jest.fn();
    const a = acq({ unitTargeting: 'series', seriesDownloads: 2 });
    await render(
      <QueryClientProvider client={new QueryClient()}>
        <ThemeProvider>
          <AcquisitionSlots
            acquisition={a}
            kind="volume"
            seriesId={3}
            monitoring="all"
            hasNotOnDisk={false}
            one="volume"
            many="volumes"
            admin
            onOpenActivity={onOpen}
          />
        </ThemeProvider>
      </QueryClientProvider>,
    );
    const link = screen.getByText('2 downloads in progress for this series · View in Activity');
    await fireEvent.press(link);
    expect(onOpen).toHaveBeenCalled();
  });

  it('uses the singular and is hidden for exact targeting', async () => {
    await render(ui(acq({ unitTargeting: 'series', seriesDownloads: 1 })));
    expect(
      screen.getByText('1 download in progress for this series · View in Activity'),
    ).toBeTruthy();
    await render(ui(acq({ unitTargeting: 'exact', seriesDownloads: 2 })));
    expect(screen.queryByText(/in progress for this series/)).toBeNull();
  });

  it('keeps its slot once seen', async () => {
    const r = await render(ui(acq({ unitTargeting: 'series', seriesDownloads: 1 })));
    expect(screen.getByTestId('series-strip-slot')).toBeTruthy();
    await r.rerender(ui(acq({ unitTargeting: 'series', seriesDownloads: 0 })));
    expect(screen.getByTestId('series-strip-slot')).toBeTruthy();
    expect(screen.queryByTestId('series-strip')).toBeNull();
  });
});

describe('touch targets', () => {
  it('gives the series strip link a 44 pt target on one line', async () => {
    await render(ui(acq({ unitTargeting: 'series', seriesDownloads: 2, monitoring: 'all' })));
    const strip = screen.getByTestId('series-strip');
    const st = StyleSheet.flatten(strip.props.style);
    const slop = strip.props.hitSlop ?? {};
    expect((st.height ?? 0) + (slop.top ?? 0) + (slop.bottom ?? 0)).toBeGreaterThanOrEqual(44);
    expect(screen.getByText(/in progress for this series/).props.numberOfLines).toBe(1);
  });
});
