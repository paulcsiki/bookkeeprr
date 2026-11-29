'use client';

import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-fetch';

/** The reading goals a user has set (each `null` when unset). */
export type ReadingGoals = {
  yearlyBooks: number | null;
  weeklyMinutes: number | null;
  streakDays: number | null;
};

/** The shape of `GET /api/reader/goals`: the goals plus books finished this year. */
export type ReadingGoalsResponse = ReadingGoals & { yearBooksDone: number };

/** How often the sidebar's "This week" card refreshes its stats and goals. */
export const SIDEBAR_WEEK_REFRESH_MS = 5 * 60 * 1000;

/** Fetch the user's reading goals and yearly finished count for the sidebar card. */
export function useSidebarGoals(): UseQueryResult<ReadingGoalsResponse, Error> {
  return useQuery<ReadingGoalsResponse, Error>({
    queryKey: ['reader-goals'],
    refetchInterval: SIDEBAR_WEEK_REFRESH_MS,
    queryFn: async () => {
      const r = await apiFetch('/api/reader/goals');
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return (await r.json()) as ReadingGoalsResponse;
    },
  });
}
