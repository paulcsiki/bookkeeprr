/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SidebarWeekCard } from '@/components/shell/SidebarWeekCard';

const stats = {
  days: [],
  totalSeconds: 8040,
  totalUnits: 0,
  streak: 5,
  pacePerHour: null,
  finishedThisWeek: 3,
};

describe('SidebarWeekCard', () => {
  it('shows time read, streak and finished with titles', () => {
    render(<SidebarWeekCard stats={stats} goals={undefined} booksThisYear={undefined} />);
    expect(screen.getByText('2h 14m')).toBeTruthy();
    expect(screen.getByTitle('Time read this week').textContent).toContain('2h 14m');
    expect(screen.getByTitle('Day streak').textContent).toContain('5');
    expect(screen.getByTitle('Finished this week').textContent).toContain('3');
  });

  it('shows the yearly goal row with a progress bar', () => {
    render(
      <SidebarWeekCard
        stats={stats}
        goals={{ yearlyBooks: 52, weeklyMinutes: null, streakDays: null }}
        booksThisYear={10}
      />,
    );
    expect(screen.getByText('10 / 52 books')).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('10');
  });

  it('omits the goal row without a yearly goal', () => {
    render(
      <SidebarWeekCard
        stats={stats}
        goals={{ yearlyBooks: null, weeklyMinutes: 100, streakDays: null }}
        booksThisYear={10}
      />,
    );
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('renders nothing when everything is zero', () => {
    const { container } = render(
      <SidebarWeekCard
        stats={{ ...stats, totalSeconds: 0, streak: 0, finishedThisWeek: 0 }}
        goals={undefined}
        booksThisYear={undefined}
      />,
    );
    expect(container.innerHTML).toBe('');
  });

  it('renders nothing without stats', () => {
    const { container } = render(
      <SidebarWeekCard stats={undefined} goals={undefined} booksThisYear={undefined} />,
    );
    expect(container.innerHTML).toBe('');
  });
});
