/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { ReaderManifest } from '@bookkeeprr/types';
import { FinishedView } from '@/components/reader/FinishedView';
import { finishedStats, readerHref } from '@/components/reader/Reader';

const manifest: ReaderManifest = {
  title: 'Vinland Saga',
  volumeLabel: 'Vol. 9',
  coverUrl: undefined,
  readableKey: 'page:file:1',
  contentType: 'manga',
  reader: 'comics',
  format: 'cbz',
  seriesId: 1,
  pageCount: 212,
  progress: {
    readableKey: 'page:file:1',
    position: 1,
    locator: null,
    finished: true,
    restartedFromFinish: false,
  },
};

const stats = [
  { label: 'Finished', value: 'Today' },
  { label: 'This session', value: '2h 41m' },
  { label: 'Pages', value: '212' },
  { label: 'Pace', value: '79/h' },
];

describe('FinishedView', () => {
  it('renders title, the four stats, Up next and Back to series', () => {
    const onStartOver = vi.fn();
    const onStartNext = vi.fn();
    const onBackToSeries = vi.fn();
    render(
      <FinishedView
        manifest={manifest}
        stats={stats}
        upNext={{ title: 'Vinland Saga, Vol. 10' }}
        onStartOver={onStartOver}
        onStartNext={onStartNext}
        onBackToSeries={onBackToSeries}
      />,
    );
    expect(screen.getByText('Vinland Saga, Vol. 9')).toBeTruthy();
    expect(screen.getByText('2h 41m')).toBeTruthy();
    expect(screen.getByText('212')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Up next/i }));
    expect(onStartNext).toHaveBeenCalledTimes(1);
    // With an Up next card there is no Start over (the card is the way on).
    expect(screen.queryByRole('button', { name: /start over/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /back to series/i }));
    expect(onBackToSeries).toHaveBeenCalledTimes(1);
  });

  it('falls back to Start over when there is no next volume', () => {
    const onStartOver = vi.fn();
    render(
      <FinishedView
        manifest={manifest}
        stats={stats}
        onStartOver={onStartOver}
        onBackToSeries={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /start over/i }));
    expect(onStartOver).toHaveBeenCalledTimes(1);
  });
});

describe('finishedStats / readerHref', () => {
  it('builds per-type stats', () => {
    expect(finishedStats(manifest, 161, '79/h').map((s) => s.label)).toEqual([
      'Finished',
      'This session',
      'Pages',
      'Pace',
    ]);
    const audio = { ...manifest, reader: 'audio' as const, totalSec: 7200, pageCount: undefined };
    const a = finishedStats(audio, 30, '');
    expect(a[1]).toEqual({ label: 'Listened', value: '30m' });
    expect(a[2]).toEqual({ label: 'Length', value: '2h 00m' });
  });

  it('opens the next volume in the right reader', () => {
    expect(readerHref({ volumeId: 4, title: 'Vol. 2', reader: 'comics', fileId: 9 })).toBe(
      '/read/f/9',
    );
    expect(readerHref({ volumeId: 4, title: 'Vol. 2', reader: 'audio', fileId: null })).toBe(
      '/read/v/4',
    );
  });
});
