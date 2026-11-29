/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { SeriesAcquisition } from '@/server/acquisition/series-acquisition';

const refresh = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api-fetch', () => ({ apiFetch }));
vi.mock('@/app/(app)/library/[id]/tabs/TabEmptyState', () => ({
  ChaptersEmptyState: () => <div>empty-state</div>,
}));
vi.mock('@/app/(app)/library/[id]/RerouteSheet', () => ({ RerouteSheet: () => null }));

import { ChaptersTab } from '@/app/(app)/library/[id]/tabs/ChaptersTab';
import type { ChapterItem } from '@/app/(app)/library/[id]/view-model';

const item = (n: number, over: Partial<ChapterItem> = {}): ChapterItem => ({
  id: 200 + n,
  numberText: String(n),
  numberSort: n,
  title: `Chapter ${n}`,
  released: null,
  volumeNumber: null,
  present: false,
  downloading: false,
  readHref: null,
  file: null,
  volumeFileId: null,
  ...over,
});

type U = SeriesAcquisition['units'][number];
const unit = (n: number, state: U['state'], over: Partial<U> = {}): U => ({
  unitId: 200 + n,
  kind: 'chapter',
  number: n,
  state,
  progress: null,
  speedBps: null,
  etaSeconds: null,
  releaseTitle: null,
  client: null,
  downloadId: null,
  updatedAt: null,
  ...over,
});

function acq(units: U[], over: Partial<SeriesAcquisition> = {}): SeriesAcquisition {
  return {
    seriesId: 1,
    unitTargeting: 'exact',
    seriesDownloads: 0,
    monitoring: 'all',
    futureFloor: null,
    jobs: { searching: false, importing: false, hydrating: false },
    units,
    counts: { owned: 0, total: units.length, inFlight: 0 },
    ...over,
  };
}

const items = [item(1), item(2), item(3), item(4)];

function tab(
  a?: SeriesAcquisition,
  its = items,
  monitoring = 'all',
  isAdmin = true,
): React.JSX.Element {
  return (
    <ChaptersTab
      seriesId={1}
      contentType="manga"
      items={its}
      onFind={() => undefined}
      acquisition={a}
      monitoring={monitoring}
      onMonitoringChanged={() => undefined}
      isAdmin={isAdmin}
    />
  );
}

const row = (n: number): HTMLElement => screen.getByTestId(`chapter-${n}`);

beforeEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe('Chapters tab live states', () => {
  it('shows Queued, a percentage, Importing per chapter', () => {
    render(
      tab(
        acq([
          unit(1, 'queued'),
          unit(2, 'downloading', { progress: 0.42 }),
          unit(3, 'importing', { progress: 1 }),
          unit(4, 'missing'),
        ]),
      ),
    );
    expect(within(row(1)).getByText('Queued')).toBeTruthy();
    expect(within(row(2)).getByText('42%')).toBeTruthy();
    expect(within(row(3)).getByText('Importing')).toBeTruthy();
    expect(within(row(4)).getByText('Not on disk')).toBeTruthy();
  });

  it('keeps every row at the same fixed height class in every state', () => {
    render(
      tab(
        acq([unit(1, 'queued'), unit(2, 'downloading', { progress: 0.1 }), unit(3, 'importing')]),
      ),
    );
    for (const n of [1, 2, 3, 4]) expect(row(n).className).toContain('h-[52px]');
  });

  it('flashes Imported when a chapter goes from in flight to owned, then clears', () => {
    vi.useFakeTimers();
    const { rerender } = render(tab(acq([unit(1, 'importing')])));
    expect(within(row(1)).getByText('Importing')).toBeTruthy();
    rerender(tab(acq([unit(1, 'owned')]), [item(1, { present: true }), ...items.slice(1)]));
    expect(within(row(1)).getByText('Imported')).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(1600);
    });
    expect(within(row(1)).queryByText('Imported')).toBeNull();
  });

  it('flash badge carries no motion class (static under reduced motion)', () => {
    const { rerender } = render(tab(acq([unit(1, 'importing')])));
    rerender(tab(acq([unit(1, 'owned')]), [item(1, { present: true }), ...items.slice(1)]));
    const badge = within(row(1)).getByText('Imported');
    expect(badge.closest('[class*="animate"]')).toBeNull();
  });
});

