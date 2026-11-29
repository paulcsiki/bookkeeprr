import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';
import { CalendarFeed } from '@/api/schemas';

const KEY = ['calendar', 'feed'] as const;

/**
 * The caller's iCal feed link (GET /api/calendar/feed, Bearer). The server
 * creates the read-only token on first use, so only fetch while the Subscribe
 * sheet is open (`enabled`).
 */
export function useCalendarFeed(enabled: boolean) {
  const { state, signOut } = useAuth();
  return useQuery({
    enabled: enabled && state.status === 'authenticated',
    queryKey: KEY,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      return CalendarFeed.parse(await client.get('/api/calendar/feed'));
    },
  });
}

/** Replace the feed token (POST /api/calendar/feed); the old link stops working. */
export function useRotateCalendarFeed() {
  const { state, signOut } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      return CalendarFeed.parse(await client.post('/api/calendar/feed', {}));
    },
    onSuccess: (feed) => {
      qc.setQueryData(KEY, feed);
    },
  });
}
