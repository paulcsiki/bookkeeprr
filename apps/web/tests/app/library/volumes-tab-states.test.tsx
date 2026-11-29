/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { VolumeRow } from '@/server/db/schema';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/app/(app)/library/[id]/tabs/TabEmptyState', () => ({
  VolumesEmptyState: () => <div>empty-state</div>,
}));
vi.mock('@/app/(app)/library/[id]/RerouteSheet', () => ({ RerouteSheet: () => null }));

import { VolumesTab } from '@/app/(app)/library/[id]/tabs/VolumesTab';
import { buildVolumeTiles, type VolumeTile } from '@/app/(app)/library/[id]/view-model';

const vol = (n: number): VolumeRow =>
  ({
    id: 100 + n,
    seriesId: 1,
    number: n,
    title: null,
    releaseDate: null,
    metadataJson: '{}',
  }) as unknown as VolumeRow;

function base(): VolumeTile[] {
  return buildVolumeTiles({ contentType: 'manga', volumes: [1, 2, 3, 4, 5].map(vol), files: [] });
}

function tab(tiles: VolumeTile[]): React.JSX.Element {
  return (
    <VolumesTab
      seriesId={1}
      contentType="manga"
      tiles={tiles}
      libraryFiles={[]}
      onFind={() => undefined}
    />
  );
}

const tile = (n: number) => screen.getByTestId(`volume-${n}`);

afterEach(() => {
  vi.useRealTimers();
});

describe('VolumesTab live states', () => {
  it('renders searching, queued, downloading, importing and unmonitored tiles', () => {
    const t = base();
    t[0] = { ...t[0]!, state: 'searching' };
    t[1] = { ...t[1]!, state: 'queued', client: 'rtorrent' };
    t[2] = {
      ...t[2]!,
      state: 'downloading',
      dlPct: 42,
      speedBps: 2_097_152,
      etaSeconds: 90,
      client: 'qbittorrent',
    };
    t[3] = { ...t[3]!, state: 'importing', dlPct: 100 };
    t[4] = { ...t[4]!, state: 'unmonitored' };
    render(tab(t));

    expect(tile(1).textContent).toContain('Searching');
    expect(tile(2).textContent).toContain('Queued');
    expect(tile(2).textContent).toContain('rTorrent');
    expect(tile(3).textContent).toContain('42%');
    const bar = tile(3).querySelector('[data-testid="volume-progress"]') as HTMLElement;
    expect(bar).toBeTruthy();
    expect(bar.style.width).toBe('42%');
    expect(tile(3).querySelector('[title]')?.getAttribute('title')).toMatch(/2\.0 MiB\/s/);
    // speed/ETA is keyboard-reachable, with a visible focus ring
    const live = tile(3).querySelector('[role="img"]') as HTMLElement;
    expect(live.tabIndex).toBe(0);
    expect(live.getAttribute('aria-label')).toMatch(/2\.0 MiB\/s/);
    expect(live.className).toMatch(/focus-visible:ring/);
    expect(tile(4).textContent).toContain('Importing');
    expect(tile(4).querySelector('[data-testid="volume-indeterminate"]')).toBeTruthy();
    expect(tile(5).textContent).toContain('Not monitored');

    // Filter chips: On disk counts owned; Not on disk counts every other state.
    expect(screen.getByText('On disk 0')).toBeTruthy();
    expect(screen.getByText('Not on disk 5')).toBeTruthy();
  });

  it('shows Imported for 1500 ms after an in-flight tile becomes owned', () => {
    vi.useFakeTimers();
    const t = base();
    t[0] = { ...t[0]!, state: 'downloading', dlPct: 99 };
    const { rerender } = render(tab(t));
    expect(tile(1).textContent).not.toContain('Imported');

    const next = base();
    next[0] = { ...next[0]!, state: 'owned', file: { id: 9, path: '/x/1.cbz' } };
    rerender(tab(next));
    expect(tile(1).textContent).toContain('Imported');

    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(tile(1).textContent).not.toContain('Imported');
  });

  it('Not on disk counts released states only; upcoming stays under All', () => {
    const vols = [1, 2, 3, 4, 5, 6].map(vol);
    const t = buildVolumeTiles({ contentType: 'manga', volumes: vols, files: [] });
    for (const i of [0, 1, 2])
      t[i] = { ...t[i]!, state: 'owned', file: { id: i, path: `/x/${i}` } };
    t[5] = { ...t[5]!, state: 'upcoming', released: '2027-01-01' };
    render(tab(t));
    expect(screen.getByText('All 6')).toBeTruthy();
    expect(screen.getByText('On disk 3')).toBeTruthy();
    expect(screen.getByText('Not on disk 2')).toBeTruthy();
    fireEvent.click(screen.getByText('Not on disk 2'));
    expect(screen.queryByTestId('volume-6')).toBeNull();
    expect(screen.getByTestId('volume-4')).toBeTruthy();
    expect(screen.getByTestId('volume-5')).toBeTruthy();
    expect(screen.queryByTestId('volume-1')).toBeNull();
  });

  it('does not flash Imported for a tile that was already owned', () => {
    const t = base();
    t[0] = { ...t[0]!, state: 'owned', file: { id: 9, path: '/x/1.cbz' } };
    const { rerender } = render(tab(t));
    rerender(tab([...t]));
    expect(tile(1).textContent).not.toContain('Imported');
  });
});

describe('VolumesTab find controls for not-owned released tiles', () => {
  it('searching and unmonitored tiles keep their Find button and count toward Find all missing', () => {
    const onFind = vi.fn();
    const t = buildVolumeTiles({ contentType: 'manga', volumes: [1, 2, 3].map(vol), files: [] });
    t[0] = { ...t[0]!, state: 'owned', file: { id: 1, path: '/x/1.cbz' } };
    t[1] = { ...t[1]!, state: 'searching' };
    t[2] = { ...t[2]!, state: 'unmonitored' };
    render(
      <VolumesTab
        seriesId={1}
        contentType="manga"
        tiles={t}
        libraryFiles={[]}
        onFind={onFind}
      />,
    );
    // own labels and looks survive
    expect(tile(2).textContent).toContain('Searching');
    expect(tile(3).textContent).toContain('Not monitored');
    expect(tile(2).textContent).not.toContain('Missing');
    expect(tile(3).textContent).not.toContain('Missing');
    fireEvent.click(screen.getByRole('button', { name: 'Find Volume 2' }));
    expect(onFind).toHaveBeenLastCalledWith(t[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Find Volume 3' }));
    expect(onFind).toHaveBeenLastCalledWith(t[2]);
    fireEvent.click(screen.getByRole('button', { name: /Find all missing/ }));
    expect(onFind).toHaveBeenLastCalledWith(null);
  });
});
