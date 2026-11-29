/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { DashboardSummary } from '@/app/(app)/dashboard/DashboardSummary';

const zero = { minutes: 0, units: 0, booksFinished: 0, streakDays: 0 };
const personal = (current = zero) => ({
  current,
  previous: zero,
  distribution: [],
  trend: [],
  favType: null,
});

describe('DashboardSummary', () => {
  it('welcomes a brand-new install', () => {
    render(
      <DashboardSummary
        period="week"
        data={{ releases: [], continueItems: [], recent: [], personal: personal() }}
      />,
    );
    expect(screen.getByText(/Welcome to bookkeeprr/)).toBeTruthy();
  });

  it('joins the soon release, time read and streak', () => {
    render(
      <DashboardSummary
        period="week"
        data={{
          releases: [
            {
              seriesId: 1,
              volumeId: 1,
              title: 'Frieren',
              contentType: 'manga',
              coverUrl: null,
              date: '2026-11-21',
              whenLabel: 'Tomorrow',
              detail: 'Vol. 14',
              soon: true,
            },
          ],
          continueItems: [],
          recent: [],
          personal: personal({ minutes: 150, units: 0, booksFinished: 0, streakDays: 5 }),
        }}
      />,
    );
    expect(screen.getByTestId('dashboard-summary').textContent).toBe(
      'Frieren Vol. 14 lands tomorrow/2h 30m read this week/5-day streak',
    );
  });

  it('points at the waiting title when nothing was read', () => {
    render(
      <DashboardSummary
        period="month"
        data={{
          releases: [],
          continueItems: [
            {
              readableKey: 'k',
              title: 'Dune',
              contentType: 'ebook',
              coverUrl: null,
              pct: 10,
              seriesId: 1,
              readerHref: null,
              positionLabel: 'Part 2',
            },
          ],
          recent: [],
          personal: personal(),
        }}
      />,
    );
    expect(screen.getByTestId('dashboard-summary').textContent).toBe(
      'Nothing read this month yet. Dune is waiting at Part 2',
    );
  });
});
