import { useMutation } from '@tanstack/react-query';
import { z } from 'zod';
import { useAuth } from '@/auth/AuthContext';
import { ApiError, createApiClient, isSignedOut401, notRenewedMessage } from '@/api/client';
import { useOnlineGate } from '@/features/system/online';
import { toast } from '@/state/toastStore';

const PairCodeResponse = z.object({ code: z.string().min(1), expires_at: z.string() });

/** A minted pairing code. `code` is a full-account sign-in credential: never log it. */
export interface PairCode {
  code: string;
  expiresAtMs: number;
}

export interface MintCallbacks {
  onSuccess?: (pairing: PairCode) => void;
  onError?: (err: Error) => void;
}

/**
 * Mint a single-use pairing code (`POST /api/mobile/pair-code`). Pass the code
 * being replaced so the server revokes it. Online-gated: offline it toasts
 * "Unavailable offline" and does nothing. Errors toast a message that never
 * includes the code; 401 signs out through the client, 403 does not.
 */
export function usePairCode() {
  const { state, signOut } = useAuth();
  const { gate } = useOnlineGate();
  const m = useMutation<PairCode, Error, string | null>({
    mutationFn: async (replaces) => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      const raw = await client.post<unknown>(
        '/api/mobile/pair-code',
        replaces === null ? {} : { replaces },
      );
      const parsed = PairCodeResponse.parse(raw);
      const expiresAtMs = Date.parse(parsed.expires_at);
      if (Number.isNaN(expiresAtMs)) throw new Error('bad expiry');
      return { code: parsed.code, expiresAtMs };
    },
    onError: (err) => {
      // A 401 already signed us out; the redirect is the feedback. A renewal
      // that failed for now is still signed in: say why.
      if (isSignedOut401(err)) return;
      const why = notRenewedMessage(err);
      toast({
        message:
          err instanceof ApiError && err.status === 403
            ? "You don't have permission to sign in other devices"
            : 'Could not create a sign-in code',
        ...(why ? { sub: why } : {}),
        tone: 'err',
      });
    },
  });
  // The callbacks ride the mutateAsync promise, not per-call mutate callbacks:
  // TanStack Query skips those once the screen unmounts, and a code minted
  // after the user went Back must still reach the caller so it can be revoked.
  // Callers guard their own state (refs) for the unmounted case.
  const mint = gate((replaces: string | null, callbacks: MintCallbacks = {}) => {
    m.mutateAsync(replaces).then(
      (pairing) => callbacks.onSuccess?.(pairing),
      (err: Error) => callbacks.onError?.(err),
    );
  });
  return { mint, isPending: m.isPending };
}
