import { useMutation } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient, ApiError } from '@/api/client';
import { ApiKeyTestResult } from '@/api/schemas';

/**
 * Test the server API key: the route checks the key sent as `X-Api-Key`, so
 * the key under test goes in that header. Its 401 ("key mismatch") is the
 * answer about that key, not about this phone's session, so it never signs
 * the phone out (no `onAuthFail`).
 */
export function useTestApiKey() {
  const { state } = useAuth();
  return useMutation({
    mutationFn: async (key: string) => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds);
      // The route returns 401 on a mismatch -> ApiError; map to a parsed result.
      try {
        return ApiKeyTestResult.parse(
          await client.post('/api/settings/api-key/test', {}, { headers: { 'x-api-key': key } }),
        );
      } catch (e) {
        if (e instanceof ApiError) {
          const r = ApiKeyTestResult.safeParse(e.body);
          if (r.success) return r.data;
        }
        throw e;
      }
    },
  });
}
