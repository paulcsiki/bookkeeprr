import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';
import type { ProwlarrConfig } from '@/api/schemas';

export function useSaveProwlarr() {
  const { state, signOut } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    // body.apiKey blank (or the masked '****') tells the server to keep the stored key.
    mutationFn: async (body: ProwlarrConfig) => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      await client.put('/api/settings/prowlarr', body);
    },
    // Returned so the mutation stays pending until the stored config is
    // refetched: callers that reseed their form then compare against the
    // saved values, not the stale cache.
    onSuccess: () => qc.invalidateQueries({ queryKey: ['prowlarr'] }),
  });
}
