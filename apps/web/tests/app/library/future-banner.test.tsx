/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import type { ContentType } from '@bookkeeprr/types';
import type { SeriesAcquisition } from '@/server/acquisition/series-acquisition';
import type { VolumeRow } from '@/server/db/schema';

const refresh = vi.hoisted(() => vi.fn());
const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/lib/api-fetch', () => ({ apiFetch }));
vi.mock('@/app/(app)/library/[id]/tabs/TabEmptyState', () => ({
  VolumesEmptyState: () => <div>empty-state</div>,
}));
vi.mock('@/app/(app)/library/[id]/RerouteSheet', () => ({ RerouteSheet: () => null }));

import { VolumesTab } from '@/app/(app)/library/[id]/tabs/VolumesTab';
import { buildVolumeTiles } from '@/app/(app)/library/[id]/view-model';

const vol = (n: number): VolumeRow =>
  ({
    id: 100 + n,
    seriesId: 1,
    number: n,
    title: null,
    releaseDate: null,
    metadataJson: '{}',
  }) as unknown as VolumeRow;

function acq(over: Partial<SeriesAcquisition> = {}): SeriesAcquisition {
  const unit = (n: number, state: SeriesAcquisition['units'][number]['state']) => ({
    unitId: 100 + n,
    kind: 'volume' as const,
    number: n,
    state,
    progress: null,
    speedBps: null,
    etaSeconds: null,
    releaseTitle: null,
    client: null,
    downloadId: null,
    updatedAt: null,
  });
  return {
    seriesId: 1,
    unitTargeting: 'exact',
    seriesDownloads: 0,
    monitoring: 'future',
    futureFloor: 3,
    jobs: { searching: false, importing: false, hydrating: false },
    units: [unit(1, 'owned'), unit(2, 'unmonitored'), unit(3, 'unmonitored'), unit(4, 'missing')],
    counts: { owned: 1, total: 4, inFlight: 0 },
    ...over,
  };
}

