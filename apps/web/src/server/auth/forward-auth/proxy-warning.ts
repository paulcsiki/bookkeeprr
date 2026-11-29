import { untrustedProxyLogMessage } from '@bookkeeprr/logic';
import { logger } from '@/server/logger';

/**
 * "Your reverse proxy is not trusted" detection.
 *
 * A request whose TCP peer is a private address and that carries
 * X-Forwarded-For, while that peer is not a trusted proxy, most likely came
 * through a reverse proxy missing from the trusted list. Every client then
 * shares the proxy's IP for rate limiting, audit and sessions. The fix is
 * BOOKKEEPRR_TRUSTED_PROXIES (client IP only); see untrustedProxyAdvice in
 * @bookkeeprr/logic for the copy admins see.
 *
 * The reported address is always the TCP peer (as stamped by the server
 * wrapper), never anything from X-Forwarded-For. Any device on the network
 * can send that header, so the first sighting is not trusted to be the
 * proxy: sightings are counted per peer and the busiest one is reported (a
 * real proxy forwards everyone's traffic). Each peer is logged once.
 */

export type UntrustedProxyWarning = { peerIp: string; detectedAt: string };

type Sighting = { count: number; detectedAt: string };

/** Peers tracked at most; past it the quietest is dropped. */
const MAX_PEERS = 64;

const sightings = new Map<string, Sighting>();

export function noteUntrustedProxy(peerIp: string): void {
  const seen = sightings.get(peerIp);
  if (seen !== undefined) {
    seen.count += 1;
    return;
  }
  if (sightings.size >= MAX_PEERS) {
    let quietest: string | null = null;
    let min = Infinity;
    for (const [ip, s] of sightings) {
      if (s.count < min) {
        min = s.count;
        quietest = ip;
      }
    }
    if (quietest !== null) sightings.delete(quietest);
  }
  sightings.set(peerIp, { count: 1, detectedAt: new Date().toISOString() });
  try {
    logger()
      .child({ component: 'auth' })
      .warn({ event: 'untrusted_proxy', peerIp }, untrustedProxyLogMessage(peerIp));
  } catch {
    // Logging must never break request handling.
  }
}

/**
 * The busiest untrusted peer since the server started (ties: the earliest),
 * skipping any `ignore` says is trusted by now; null when none.
 */
export function untrustedProxyWarning(
  ignore: (peerIp: string) => boolean = () => false,
): UntrustedProxyWarning | null {
  let best: [string, Sighting] | null = null;
  for (const entry of sightings) {
    if (ignore(entry[0])) continue;
    if (best === null || entry[1].count > best[1].count) best = entry;
  }
  return best === null ? null : { peerIp: best[0], detectedAt: best[1].detectedAt };
}

/** Forget the sightings (tests). */
export function resetUntrustedProxyWarning(): void {
  sightings.clear();
}
