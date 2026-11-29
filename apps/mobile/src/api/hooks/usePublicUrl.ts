import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient, ApiError } from '@/api/client';

const PublicUrlResponse = z.object({
  /** What the admin saved, or null to detect it from the reverse proxy. */
  url: z.string().nullable(),
  /** The address the server actually uses (saved, or detected). */
  effective: z.string(),
});
export type PublicUrlResponse = z.infer<typeof PublicUrlResponse>;

/** The server address agents and links use (Settings > Sign-in > Server address). */
export function usePublicUrl() {
  const { state, signOut } = useAuth();
  return useQuery({
    enabled: state.status === 'authenticated',
    queryKey: ['public-url'],
    queryFn: async () => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      return PublicUrlResponse.parse(await client.get('/api/settings/public-url'));
    },
  });
}

/** Thrown when the server rejects the address (not an http(s) origin). */
export class InvalidPublicUrlError extends Error {}

export function useSavePublicUrl() {
  const { state, signOut } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (url: string | null) => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      try {
        return PublicUrlResponse.parse(await client.put('/api/settings/public-url', { url }));
      } catch (e) {
        if (e instanceof ApiError && e.status === 422) {
          throw new InvalidPublicUrlError(
            'Use an address like https://books.example.com (no path).',
          );
        }
        throw e;
      }
    },
    onSuccess: (data) => qc.setQueryData(['public-url'], data),
  });
}
