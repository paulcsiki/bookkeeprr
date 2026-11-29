import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';
import { MeResponse } from '@/api/schemas';

/**
 * The signed-in user's real identity (display name + email), resolved from the
 * bearer token via GET /api/mobile/me. Used for the account header so it shows
 * the actual name and a Gravatar instead of a synthetic URL-derived identity.
 */
export function useMe() {
  const { state, signOut, rememberUserId } = useAuth();
  return useQuery({
    enabled: state.status === 'authenticated',
    queryKey: ['me'],
    queryFn: async () => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const creds = state.creds;
      const client = createApiClient(creds, { onAuthFail: () => signOut() });
      const me = MeResponse.parse(await client.get('/api/mobile/me'));
      // Pin the account to these exact credentials (tags offline progress).
      void rememberUserId(creds.token, me.id);
      return me;
    },
    staleTime: 5 * 60_000,
  });
}
