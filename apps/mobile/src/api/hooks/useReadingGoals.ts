import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';
import type { ReadingGoals } from '@/api/schemas';

/**
 * Save the caller's reading goals (`PUT /api/reader/goals`, Bearer). A null
 * value clears that goal. The dashboard (every range) and the profile both
 * render goal progress, so both are invalidated on success.
 */
export function useSetReadingGoals() {
  const { state, signOut } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (goals: ReadingGoals) => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      return client.put('/api/reader/goals', goals);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      void qc.invalidateQueries({ queryKey: ['user-profile'] });
    },
  });
}
