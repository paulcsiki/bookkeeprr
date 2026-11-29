/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('@/app/(app)/library/[id]/HydrationIndicator', () => ({ HydrationIndicator: () => null }));

import { SeriesHero, type SeriesHeroProps } from '@/app/(app)/library/[id]/SeriesHero';
import { buildVolumeTiles, holdings } from '@/app/(app)/library/[id]/view-model';
import type { LibraryFileRow, VolumeRow } from '@/server/db/schema';

const vol = (n: number): VolumeRow =>
  ({
    id: n,
    seriesId: 7,
    number: n,
    title: null,
    releaseDate: null,
    metadataJson: '{}',
  }) as VolumeRow;
const file = (n: number): LibraryFileRow =>
  ({
    id: 100 + n,
    seriesId: 7,
    volumeId: n,
    chapterId: null,
    path: `/m/${n}.cbz`,
  }) as LibraryFileRow;

function realHoldings(owned: number, total: number) {
  const volumes = Array.from({ length: total }, (_, i) => vol(i + 1));
  const files = Array.from({ length: owned }, (_, i) => file(i + 1));
  return holdings({
    contentType: 'manga',
    granularity: 'volume',
    single: false,
    files,
    tiles: buildVolumeTiles({ contentType: 'manga', volumes, files }),
    chapters: [],
  });
}

const props: SeriesHeroProps = {
  seriesId: 7,
  contentType: 'manga',
  title: 'Berserk',
  altTitles: null,
  byline: null,
  coverSrc: null,
  status: 'releasing',
  monitoring: 'all',
  kind: 'Series',
  holdings: { owned: 1, total: 5, noun: 'volumes', missing: 4, ownedNone: false } as never,
  format: null,
  size: null,
  cta: null,
  more: [],
  onFindMissing: () => {},
  onSearchAll: () => {},
};

describe('SeriesHero holdings chip', () => {
  it('reads "{owned} of {total} {noun}" with the real holdings() noun', () => {
    render(<SeriesHero {...props} holdings={realHoldings(3, 10)} inFlight={0} />);
    const chip = screen.getByText('3 of 10').parentElement!;
    expect(chip.textContent).toBe('3 of 10 volumes on disk');
  });
});

describe('SeriesHero in-flight link', () => {
  it('shows "2 downloading · View in Activity" linking to /activity?series=7', () => {
    render(<SeriesHero {...props} inFlight={2} />);
    const a = screen.getByRole('link', { name: '2 downloading · View in Activity' });
    expect(a.getAttribute('href')).toBe('/activity?series=7');
  });

  it('hides the link when inFlight is 0', () => {
    render(<SeriesHero {...props} inFlight={0} />);
    expect(screen.queryByText(/View in Activity/)).toBeNull();
  });
});

describe('SeriesHero kind line', () => {
  it('shouts a series kind label', () => {
    render(<SeriesHero {...props} kind="19 volumes" inFlight={0} />);
    expect(screen.getByText('19 volumes').className).toContain('uppercase');
  });

  it("states a single item's fact in normal case", () => {
    render(<SeriesHero {...props} kind="16h 10m" kindIsFact inFlight={0} />);
    expect(screen.getByText('16h 10m').className).not.toContain('uppercase');
  });
});
