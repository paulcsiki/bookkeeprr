import { handshake } from '@/api/anon-client';
import { ExchangeError, exchangeCode } from '@/auth/browser-handoff';
import { tooManyAttemptsMessage } from '@/auth/rate-limit';
import type { Credentials } from '@/auth/token-store';
import { serverUrlRefusal } from '@bookkeeprr/logic';
import { TLS_ERROR_TEXT, transportErrorText } from './transport-error';

const TRANSPORT_TIMEOUT_MS = 15_000;

export type PairFailureKind = 'tls' | 'unreachable' | 'expired' | 'rate_limited' | 'unknown';

/** Carries a classified reason so the scanner can pick the right recovery UI. */
export class PairError extends Error {
  readonly kind: PairFailureKind;
  constructor(kind: PairFailureKind, message: string) {
    super(message);
    this.name = 'PairError';
    this.kind = kind;
  }
}

/**
 * Complete a scanned pairing: confirm the server is reachable, then redeem the
 * single-use code for a bearer + refresh pair.
 *
 * The handshake is not strictly required to redeem, but it turns two very
 * different failures ("your phone cannot reach that address" and "that code is
 * stale") into distinguishable messages, and it reuses the self-signed
 * detection the manual server-URL screen already relies on.
 */
export async function pairFromLink(
  serverUrl: string,
  code: string,
  certFingerprint: string | null,
): Promise<Credentials> {
  // Plain http only on the home network (MP-12): refuse before any request.
  const refusal = serverUrlRefusal(serverUrl);
  if (refusal) throw new PairError('unknown', refusal);
  let serverId: string | undefined;
  try {
    serverId = (await handshake(serverUrl)).server_id;
  } catch (e: unknown) {
    // `handshake` runs the response through `HandshakeResponse.parse`, which
    // throws a ZodError when the body doesn't have the expected shape - a
    // live-but-wrong LAN address, or a reverse proxy / forward-auth login page
    // intercepting the route, both answer 200 with something that is not a
    // bookkeeprr handshake. That is not a network failure (the device DID get
    // a response), so it must not fall through to the generic "couldn't
    // reach" message below, which would misdirect the user toward network
    // debugging. Zod errors are not guaranteed to be cleanly `instanceof`-able
    // across module boundaries, so check structurally instead.
    if (e instanceof Error && e.name === 'ZodError') {
      throw new PairError(
        'unreachable',
        `${serverUrl} responded, but it doesn't look like a bookkeeprr server.`,
      );
    }
    let msg = e instanceof Error ? e.message : String(e);
    // RN's fetch hides the native error ("Network request failed"): recover
    // it the same way the address screen's probe does, so a self-signed
    // server gets the certificate sheet instead of "couldn't reach".
    if (!/^Request failed: \d+$/.test(msg) && !TLS_ERROR_TEXT.test(msg)) {
      msg =
        (await transportErrorText(
          `${serverUrl.replace(/\/$/, '')}/api/mobile/handshake`,
          TRANSPORT_TIMEOUT_MS,
        )) ?? msg;
    }
    if (TLS_ERROR_TEXT.test(msg)) {
      throw new PairError('tls', "This server's certificate isn't trusted by your device.");
    }
    // `handshake` (via anon-client's fetchJson) throws `Request failed: <status>`
    // whenever the server answers with a non-2xx status, meaning the phone DID
    // reach it - only the absence of a status means the request never got a
    // response at all. Keep both cases classified as 'unreachable' (they share
    // the same "Try again" affordance downstream), but say something true.
    const statusMatch = /^Request failed: (\d+)$/.exec(msg);
    if (statusMatch) {
      throw new PairError(
        'unreachable',
        `${serverUrl} responded with an error (HTTP ${statusMatch[1]}).`,
      );
    }
    throw new PairError('unreachable', `Couldn't reach ${serverUrl} from this device.`);
  }

  try {
    const creds = await exchangeCode(serverUrl, code, certFingerprint);
    return serverId ? { ...creds, serverId } : creds;
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    // Too many failed codes from this address (429): the code was not looked
    // at, so the same QR works once the wait is over.
    if (e instanceof ExchangeError && e.status === 429) {
      throw new PairError('rate_limited', tooManyAttemptsMessage(e.retryAfterSeconds));
    }
    if ((e instanceof ExchangeError && e.status === 401) || /exchange failed: 401/.test(msg)) {
      throw new PairError(
        'expired',
        'This code expired. Refresh the QR code on your server and scan again.',
      );
    }
    // No answer (connection dropped, or the server stalled past the timeout).
    if (e instanceof ExchangeError && e.status === 0) {
      throw new PairError('unreachable', `${serverUrl} didn't answer. Try again.`);
    }
    // The server refused with its own reason (disabled account, temporary
    // password). The code is spent either way, so classify as unknown (the
    // scanner offers a fresh scan) but say what the server said.
    if (e instanceof ExchangeError && e.serverMessage !== null && e.status !== 500) {
      throw new PairError('unknown', e.serverMessage);
    }
    // consumeExchangeCode deletes the pairing-code row up front, before
    // issuing tokens, so by the time any other failure reaches here the code
    // is already burned. Telling the user to just retry would send them back
    // to the same dead code, so point them at getting a fresh one instead.
    throw new PairError(
      'unknown',
      'Sign-in failed. Refresh the QR code on your server and scan again.',
    );
  }
}
