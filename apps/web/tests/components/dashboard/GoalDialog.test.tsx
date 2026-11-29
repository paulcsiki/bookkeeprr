/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { GoalDialog } from '@/app/(app)/dashboard/GoalDialog';

describe('GoalDialog save', () => {
  it('invalidates the sidebar goals query after a successful PUT', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => ({}) })),
    );
    const client = new QueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <GoalDialog
          open
          onOpenChange={() => {}}
          goals={{ yearlyBooks: 24, weeklyMinutes: null, streakDays: null }}
          progress={{ yearBooksDone: 0, weekMinutesDone: 0, streakDays: 0 }}
          focus={null}
        />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ['reader-goals'] }));
    vi.unstubAllGlobals();
  });
});
