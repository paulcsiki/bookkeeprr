/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { EmptyMonthBanner } from '@/app/(app)/calendar/EmptyMonthBanner';
import { FilterChips } from '@/app/(app)/calendar/FilterChips';
import { ComingUp } from '@/app/(app)/calendar/ComingUp';
import { MonthGrid } from '@/app/(app)/calendar/MonthGrid';
import { entry } from './fixtures';

afterEach(cleanup);

describe('EmptyMonthBanner', () => {
  it('shows the next release and a jump link', () => {
    render(
      <EmptyMonthBanner
        monthStart={new Date(Date.UTC(2026, 10, 1))}
        nextRelease={entry({ date: '2026-12-05', seriesTitle: 'Berserk', volumeNumber: 42 })}
      />,
    );
    expect(screen.getByText('No releases scheduled in November.')).toBeTruthy();
    expect(
      screen.getByText(/Next release: Berserk Vol\. 42 on December 5 - \d+ days away/),
    ).toBeTruthy();
    const link = screen.getByRole('link', { name: /Jump to December/ });
    expect(link.getAttribute('href')).toContain('month=2026-12');
  });

  it('carries type into the jump link', () => {
    render(
      <EmptyMonthBanner
        monthStart={new Date(Date.UTC(2026, 10, 1))}
        type="comic"
        nextRelease={entry({ date: '2026-12-05', contentType: 'comic' })}
      />,
    );
    expect(screen.getByRole('link', { name: /Jump to December/ }).getAttribute('href')).toContain(
      'type=comic',
    );
  });

  it('falls back to Discover without a next release', () => {
    render(<EmptyMonthBanner monthStart={new Date(Date.UTC(2026, 10, 1))} nextRelease={null} />);
    const link = screen.getByRole('link', { name: /Find series on Discover/ });
    expect(link.getAttribute('href')).toBe('/discover');
  });

  it('explains where a filtered content type gets its dates', () => {
    render(
      <EmptyMonthBanner
        monthStart={new Date(Date.UTC(2026, 10, 1))}
        nextRelease={null}
        type="comic"
      />,
    );
    expect(screen.getByText(/ComicVine on-sale date/)).toBeTruthy();
  });
});

describe('FilterChips', () => {
  const counts = { manga: 2, comic: 1 } as const;

  it('shows counts and hides zero-count types', () => {
    render(<FilterChips counts={counts} total={3} selected="all" onSelect={() => {}} />);
    expect(screen.getByText('All · 3')).toBeTruthy();
    expect(screen.getByText('Manga · 2')).toBeTruthy();
    expect(screen.getByText('Comic · 1')).toBeTruthy();
    expect(screen.queryByText(/eBook/)).toBeNull();
  });

  it('keeps a selected type with zero entries and shows 0', () => {
    render(<FilterChips counts={counts} total={3} selected="ebook" onSelect={() => {}} />);
    expect(screen.getByText('eBook · 0')).toBeTruthy();
  });

  it('active chip uses solid tokens, never alpha', () => {
    render(<FilterChips counts={counts} total={3} selected="comic" onSelect={() => {}} />);
    const chip = screen.getByText('Comic · 1');
    expect(chip.className).toContain('text-primary');
    expect(chip.className).not.toContain('/10');
  });
});

describe('MonthGrid', () => {
  // November 2026 grid starts Sun Nov 1 and ends Sat Dec 12.
  const base = { monthIso: '2026-11', nextRelease: null } as const;

  it('renders out-of-month releases muted with their chip', () => {
    render(
      <MonthGrid {...base} entries={[entry({ date: '2026-12-02', seriesTitle: 'Dec Series' })]} />,
    );
    const chip = screen.getAllByText(/Dec Series/)[0]!;
    expect(chip.closest('[class*="opacity-40"]')).not.toBeNull();
  });

  it('labels chapter entries and draws unmonitored series muted', () => {
    render(
      <MonthGrid
        {...base}
        entries={[
          entry({
            date: '2026-11-10',
            seriesTitle: 'Saga',
            contentType: 'comic',
            kind: 'chapter',
            chapterId: 9,
            chapterNumber: '52',
            volumeId: null,
            volumeNumber: null,
          }),
          entry({ date: '2026-11-11', seriesTitle: 'Quiet', monitoring: 'none', volumeId: 2 }),
        ]}
      />,
    );
    expect(screen.getAllByText(/Saga · #52/).length).toBeGreaterThan(0);
    const quiet = screen.getAllByText(/Quiet/)[0]!;
    expect(quiet.closest('[data-unmonitored]')).not.toBeNull();
  });

  it('draws pre-floor entries of a Future only series muted with an explanatory title', () => {
    render(
      <MonthGrid
        {...base}
        entries={[
          entry({
            date: '2026-11-11',
            seriesTitle: 'Early',
            monitoring: 'future',
            futureFloor: 5,
            preFloor: true,
            volumeId: 2,
          }),
          entry({
            date: '2026-11-12',
            seriesTitle: 'Later',
            monitoring: 'future',
            futureFloor: 5,
            preFloor: false,
            volumeId: 3,
          }),
        ]}
      />,
    );
    const early = screen.getAllByText(/Early/)[0]!;
    expect(early.closest('[data-unmonitored]')).not.toBeNull();
    expect(early.closest('[title="Before the Future only start"]')).not.toBeNull();
    const later = screen.getAllByText(/Later/)[0]!;
    expect(later.closest('[data-unmonitored]')).toBeNull();
  });

  it('labels comic releases with the issue number', () => {
    render(
      <MonthGrid
        {...base}
        entries={[entry({ contentType: 'comic', volumeNumber: 51, seriesTitle: 'Saga' })]}
      />,
    );
    expect(screen.getAllByText(/#51/).length).toBeGreaterThan(0);
  });

  it('type=comic hides manga entries', () => {
    render(
      <MonthGrid
        {...base}
        type="comic"
        entries={[
          entry({ volumeId: 1, seriesTitle: 'MangaOne' }),
          entry({ volumeId: 2, contentType: 'comic', seriesTitle: 'ComicOne', volumeNumber: 4 }),
        ]}
      />,
    );
    expect(screen.queryByText(/MangaOne/)).toBeNull();
    expect(screen.getAllByText(/ComicOne/).length).toBeGreaterThan(0);
  });

  it('day links carry the type filter', () => {
    render(
      <MonthGrid
        {...base}
        type="comic"
        entries={[entry({ contentType: 'comic', volumeNumber: 4, seriesTitle: 'ComicOne' })]}
      />,
    );
    const link = screen.getByRole('link', { name: /1 release on 2026-11-10/ });
    expect(link.getAttribute('href')).toBe('/calendar/2026-11-10?type=comic');
  });
});

describe('ComingUp', () => {
  it('renders cards with type pills linking to the series', () => {
    const entries = [1, 2, 3, 4].map((i) =>
      entry({ volumeId: i, seriesId: 100 + i, seriesTitle: `Series ${i}`, date: `2026-11-1${i}` }),
    );
    render(<ComingUp entries={entries} />);
    const cards = screen.getAllByTestId('coming-up-card');
    expect(cards).toHaveLength(4);
    expect(cards[0]!.getAttribute('href')).toBe('/library/101');
    expect(within(cards[0]!).getAllByText('Manga').length).toBeGreaterThan(0);
  });

  it('is hidden when empty', () => {
    const { container } = render(<ComingUp entries={[]} />);
    expect(container.firstChild).toBeNull();
  });
});
