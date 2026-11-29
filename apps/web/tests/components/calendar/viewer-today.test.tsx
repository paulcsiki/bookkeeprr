/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const replace = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push: vi.fn(), refresh: vi.fn() }),
}));

import { localToday, todayUtc, ymd } from '@/app/(app)/calendar/lib';
import { MonthGrid } from '@/app/(app)/calendar/MonthGrid';
import { CalendarView } from '@/app/(app)/calendar/CalendarView';
import { entry } from './fixtures';

// 02:00 UTC on Nov 15 is still the evening of Nov 14 in New York.
const NY_EVENING = new Date('2026-11-15T02:00:00Z');
let prevTz: string | undefined;

beforeEach(() => {
  prevTz = process.env.TZ;
  process.env.TZ = 'America/New_York';
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NY_EVENING);
  replace.mockClear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  process.env.TZ = prevTz;
});

describe('localToday', () => {
  it("is the viewer's calendar date, not the UTC one", () => {
    expect(ymd(localToday())).toBe('2026-11-14');
    expect(ymd(todayUtc())).toBe('2026-11-15');
  });
});

describe('MonthGrid today', () => {
  it("highlights the viewer's local date", () => {
    render(<MonthGrid monthIso="2026-11" nextRelease={null} entries={[]} />);
    const label = screen.getByText(/· today/);
    expect(label.textContent).toBe('14 · today');
  });
});

describe('CalendarView', () => {
  it("drops releases before the viewer's today from Coming up", () => {
    render(
      <CalendarView
        entries={[]}
        monthIso="2026-11"
        monthFromUrl
        upcoming={[
          entry({ volumeId: 1, date: '2026-11-13', seriesTitle: 'Yesterday Series' }),
          entry({ volumeId: 2, date: '2026-11-14', seriesTitle: 'Tonight Series' }),
        ]}
      />,
    );
    expect(screen.queryByText('Yesterday Series')).toBeNull();
    expect(screen.getAllByText('Tonight Series').length).toBeGreaterThan(0);
  });

  it("opens the viewer's month when the server defaulted to another one", () => {
    vi.setSystemTime(new Date('2026-12-01T02:00:00Z')); // Nov 30 evening in New York
    render(<CalendarView entries={[]} monthIso="2026-12" monthFromUrl={false} upcoming={[]} />);
    expect(replace).toHaveBeenCalledWith('/calendar?month=2026-11');
  });

  it('keeps a month the URL asked for', () => {
    vi.setSystemTime(new Date('2026-12-01T02:00:00Z'));
    render(<CalendarView entries={[]} monthIso="2026-12" monthFromUrl upcoming={[]} />);
    expect(replace).not.toHaveBeenCalled();
  });
});
