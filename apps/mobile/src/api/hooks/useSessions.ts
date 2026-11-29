import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';

export const SESSIONS_KEY = ['auth-sessions'] as const;

export const BrowserSession = z.object({
  id: z.string(),
  createdAt: z.string(),
  lastSeenAt: z.string(),
  userAgent: z.string().nullable(),
  ipAddress: z.string().nullable(),
  current: z.boolean().default(false),
});
export type BrowserSession = z.infer<typeof BrowserSession>;
const SessionsResponse = z.object({ sessions: z.array(BrowserSession) });

/** The browser sessions signed in as you (GET /api/auth/sessions, Bearer ok). */
export function useSessions() {
  const { state, signOut } = useAuth();
  return useQuery({
    enabled: state.status === 'authenticated',
    queryKey: SESSIONS_KEY,
    queryFn: async () => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      return SessionsResponse.parse(await client.get('/api/auth/sessions')).sessions;
    },
  });
}

/** Sign out one or several browser sessions by id (DELETE /api/auth/sessions/:id). */
export function useRevokeSessions() {
  const { state, signOut } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (ids: string[]) => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      for (const id of ids) await client.delete(`/api/auth/sessions/${id}`);
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: SESSIONS_KEY }),
  });
}
