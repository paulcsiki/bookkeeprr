import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { handshake } from '@/api/anon-client';

/**
 * The connected server's version from the public handshake (members cannot
 * read the admin updates overview). Undefined until it answers, and offline.
 */
export function useServerVersion(): string | undefined {
  const { state } = useAuth();
  const serverUrl = state.status === 'authenticated' ? state.creds.serverUrl : null;
  const q = useQuery({
    enabled: serverUrl !== null,
    queryKey: ['server-version', serverUrl],
    queryFn: async () => (await handshake(serverUrl!)).server_version,
    staleTime: 10 * 60_000,
    retry: false,
  });
  return q.data;
}