function tab(
  a: SeriesAcquisition | undefined,
  opts: { contentType?: ContentType; onChanged?: () => void; isAdmin?: boolean } = {},
): React.JSX.Element {
  const contentType = opts.contentType ?? 'manga';
  return (
    <VolumesTab
      seriesId={1}
      contentType={contentType}
      tiles={buildVolumeTiles({ contentType, volumes: [1, 2, 3, 4].map(vol), files: [] })}
      libraryFiles={[]}
      onFind={() => undefined}
      acquisition={a}
      onMonitoringChanged={opts.onChanged ?? (() => undefined)}
      isAdmin={opts.isAdmin ?? true}
    />
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('future monitoring banner', () => {
  it('shows the count with content-type nouns and a Monitor all button', () => {
    render(tab(acq()));
    expect(
      screen.getByText('Only new volumes are watched. 2 earlier volumes are not monitored.'),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Monitor all' })).toBeTruthy();
  });

  it('keeps the sentence but hides Monitor all for non-admin users', () => {
    render(tab(acq(), { isAdmin: false }));
    expect(
      screen.getByText('Only new volumes are watched. 2 earlier volumes are not monitored.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Monitor all' })).toBeNull();
  });

  it.each([
    ['comic', 'issues'],
    ['ebook', 'books'],
    ['audiobook', 'parts'],
  ] as const)('uses "%s" nouns', (ct, noun) => {
    render(tab(acq(), { contentType: ct }));
    expect(
      screen.getByText(`Only new ${noun} are watched. 2 earlier ${noun} are not monitored.`),
    ).toBeTruthy();
  });

  it('singularises one earlier unit', () => {
    const a = acq();
    a.units = a.units.map((u) => (u.number === 3 ? { ...u, state: 'missing' as const } : u));
    render(tab(a));
    expect(
      screen.getByText('Only new volumes are watched. 1 earlier volume is not monitored.'),
    ).toBeTruthy();
  });

  it('is absent when monitoring is not future, nothing is unmonitored, or no data yet', () => {
    const { rerender } = render(tab(acq({ monitoring: 'all' })));
    expect(screen.queryByRole('button', { name: 'Monitor all' })).toBeNull();
    rerender(tab(acq({ units: acq().units.map((u) => ({ ...u, state: 'owned' as const })) })));
    expect(screen.queryByRole('button', { name: 'Monitor all' })).toBeNull();
    rerender(tab(undefined));
    expect(screen.queryByRole('button', { name: 'Monitor all' })).toBeNull();
  });

  it('PATCHes monitoring all, spins, then reports the change', async () => {
    let resolve!: (r: Response) => void;
    apiFetch.mockReturnValue(new Promise<Response>((r) => (resolve = r)));
    const onChanged = vi.fn();
    render(tab(acq(), { onChanged }));
    fireEvent.click(screen.getByRole('button', { name: 'Monitor all' }));
    expect(apiFetch).toHaveBeenCalledWith('/api/series/1', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ monitoring: 'all' }),
    });
    const btn = screen.getByRole('button', { name: 'Monitor all' }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(screen.getByTestId('monitor-all-spinner')).toBeTruthy();
    resolve(new Response('{}', { status: 200 }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(toast.error).not.toHaveBeenCalled();
    // Stays disabled until the banner unmounts.
    expect(
      (screen.getByRole('button', { name: 'Monitor all' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('keeps the grid in a fixed slot after the banner goes away', () => {
    const { rerender } = render(tab(acq()));
    expect(screen.getByTestId('future-banner-slot').className).toContain('h-14');
    rerender(tab(acq({ monitoring: 'all' })));
    expect(screen.queryByTestId('future-banner')).toBeNull();
    expect(screen.getByTestId('future-banner-slot').className).toContain('h-14');
  });

  it('keeps the slot when the server render expected a banner but the poll shows none', () => {
    const tiles = buildVolumeTiles({
      contentType: 'manga',
      volumes: [1, 2, 3, 4].map(vol),
      files: [],
    });
    const props = {
      seriesId: 1,
      contentType: 'manga' as const,
      tiles,
      libraryFiles: [],
      onFind: () => undefined,
      monitoring: 'future',
    };
    const { rerender } = render(<VolumesTab {...props} />);
    expect(screen.getByTestId('future-banner-slot')).toBeTruthy();
    rerender(
      <VolumesTab
        {...props}
        acquisition={acq({ units: acq().units.map((u) => ({ ...u, state: 'missing' as const })) })}
      />,
    );
    expect(screen.queryByTestId('future-banner')).toBeNull();
    expect(screen.getByTestId('future-banner-slot')).toBeTruthy();
  });

  it('gives the message a title and allows two lines', () => {
    render(tab(acq()));
    const p = screen.getByText(
      'Only new volumes are watched. 2 earlier volumes are not monitored.',
    );
    expect(p.getAttribute('title')).toBe(p.textContent);
    expect(p.className).toContain('line-clamp-2');
  });

  it('toasts the server message on failure and keeps the banner', async () => {
    apiFetch.mockResolvedValue(
      new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403 }),
    );
    const onChanged = vi.fn();
    render(tab(acq(), { onChanged }));
    fireEvent.click(screen.getByRole('button', { name: 'Monitor all' }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Could not change monitoring', {
        description: 'Forbidden',
      }),
    );
    expect(onChanged).not.toHaveBeenCalled();
    const btn = screen.getByRole('button', { name: 'Monitor all' }) as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
  });
});

describe('series-wide download strip', () => {
  it('shows with plural and singular copy and links to Activity', () => {
    const { rerender } = render(
      tab(acq({ monitoring: 'all', unitTargeting: 'series', seriesDownloads: 2 })),
    );
    const link = screen.getByRole('link', {
      name: '2 downloads in progress for this series · View in Activity',
    });
    expect(link.getAttribute('href')).toBe('/activity?series=1');
    rerender(tab(acq({ monitoring: 'all', unitTargeting: 'series', seriesDownloads: 1 })));
    expect(
      screen.getByRole('link', {
        name: '1 download in progress for this series · View in Activity',
      }),
    ).toBeTruthy();
  });

  it('keeps its slot when the series-wide download finishes', () => {
    const { rerender } = render(
      tab(acq({ monitoring: 'all', unitTargeting: 'series', seriesDownloads: 1 })),
    );
    expect(screen.getByTestId('series-strip-slot').className).toContain('h-10');
    rerender(tab(acq({ monitoring: 'all', unitTargeting: 'exact', seriesDownloads: 0 })));
    expect(screen.queryByText(/in progress for this series/)).toBeNull();
    expect(screen.getByTestId('series-strip-slot').className).toContain('h-10');
  });

  it('is absent for exact targeting', () => {
    render(tab(acq({ monitoring: 'all' })));
    expect(screen.queryByText(/in progress for this series/)).toBeNull();
  });
});
