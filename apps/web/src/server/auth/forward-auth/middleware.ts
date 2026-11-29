import { createHash, timingSafeEqual } from 'node:crypto';
import {
  forwardAuthConfigSetting,
  hasForwardAuthSecret,
  isForwardAuthConfigured,
  type ForwardAuthConfig,
} from '@/server/db/settings/forward-auth';
import { isIpInCidrList } from './cidr';
import { extractPeerIp, extractClientIp } from './peer';
import { findOrProvisionForwardAuthUser, type ForwardAuthAttempt } from './provision';

export type { ForwardAuthAttempt };

function digest(v: string): Buffer {
  return createHash('sha256').update(v, 'utf8').digest();
}

/**
 * True when no shared secret is configured, or the request carries it.
 * Constant-time over fixed-length digests, so the comparison leaks neither
 * the value nor its length.
 */
export function forwardAuthSecretMatches(req: Request, cfg: ForwardAuthConfig): boolean {
  if (!hasForwardAuthSecret(cfg)) return true;
  const sent = req.headers.get(cfg.secretHeaderName);
  if (sent === null) return false;
  return timingSafeEqual(digest(sent), digest(cfg.secretValue));
}

/**
 * Identity headers are trusted only when the TCP peer (stamped by the server
 * wrapper, never X-Forwarded-For) is in `trustedProxies` and, when
 * configured, the shared-secret header matches.
 */
export async function tryForwardAuth(req: Request): Promise<ForwardAuthAttempt> {
  const cfg = await forwardAuthConfigSetting.get();
  if (!isForwardAuthConfigured(cfg)) return { kind: 'not_applicable' };

  const peerIp = extractPeerIp(req);
  if (peerIp === null || !isIpInCidrList(peerIp, cfg.trustedProxies)) {
    return { kind: 'not_applicable' };
  }
  if (!forwardAuthSecretMatches(req, cfg)) return { kind: 'not_applicable' };

  const username = req.headers.get(cfg.userHeader);
  if (username === null || username.length === 0) {
    return { kind: 'not_applicable' };
  }

  const email = req.headers.get(cfg.emailHeader);
  const groupsHeader = req.headers.get(cfg.groupsHeader);
  const groups =
    groupsHeader === null
      ? []
      : groupsHeader
          .split(',')
          .map((g) => g.trim())
          .filter((g) => g.length > 0);

  return findOrProvisionForwardAuthUser({
    username,
    email,
    groups,
    policy: {
      allowedGroups: cfg.allowedGroups,
      adminGroups: cfg.adminGroups,
      autoCreateUsers: cfg.autoCreateUsers,
    },
    peerIp,
    clientIp: extractClientIp(req, cfg.trustedProxies),
    userAgent: req.headers.get('user-agent'),
  });
}
