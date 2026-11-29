import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';
import { UpdatesOverview } from '@/api/schemas';

/** `enabled: false` skips the request (members cannot read the overview). */
export function useUpdatesSettings({ enabled = true }: { enabled?: boolean } = {}) {
  const { state, signOut } = useAuth();
  return useQuery({
    enabled: enabled && state.status === 'authenticated',
    queryKey: ['updates-overview'],
    queryFn: async () => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      return UpdatesOverview.parse(await client.get('/api/updates'));
    },
  });
}
