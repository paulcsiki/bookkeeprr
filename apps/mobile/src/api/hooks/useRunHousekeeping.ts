import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';

/** Run the daily housekeeping job now (`POST /api/jobs/run`, admin only). */
export function useRunHousekeeping() {
  const { state, signOut } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      await client.post('/api/jobs/run', { kind: 'housekeeping' });
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['jobs'] }),
  });
}
