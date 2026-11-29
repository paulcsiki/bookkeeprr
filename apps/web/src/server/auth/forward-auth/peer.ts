import ipaddr from 'ipaddr.js';
import { isCidrValid, isIpInCidrList, isPrivateNetworkIp } from './cidr';
import { logger } from '@/server/logger';
import {
  noteUntrustedProxy,
  untrustedProxyWarning,
  type UntrustedProxyWarning,
} from './proxy-warning';
import { readTrustedProxiesSync } from '@/server/db/settings/forward-auth';

/**
 * Internal header carrying the real TCP peer address. The production entry
 * point (apps/web/server-wrapper.mjs) deletes any client-supplied copy and
 * sets it to `socket.remoteAddress` before Next sees the request, so it
 * cannot be forged. Keep the name in sync with the wrapper.
 */
export const PEER_HEADER = 'x-bookkeeprr-peer';

/**
 * Set by the server wrapper in its own process. Without it (a server started
 * as `next start` or plain `node server.js`) PEER_HEADER could come from the
 * client, so it is ignored.
 */
export const PEER_STAMP_ENV = 'BOOKKEEPRR_PEER_STAMPED';

/** Longest IP string kept (an IPv6 address with a zone id fits easily). */
const MAX_IP_LENGTH = 64;

function normalizeIp(raw: string): string | null {
  const v = raw.trim().slice(0, MAX_IP_LENGTH);
  if (v.length === 0 || !ipaddr.isValid(v)) return null;
  try {
    const addr = ipaddr.parse(v);
    if (addr.kind() === 'ipv6' && (addr as ipaddr.IPv6).isIPv4MappedAddress()) {
      return (addr as ipaddr.IPv6).toIPv4Address().toString();
    }
    return addr.toString();
  } catch {
    return null;
  }
}

function forwardedChain(req: Request): string[] {
  const xff = req.headers.get('x-forwarded-for');
  if (xff === null || xff.length === 0) return [];
  return xff
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/**
 * `next dev` does not run through the server wrapper, so there is no peer
 * header. Outside production, BOOKKEEPRR_DEV_PEER_FROM_XFF=1 opts into using
 * the rightmost X-Forwarded-For entry instead (forgeable: development only).
 */
function devPeerFromXff(req: Request): string | null {
  if (process.env.NODE_ENV === 'production') return null;
  const flag = (process.env.BOOKKEEPRR_DEV_PEER_FROM_XFF ?? '').trim().toLowerCase();
  if (!['1', 'true', 'yes', 'on'].includes(flag)) return null;
  const chain = forwardedChain(req);
  const last = chain[chain.length - 1];
  return last === undefined ? null : normalizeIp(last);
}

/**
 * The address of whoever opened the TCP connection to bookkeeprr: your
 * reverse proxy when there is one, otherwise the client itself. Null when
 * the request did not come through the server wrapper (and no dev override
 * applies). Forward-auth trust is decided on this alone.
 */
export function extractPeerIp(req: Request): string | null {
  return stampedPeerIp(req) ?? devPeerFromXff(req);
}

/** The peer the server wrapper stamped, or null (no wrapper, no header). */
function stampedPeerIp(req: Request): string | null {
  if (process.env[PEER_STAMP_ENV] !== '1') return null;
  const v = req.headers.get(PEER_HEADER);
  return v !== null && v.trim().length > 0 ? normalizeIp(v) : null;
}

let warnedEnvValue: string | null = null;

/**
 * BOOKKEEPRR_TRUSTED_PROXIES as CIDRs. A bare address counts as a single host
 * (/32 or /128); an entry that is neither is dropped with a warning (logged
 * once per distinct env value).
 */
function envTrustedProxies(): string[] {
  const raw = process.env.BOOKKEEPRR_TRUSTED_PROXIES ?? '';
  const out: string[] = [];
  const invalid: string[] = [];
  for (const entry of raw.split(',').map((s) => s.trim())) {
    if (entry.length === 0) continue;
    if (isCidrValid(entry)) out.push(entry);
    else if (ipaddr.isValid(entry)) {
      out.push(`${entry}/${ipaddr.parse(entry).kind() === 'ipv6' ? 128 : 32}`);
    } else invalid.push(entry);
  }
  if (invalid.length > 0 && warnedEnvValue !== raw) {
    warnedEnvValue = raw;
    logger()
      .child({ component: 'auth' })
      .warn({ invalid }, 'BOOKKEEPRR_TRUSTED_PROXIES: ignoring entries that are not an IP or CIDR');
  }
  return out;
}

/** The stored trusted-proxy list plus BOOKKEEPRR_TRUSTED_PROXIES. */
export function trustedProxyList(stored?: string[]): string[] {
  return [...(stored ?? readTrustedProxiesSync()), ...envTrustedProxies()];
}

/**
 * The client's IP, used for rate limiting, audit events and session records.
 *
 * - The peer address, unless the peer is a trusted proxy (the forward-auth
 *   "Trusted proxies" list plus BOOKKEEPRR_TRUSTED_PROXIES).
 * - Behind a trusted proxy: the rightmost X-Forwarded-For entry that is not
 *   itself a trusted proxy (anything further left was supplied by the client
 *   and is ignored). With no usable entry, the peer.
 *
 * `trustedProxies` overrides the stored list (tests, callers that already
 * loaded the config).
 */
export function extractClientIp(req: Request, trustedProxies?: string[]): string | null {
  const peer = extractPeerIp(req);
  if (peer === null) return null;
  const trusted = trustedProxyList(trustedProxies);
  if (!isIpInCidrList(peer, trusted)) {
    // A private peer forwarding for someone else: most likely a reverse
    // proxy missing from the trusted list (see proxy-warning.ts). Only a
    // wrapper-stamped peer counts: the dev fallback reads the peer out of
    // X-Forwarded-For itself, which would let the header pick the address.
    if (
      req.headers.has('x-forwarded-for') &&
      isPrivateNetworkIp(peer) &&
      stampedPeerIp(req) === peer
    ) {
      noteUntrustedProxy(peer);
    }
    return peer;
  }
  const chain = forwardedChain(req);
  for (let i = chain.length - 1; i >= 0; i--) {
    const hop = normalizeIp(chain[i]!);
    if (hop === null) return peer;
    if (!isIpInCidrList(hop, trusted)) return hop;
  }
  return peer;
}

/**
 * The untrusted-proxy sighting to show admins (see proxy-warning.ts): the
 * busiest untrusted peer whose address has not been added to the trusted
 * proxies since. `storedTrusted` overrides the stored list (callers that
 * already loaded the config).
 */
export function activeUntrustedProxyWarning(
  storedTrusted?: string[],
): UntrustedProxyWarning | null {
  const trusted = trustedProxyList(storedTrusted);
  return untrustedProxyWarning((ip) => isIpInCidrList(ip, trusted));
}
