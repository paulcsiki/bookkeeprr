/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { DayDetail } from '@/app/(app)/calendar/[date]/DayDetail';
import { EmptyMonthBanner } from '@/app/(app)/calendar/EmptyMonthBanner';
import { MonthGrid } from '@/app/(app)/calendar/MonthGrid';
import { ComingUp } from '@/app/(app)/calendar/ComingUp';
import { entry } from './fixtures';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('DayDetail', () => {
  it('preselects the chip from initialType and filters the list', () => {
    render(
      <DayDetail
        initialType="comic"
        entries={[
          entry({ volumeId: 1, seriesTitle: 'MangaOne' }),
          entry({ volumeId: 2, contentType: 'comic', seriesTitle: 'ComicOne', volumeNumber: 4 }),
        ]}
      />,
    );
    expect(screen.getByText('Comic · 1').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('All · 2').getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByText(/MangaOne/)).toBeNull();
    expect(screen.getAllByText(/ComicOne/).length).toBeGreaterThan(0);
  });
});

describe('EmptyMonthBanner days away', () => {
  it('pins an exact day count', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-14T12:00:00Z'));
    render(
      <EmptyMonthBanner
        monthStart={new Date(Date.UTC(2026, 10, 1))}
        nextRelease={entry({ date: '2026-12-05', volumeNumber: 42 })}
      />,
    );
    expect(screen.getByText(/December 5 - 21 days away/)).toBeTruthy();
  });
});

describe('MonthGrid narrow viewports', () => {
  it('renders dots for a cell with releases', () => {
    render(
      <MonthGrid
        monthIso="2026-11"
        nextRelease={null}
        entries={[entry(), entry({ volumeId: 2 })]}
      />,
    );
    const dots = screen.getAllByTestId('release-dot');
    expect(dots).toHaveLength(2);
    expect(dots[0]!.parentElement!.className).toContain('sm:hidden');
  });
});

describe('EmptyMonthBanner near releases', () => {
  const render0 = (date: string): void => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-14T12:00:00Z'));
    render(
      <EmptyMonthBanner
        monthStart={new Date(Date.UTC(2026, 9, 1))}
        nextRelease={entry({ date, volumeNumber: 42 })}
      />,
    );
  };

  it('says today for a release today', () => {
    render0('2026-11-14');
    expect(screen.getByText(/November 14 - today$/)).toBeTruthy();
  });

  it('says tomorrow for a release tomorrow', () => {
    render0('2026-11-15');
    expect(screen.getByText(/November 15 - tomorrow$/)).toBeTruthy();
  });
});

describe('audiobook releases without a distinct unit label', () => {
  const book = entry({
    contentType: 'audiobook',
    seriesTitle: 'Project Hail Mary',
    volumeNumber: 1,
    volumeTitle: null,
  });

  it('MonthGrid chip and popover do not repeat the title', () => {
    render(<MonthGrid monthIso="2026-11" nextRelease={null} entries={[book]} />);
    expect(screen.getByText('Project Hail Mary')).toBeTruthy();
    expect(screen.queryByText(/Project Hail Mary · Project Hail Mary/)).toBeNull();
    fireEvent.mouseEnter(screen.getByRole('link', { name: /1 release on 2026-11-10/ }));
    const popover = screen.getByTestId('day-hover-popover');
    // Outside the cover's fallback card, the title appears exactly once.
    const titles = within(popover)
      .getAllByText('Project Hail Mary')
      .filter((el) => !el.closest('.cv'));
    expect(titles).toHaveLength(1);
  });

  it('EmptyMonthBanner names the title once', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-14T12:00:00Z'));
    render(<EmptyMonthBanner monthStart={new Date(Date.UTC(2026, 9, 1))} nextRelease={book} />);
    expect(screen.getByText(/^Next release: Project Hail Mary on November 10/)).toBeTruthy();
  });

  it('ComingUp shows only the date under the title', () => {
    render(<ComingUp entries={[book]} />);
    const titles = screen.getAllByText('Project Hail Mary').filter((el) => !el.closest('.cv'));
    expect(titles).toHaveLength(1);
    expect(screen.getByText('November 10')).toBeTruthy();
  });

  it('DayDetail drops the duplicate unit label', () => {
    render(<DayDetail entries={[book]} />);
    expect(screen.queryByText(/· Project Hail Mary/)).toBeNull();
  });

  it('keeps a distinct audiobook volume title', () => {
    render(<ComingUp entries={[{ ...book, volumeTitle: 'Part Two', volumeId: 9 }]} />);
    expect(screen.getByText('Part Two · November 10')).toBeTruthy();
  });
});

describe('MonthGrid hover popover on a faded day', () => {
  it('is not inside any faded element of its cell', () => {
    render(
      <MonthGrid
        monthIso="2026-11"
        nextRelease={null}
        entries={[entry({ date: '2026-12-02', seriesTitle: 'Dec Series' })]}
      />,
    );
    const cell = screen.getByRole('link', { name: /1 release on 2026-12-02/ });
    fireEvent.mouseEnter(cell);
    const popover = screen.getByTestId('day-hover-popover');
    expect(cell.contains(popover)).toBe(true);
    for (
      let el: HTMLElement | null = popover;
      el && el !== cell.parentElement;
      el = el.parentElement
    ) {
      expect(el.className).not.toMatch(/opacity-/);
    }
    // The day content itself is still muted.
    expect(screen.getAllByText(/Dec Series/)[0]!.closest('[class*="opacity-40"]')).not.toBeNull();
  });
});
