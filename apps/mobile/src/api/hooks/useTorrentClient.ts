import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { ApiError, createApiClient } from '@/api/client';
import {
  TorrentClientConfig,
  TorrentPathResult,
  TorrentSwitchConflict,
  TorrentTestResult,
  type PathMapping,
  type TorrentClientBody,
} from '@/api/schemas';

/** The torrent client settings (`GET /api/settings/torrent-client`, admin only). */
export function useTorrentClient() {
  const { state, signOut } = useAuth();
  return useQuery({
    enabled: state.status === 'authenticated',
    queryKey: ['torrent-client'],
    queryFn: async () => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      return TorrentClientConfig.parse(await client.get('/api/settings/torrent-client'));
    },
  });
}

export type SaveTorrentClientResult =
  | { kind: 'saved'; cleared: number; clearErrors: string[] }
  | { kind: 'conflict'; conflict: TorrentSwitchConflict };

/**
 * Save the torrent client settings (`PUT /api/settings/torrent-client`). A
 * refused client switch (409: torrents still downloading, or leftovers to
 * clear first) resolves as a `conflict` the screen handles; any other failure
 * rejects.
 */
export function useSaveTorrentClient() {
  const { state, signOut } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: TorrentClientBody): Promise<SaveTorrentClientResult> => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      try {
        const res = (await client.put('/api/settings/torrent-client', body)) as {
          cleared?: number;
          clearErrors?: string[];
        } | null;
        return { kind: 'saved', cleared: res?.cleared ?? 0, clearErrors: res?.clearErrors ?? [] };
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) {
          const parsed = TorrentSwitchConflict.safeParse(e.body);
          if (parsed.success) return { kind: 'conflict', conflict: parsed.data };
        }
        throw e;
      }
    },
    onSuccess: (r) => {
      if (r.kind !== 'saved') return;
      void qc.invalidateQueries({ queryKey: ['torrent-client'] });
      // Everything that names or talks to the active client.
      void qc.invalidateQueries({ queryKey: ['downloads'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export type TestTorrentClientVars =
  | {
      kind: 'qbittorrent';
      host: string;
      port: number;
      username: string;
      password: string;
      useHttps: boolean;
    }
  | { kind: 'rtorrent'; url: string; username: string; password: string };

/** Test the submitted (unsaved) connection (`POST /api/torrent-client/test`). */
export function useTestTorrentClient() {
  const { state, signOut } = useAuth();
  return useMutation({
    mutationFn: async (vars: TestTorrentClientVars): Promise<TorrentTestResult> => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      try {
        return TorrentTestResult.parse(await client.post('/api/torrent-client/test', vars));
      } catch (e) {
        // A failed connection is a 502 with `{ ok: false, error }`; a refused
        // request (400) carries `{ error }`. Both are results, not crashes.
        if (e instanceof ApiError) {
          const body = e.body as { error?: unknown } | null;
          if (typeof body?.error === 'string') return { ok: false, error: body.error };
        }
        throw e;
      }
    },
  });
}

/** Map a client path through the mappings (`POST /api/torrent-client/test-path`). */
export function useTestTorrentPath() {
  const { state, signOut } = useAuth();
  return useMutation({
    mutationFn: async (vars: { path: string; pathMappings: PathMapping[] }) => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      return TorrentPathResult.parse(await client.post('/api/torrent-client/test-path', vars));
    },
  });
}
