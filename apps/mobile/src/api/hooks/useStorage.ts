import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';
import { StorageSettings } from '@/api/schemas/library';

/** `enabled` false skips the admin-only fetch (a member's read-only pages). */
export function useStorage(enabled = true) {
  const { state, signOut } = useAuth();
  return useQuery({
    enabled: enabled && state.status === 'authenticated',
    queryKey: ['storage'],
    queryFn: async () => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      return StorageSettings.parse(await client.get('/api/settings/storage'));
    },
  });
}
