/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  ClampedSynopsis,
  CreditsLine,
  DetailStats,
  GenreChips,
  StatusLine,
  detailStatsFor,
} from '@/app/(app)/discover/detail-parts';

const NO_DASH = /[–—]/;

describe('detailStatsFor', () => {
  it('manga: chapters then volumes', () => {
    const s = detailStatsFor('manga', { totalChapters: 127, totalVolumes: 12 });
    expect(s.map((x) => x.label)).toEqual(['127 chapters', '12 volumes']);
  });
  it('light novel uses chapters then volumes', () => {
    const s = detailStatsFor('light_novel', { totalChapters: 5, totalVolumes: 1 });
    expect(s.map((x) => x.label)).toEqual(['5 chapters', '1 volume']);
  });
  it('comic: issues only', () => {
    const s = detailStatsFor('comic', { totalIssues: 51, totalVolumes: 3 });
    expect(s.map((x) => x.label)).toEqual(['51 issues']);
  });
  it('comic falls back to chapters when issues are null', () => {
    const s = detailStatsFor('comic', { totalIssues: null, totalChapters: 40 });
    expect(s.map((x) => x.label)).toEqual(['40 chapters']);
  });
  it('ebook and audiobook have no stats', () => {
    expect(detailStatsFor('ebook', { totalChapters: 3, totalVolumes: 2 })).toEqual([]);
    expect(detailStatsFor('audiobook', { totalChapters: 3 })).toEqual([]);
  });
  it('skips null values', () => {
    expect(
      detailStatsFor('manga', { totalChapters: null, totalVolumes: 4 }).map((x) => x.label),
    ).toEqual(['4 volumes']);
    expect(detailStatsFor('manga', {})).toEqual([]);
  });
});

describe('DetailStats', () => {
  it('renders nothing when there are no stats', () => {
    const { container } = render(<DetailStats contentType="manga" detail={{}} />);
    expect(container.firstChild).toBeNull();
  });
  it('renders labels', () => {
    render(<DetailStats contentType="manga" detail={{ totalChapters: 127, totalVolumes: 12 }} />);
    expect(screen.getByText('127 chapters')).toBeTruthy();
    expect(screen.getByText('12 volumes')).toBeTruthy();
  });
  it('renders a skeleton while loading', () => {
    const { container } = render(<DetailStats contentType="manga" detail={{}} loading />);
    expect(container.querySelector('.animate-pulse')).not.toBeNull();
  });
});

describe('CreditsLine', () => {
  it('joins staff with roles', () => {
    const { container } = render(
      <CreditsLine
        contentType="manga"
        staff={[
          { name: 'Shin Noah', role: 'Story' },
          { name: 'Raun', role: 'Art' },
        ]}
      />,
    );
    expect(container.textContent).toBe('Shin Noah (Story) - Raun (Art)');
    expect(container.textContent).not.toMatch(NO_DASH);
  });
  it('audiobook: author and narrators', () => {
    const { container } = render(
      <CreditsLine contentType="audiobook" author="Andy Weir" narrators={['Ray Porter']} />,
    );
    expect(container.textContent).toBe('by Andy Weir - narrated by Ray Porter');
  });
  it('falls back to author: plain for manga, by for ebook', () => {
    const a = render(<CreditsLine contentType="manga" author="Oda" />);
    expect(a.container.textContent).toBe('Oda');
    const b = render(<CreditsLine contentType="ebook" author="Weir" />);
    expect(b.container.textContent).toBe('by Weir');
  });
  it('renders nothing with no credits', () => {
    const { container } = render(<CreditsLine contentType="manga" />);
    expect(container.firstChild).toBeNull();
  });
});

describe('StatusLine', () => {
  it('year and status in mono', () => {
    const { container } = render(<StatusLine year={2020} status="releasing" />);
    expect(container.textContent).toBe('2020 - RELEASING');
    expect((container.firstChild as HTMLElement).className).toContain('font-mono');
  });
  it('humanises underscores and handles missing parts', () => {
    expect(render(<StatusLine year={null} status="not_yet_released" />).container.textContent).toBe(
      'NOT YET RELEASED',
    );
    expect(render(<StatusLine year={1999} status={null} />).container.textContent).toBe('1999');
    expect(render(<StatusLine year={null} status={null} />).container.firstChild).toBeNull();
  });
});

describe('GenreChips', () => {
  it('shows 6 chips and a +N overflow', () => {
    const genres = Array.from({ length: 9 }, (_, i) => `G${i + 1}`);
    render(<GenreChips genres={genres} />);
    for (let i = 1; i <= 6; i++) expect(screen.getByText(`G${i}`)).toBeTruthy();
    expect(screen.queryByText('G7')).toBeNull();
    expect(screen.getByText('+3')).toBeTruthy();
  });
  it('no overflow chip at 6 or fewer', () => {
    render(<GenreChips genres={['A', 'B']} />);
    expect(screen.queryByText(/^\+/)).toBeNull();
  });
});

describe('ClampedSynopsis', () => {
  function mockOverflow(overflowing: boolean): void {
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
      configurable: true,
      get: () => (overflowing ? 200 : 50),
    });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
      configurable: true,
      get: () => 100,
    });
  }
  it('shows Read more only on overflow and toggles', () => {
    mockOverflow(true);
    render(<ClampedSynopsis text="A long synopsis." />);
    fireEvent.click(screen.getByText('Read more'));
    expect(screen.getByText('Show less')).toBeTruthy();
    fireEvent.click(screen.getByText('Show less'));
    expect(screen.getByText('Read more')).toBeTruthy();
  });
  it('hides the toggle when it fits', () => {
    mockOverflow(false);
    render(<ClampedSynopsis text="Short." />);
    expect(screen.queryByText('Read more')).toBeNull();
  });
});