describe('Chapters tab future banner and strip', () => {
  const future = acq([unit(1, 'unmonitored'), unit(2, 'unmonitored'), unit(3, 'missing')], {
    monitoring: 'future',
    futureFloor: 2,
  });

  it('shows the banner with the chapters noun and the unmonitored count', () => {
    render(tab(future, items.slice(0, 3), 'future'));
    expect(
      screen.getByText('Only new chapters are watched. 2 earlier chapters are not monitored.'),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Monitor all' })).toBeTruthy();
  });

  it('keeps the sentence but hides Monitor all for non-admin users', () => {
    render(tab(future, items.slice(0, 3), 'future', false));
    expect(
      screen.getByText('Only new chapters are watched. 2 earlier chapters are not monitored.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Monitor all' })).toBeNull();
  });

  it('reserves the slot from the server render before the poll lands', () => {
    render(tab(undefined, items.slice(0, 3), 'future'));
    expect(screen.getByTestId('future-banner-slot')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Monitor all' })).toBeNull();
  });

  it('shows no banner when monitoring is not future', () => {
    render(tab(acq([unit(1, 'unmonitored')]), items, 'all'));
    expect(screen.queryByTestId('future-banner-slot')).toBeNull();
  });

  it('shows the series strip for series-wide downloads', () => {
    render(tab(acq([unit(1, 'queued')], { unitTargeting: 'series', seriesDownloads: 2 })));
    expect(
      screen.getByText('2 downloads in progress for this series · View in Activity'),
    ).toBeTruthy();
  });
});

describe('Chapters tab per-row cues', () => {
  it('shows Searching and Not monitored in the same fixed-height row', () => {
    render(tab(acq([unit(1, 'searching'), unit(2, 'unmonitored'), unit(3, 'missing')])));
    expect(within(row(1)).getByText('Searching')).toBeTruthy();
    expect(within(row(2)).getByText('Not monitored')).toBeTruthy();
    expect(within(row(3)).getByText('Not on disk')).toBeTruthy();
    for (const n of [1, 2, 3]) expect(row(n).className).toContain('h-[52px]');
  });

  it('matches fractional chapters by id, not by number (10 and 10.5)', () => {
    const its = [
      item(10, { id: 310, numberText: '10', numberSort: 10 }),
      item(10.5, { id: 311, numberText: '10.5', numberSort: 10.5 }),
    ];
    const a = acq([
      unit(10, 'queued', { unitId: 310 }),
      unit(10.5, 'downloading', { unitId: 311, progress: 0.25 }),
    ]);
    render(tab(a, its));
    expect(within(row(10)).getByText('Queued')).toBeTruthy();
    expect(within(row(10.5)).getByText('25%')).toBeTruthy();
    expect(within(row(10.5)).queryByText('Queued')).toBeNull();
  });
});

describe('Chapters tab banner latch', () => {
  it('keeps the reserved slot (empty) after Monitor all removes the banner', async () => {
    apiFetch.mockResolvedValue(new Response('{}', { status: 200 }));
    const future = acq([unit(1, 'unmonitored'), unit(2, 'unmonitored'), unit(3, 'missing')], {
      monitoring: 'future',
      futureFloor: 2,
    });
    const its = items.slice(0, 3);
    const { rerender } = render(tab(future, its, 'future'));
    fireEvent.click(screen.getByRole('button', { name: 'Monitor all' }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(1));
    // The poll after the PATCH: monitoring is now all, nothing unmonitored.
    rerender(
      tab(
        acq([unit(1, 'missing'), unit(2, 'missing'), unit(3, 'missing')], { monitoring: 'all' }),
        its,
        'all',
      ),
    );
    expect(screen.queryByRole('button', { name: 'Monitor all' })).toBeNull();
    const slot = screen.getByTestId('future-banner-slot');
    expect(slot.childElementCount).toBe(0);
  });
});
