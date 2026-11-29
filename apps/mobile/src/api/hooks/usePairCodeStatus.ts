import { useCallback, useEffect, useRef } from 'react';
import { z } from 'zod';
import { PAIR_STATUS_POLL_MS } from '@bookkeeprr/logic';
import { useAuth } from '@/auth/AuthContext';
import { ApiError, createApiClient } from '@/api/client';
import { isOnlineNow } from '@/state/connectivityStore';

/** `POST /api/mobile/pair-code/status`. Unknown values parse as `pending`. */
export const PairStatusReply = z.object({
  status: z.enum(['pending', 'scanned', 'done', 'failed', 'expired']).catch('pending'),
  device: z.string().nullable().optional().catch(null),
  reason: z.string().nullable().optional().catch(null),
});
export type PairStatusReply = z.infer<typeof PairStatusReply>;

/**
 * Follow a pairing code: while `active`, POST its status every 2 s and hand
 * each answer for that code to `onStatus` (a late answer for a code that is no
 * longer current is dropped by the caller, which gets the code back). Network
 * errors keep polling; a 404 (a server without the status route) stops it for
 * good and calls `onUnsupported`, so the screen keeps its countdown only. A
 * 401 signs out through the client; a 403 does not. Never log the code.
 */
export function usePairCodeStatus({
  code,
  active,
  onStatus,
  onUnsupported,
}: {
  code: string | null;
  active: boolean;
  onStatus: (code: string, reply: PairStatusReply) => void;
  onUnsupported?: () => void;
}) {
  const { state, signOut } = useAuth();
  const creds = state.status === 'authenticated' ? state.creds : null;
  const onStatusRef = useRef(onStatus);
  const onUnsupportedRef = useRef(onUnsupported);
  useEffect(() => {
    onStatusRef.current = onStatus;
    onUnsupportedRef.current = onUnsupported;
  });
  const unsupported = useRef(false);

  useEffect(() => {
    if (!active || code === null || creds === null || unsupported.current) return;
    const client = createApiClient(creds, { onAuthFail: () => void signOut() });
    let live = true;
    let inFlight = false;
    const poll = async () => {
      if (inFlight || !isOnlineNow()) return;
      inFlight = true;
      try {
        const raw = await client.post<unknown>('/api/mobile/pair-code/status', { code });
        const parsed = PairStatusReply.safeParse(raw);
        if (live && parsed.success) onStatusRef.current(code, parsed.data);
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          unsupported.current = true;
          live = false;
          clearInterval(id);
          onUnsupportedRef.current?.();
        }
        // Anything else: keep waiting (the countdown still runs).
      } finally {
        inFlight = false;
      }
    };
    const id = setInterval(() => void poll(), PAIR_STATUS_POLL_MS);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [active, code, creds, signOut]);
}

/**
 * Revoke a still-unredeemed pairing code (`POST /api/mobile/pair-code/revoke`),
 * best effort: the server always answers 200, an older server 404s, and
 * offline nothing is sent (the code then expires on its own).
 */
export function useRevokePairCode() {
  const { state, signOut } = useAuth();
  const creds = state.status === 'authenticated' ? state.creds : null;
  return useCallback(
    (code: string) => {
      if (creds === null || !isOnlineNow()) return;
      const client = createApiClient(creds, { onAuthFail: () => void signOut() });
      client.post('/api/mobile/pair-code/revoke', { code }).catch(() => undefined);
    },
    [creds, signOut],
  );
}
