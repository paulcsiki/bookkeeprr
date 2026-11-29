import { useMutation } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';

/**
 * Admin "Unlock sign-in": clears the server's sign-in lockout for one
 * account (POST /api/users/{id}/unlock-sign-in). Nothing cached changes, so
 * there is no query to invalidate. Resolves to whether it was locked.
 */
export function useUnlockUserSignIn() {
  const { state, signOut } = useAuth();
  return useMutation({
    mutationFn: async (id: number): Promise<{ wasLocked: boolean }> => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      const res = await client.post<{ wasLocked?: boolean }>(`/api/users/${id}/unlock-sign-in`, {});
      return { wasLocked: res?.wasLocked === true };
    },
  });
}
