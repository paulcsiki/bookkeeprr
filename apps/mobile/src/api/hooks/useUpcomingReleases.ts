import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';
import { CalendarResponse } from '@/api/schemas';
import type { CalendarEntry, ContentType } from '@/api/schemas';
import { addDaysUtc, todayUtc, ymd } from '@/lib/calendar';

const COMING_UP_COUNT = 4;

export type UpcomingReleases = {
  /** The soonest release from today on (drives the empty-month banner). */
  next: CalendarEntry | null;
  /** The first few releases from today on (the "Coming up" rail). */
  comingUp: CalendarEntry[];
  /** Every release from today through the next year, soonest first. */
  entries: CalendarEntry[];
};

/**
 * Releases from today through the next year, independent of the month being
 * viewed, optionally narrowed to one content type.
 */
export function useUpcomingReleases(type?: ContentType) {
  const { state, signOut } = useAuth();
  // Today's local date is part of the key so a screen left open across midnight refetches.
  const todayKey = ymd(todayUtc());
  return useQuery({
    enabled: state.status === 'authenticated',
    queryKey: ['calendar', 'upcoming', todayKey],
    // A year-wide window changes slowly; don't refetch on every mount/focus.
    staleTime: 5 * 60_000,
    queryFn: async () => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      const today = todayUtc();
      const raw = await client.get(
        `/api/calendar?from=${ymd(today)}&to=${ymd(addDaysUtc(today, 365))}`,
      );
      const entries = CalendarResponse.parse(raw).entries;
      return [...entries].sort((a, b) => a.date.localeCompare(b.date));
    },
    select: (entries): UpcomingReleases => {
      const filtered = type ? entries.filter((e) => e.contentType === type) : entries;
      return {
        next: filtered[0] ?? null,
        comingUp: filtered.slice(0, COMING_UP_COUNT),
        entries: filtered,
      };
    },
  });
}
