/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('@/server/db/calendar', () => ({ listCalendarEntries: vi.fn(async () => []) }));

import CalendarPage from '@/app/(app)/calendar/page';

describe('CalendarPage', () => {
  it('uses the library-wide subtitle', async () => {
    const ui = await CalendarPage({ searchParams: Promise.resolve({}) });
    render(ui);
    expect(screen.getByText('Upcoming releases across your library.')).toBeTruthy();
  });
});
