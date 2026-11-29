/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { PersonalWidget, deltaPct } from '@/components/dashboard/widgets/PersonalWidget';
import { ServerWidget } from '@/components/dashboard/widgets/ServerWidget';
import { FormatWidget } from '@/components/dashboard/widgets/FormatWidget';
import { GoalsWidget, yearPaceStatus } from '@/components/dashboard/widgets/GoalsWidget';
import { LeaderboardWidget } from '@/components/dashboard/widgets/LeaderboardWidget';
import { GoalsProvider } from '@/app/(app)/dashboard/GoalsProvider';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const zero = { minutes: 0, units: 0, booksFinished: 0, streakDays: 0 };

describe('PersonalWidget', () => {
  it('renders an aligned strip with solid deltas and the mostly-type chip', () => {
    render(
      <PersonalWidget
        period="week"
        personal={{
          current: { minutes: 120, units: 10, booksFinished: 1, streakDays: 4 },
          previous: { minutes: 60, units: 20, booksFinished: 1, streakDays: 0 },
          distribution: [0, 10, 20, 30, 40, 20, 0],
          trend: Array(12).fill(10),
          favType: 'manga',
        }}
      />,
    );
    expect(screen.getAllByTestId('stat-tile')).toHaveLength(4);
    const deltas = screen.getAllByTestId('delta');
    expect(deltas.map((d) => d.textContent)).toEqual(['100%', '50%', '0%']);
    expect(screen.getAllByText('vs last week')).toHaveLength(3);
    expect(screen.getByText('mostly manga')).toBeTruthy();
  });

  it('empty period overlays the note and a Resume link', () => {
    render(
      <PersonalWidget
        period="month"
        personal={{
          current: zero,
          previous: zero,
          distribution: [],
          trend: Array(12).fill(0),
          favType: null,
        }}
        resume={{ title: 'Vinland Saga', href: '/read/v/1' }}
      />,
    );
    expect(screen.getByText('No reading logged this month')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Resume Vinland Saga/ }).getAttribute('href')).toBe(
      '/read/v/1',
    );
    expect(screen.queryByTestId('delta')).toBeNull();
  });

  it('deltaPct handles an empty prior period', () => {
    expect(deltaPct(5, 0)).toBe(100);
    expect(deltaPct(0, 0)).toBeUndefined();
    expect(deltaPct(50, 100)).toBe(-50);
  });
});

describe('ServerWidget', () => {
  it('shows active readers of the roster', () => {
    render(
      <ServerWidget
        period="week"
        server={{ minutes: 90, booksFinished: 2, units: 30, activeReaders: 2, totalMembers: 3 }}
      />,
    );
    expect(screen.getByText('Server totals')).toBeTruthy();
    expect(screen.getByText('of 3')).toBeTruthy();
    expect(screen.getAllByTestId('stat-delta-row')).toHaveLength(4);
  });
});

describe('FormatWidget', () => {
  it('lists every format largest first with shares', () => {
    render(
      <FormatWidget
        period="week"
        format={{ byType: { manga: 30, ebook: 90 }, totalMinutes: 120 }}
      />,
    );
    expect(screen.getByText('across 2 formats')).toBeTruthy();
    expect(screen.getByText('75%')).toBeTruthy();
    expect(screen.getByText('25%')).toBeTruthy();
    expect(screen.getByTestId('format-bar').children).toHaveLength(2);
  });

  it('the total includes minutes with no content type, shown as Other', () => {
    render(
      <FormatWidget
        period="week"
        format={{ byType: { manga: 30, ebook: 60 }, totalMinutes: 120 }}
      />,
    );
    // ebook 60 / 120, manga 30 / 120, other 30 / 120.
    expect(screen.getByText('50%')).toBeTruthy();
    expect(screen.getAllByText('25%')).toHaveLength(2);
    expect(screen.getByText('Other')).toBeTruthy();
    expect(screen.getByTestId('format-bar').children).toHaveLength(3);
  });

  it('empty period keeps the list at 0%', () => {
    render(<FormatWidget period="year" format={{ byType: {}, totalMinutes: 0 }} />);
    expect(screen.getByText('no sessions')).toBeTruthy();
    expect(screen.getAllByText('0%')).toHaveLength(5);
  });
});

describe('GoalsWidget', () => {
  function wrap(ui: React.ReactNode): void {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <GoalsProvider
          goals={{ yearlyBooks: 24, weeklyMinutes: 120, streakDays: null }}
          progress={{ yearBooksDone: 3, weekMinutesDone: 150, streakDays: 2 }}
        >
          {ui}
        </GoalsProvider>
      </QueryClientProvider>,
    );
  }

  it('renders a status line per goal and the streak footer', () => {
    wrap(
      <GoalsWidget
        goals={{
          goals: { yearlyBooks: 24, weeklyMinutes: 120, streakDays: null },
          yearBooksDone: 3,
          weekMinutesDone: 150,
          streakDays: 2,
        }}
      />,
    );
    expect(screen.getByText('3 / 24')).toBeTruthy();
    expect(screen.getByText('Goal met this week')).toBeTruthy();
    expect(screen.getByText('Current streak 2 days')).toBeTruthy();
  });

  it('yearPaceStatus: on pace, behind, met', () => {
    const mid = new Date(Date.UTC(2026, 6, 2)); // ~day 183 of 365
    expect(yearPaceStatus(12, 24, mid)).toEqual({ tone: 'ok', text: 'On pace · 12 to go' });
    expect(yearPaceStatus(8, 24, mid)).toEqual({ tone: 'warn', text: '4 behind pace · 16 to go' });
    expect(yearPaceStatus(24, 24, mid)).toEqual({ tone: 'ok', text: 'Goal met' });
  });
});

describe('LeaderboardWidget', () => {
  const entry = (userId: number, name: string, value: number) => ({
    userId,
    displayName: name,
    avatarUrl: null,
    role: 'user' as const,
    value,
  });

  it('marks you with a solid YOU tag and links only your own profile', () => {
    const rows = [entry(1, 'Ann', 120), entry(2, 'Bob', 30)];
    render(
      <LeaderboardWidget
        data={{ time: rows, books: rows, streak: rows }}
        period="week"
        currentUserId={2}
        multiMember
      />,
    );
    const you = screen.getByText('YOU');
    expect(you.className).toContain('bg-primary');
    expect(screen.getByRole('link', { name: /Bob/ }).getAttribute('href')).toBe('/profile/2');
    expect(screen.queryByRole('link', { name: /Ann/ })).toBeNull();
    expect(screen.getByText('Ann')).toBeTruthy();
    expect(screen.getByRole('radiogroup', { name: 'Leaderboard metric' })).toBeTruthy();
  });

  it('solo install shows the invite prompt', () => {
    render(
      <LeaderboardWidget
        data={{ time: [], books: [], streak: [] }}
        period="week"
        currentUserId={1}
        multiMember={false}
      />,
    );
    expect(screen.getByText('Just you so far')).toBeTruthy();
  });
});
