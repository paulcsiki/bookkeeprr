/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { Heatmap } from '@/components/dashboard/Heatmap';
import { GoalDialog } from '@/app/(app)/dashboard/GoalDialog';

afterEach(cleanup);

// --color-elevated is nearly the card colour in light mode; empty cells and
// unfilled tracks sit on cards, so they use --color-muted (visible in both).
describe('empty heatmap cells and goal tracks', () => {
  it('empty heatmap cells use the muted token, not elevated', () => {
    const { container } = render(<Heatmap days={[]} weeks={1} />);
    const styles = [...container.querySelectorAll('div[style]')]
      .map((el) => el.getAttribute('style') ?? '')
      .filter((s) => s.includes('width: 12px'));
    expect(styles.length).toBeGreaterThan(0);
    expect(styles.some((s) => s.includes('var(--color-muted)'))).toBe(true);
    expect(styles.some((s) => s.includes('--color-elevated'))).toBe(false);
  });

  it('goal slider tracks and off toggles use the muted token, not elevated', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <GoalDialog
          open
          onOpenChange={() => {}}
          goals={{ yearlyBooks: 24, weeklyMinutes: null, streakDays: null }}
          progress={{ yearBooksDone: 0, weekMinutesDone: 0, streakDays: 0 }}
          focus={null}
        />
      </QueryClientProvider>,
    );
    const sliders = [...document.querySelectorAll('input.goal-slider')];
    expect(sliders.length).toBeGreaterThan(0);
    const offToggles = screen
      .getAllByRole('button')
      .filter((b) => b.getAttribute('aria-pressed') === 'false');
    expect(offToggles.length).toBeGreaterThan(0);
    for (const el of [...sliders, ...offToggles]) {
      const style = el.getAttribute('style') ?? '';
      expect(style).toContain('var(--color-muted)');
      expect(style).not.toContain('--color-elevated');
    }
  });
});
