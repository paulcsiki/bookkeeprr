import { z } from 'zod';

export const ForwardAuthConfig = z.object({
  enabled: z.boolean(),
  trustedProxies: z.array(z.string()),
  userHeader: z.string(),
  emailHeader: z.string(),
  groupsHeader: z.string(),
  autoCreateUsers: z.boolean(),
  allowedGroups: z.array(z.string()),
  adminGroups: z.array(z.string()),
  // Optional shared-secret header. The server masks the value ("••••••••").
  secretHeaderName: z.string().optional(),
  secretValue: z.string().optional(),
});
export type ForwardAuthConfig = z.infer<typeof ForwardAuthConfig>;

export const ForwardAuthConfigResponse = z.object({
  config: ForwardAuthConfig,
  // GET only: a private address sent X-Forwarded-For without being a trusted
  // proxy (a reverse proxy missing from the list). Older servers omit it.
  proxyWarning: z.object({ peerIp: z.string(), detectedAt: z.string() }).nullable().optional(),
});
export type ForwardAuthConfigResponse = z.infer<typeof ForwardAuthConfigResponse>;

export const ForwardAuthValidateResult = z.object({
  ready: z.boolean(),
  peerIp: z.string().nullable(),
  clientIp: z.string().nullable(),
  peerInTrustedProxies: z.boolean(),
  userHeaderName: z.string(),
  userHeaderPresent: z.boolean(),
  userHeaderValue: z.string().nullable(),
  secretHeaderRequired: z.boolean().optional(),
  secretHeaderMatches: z.boolean().optional(),
});
export type ForwardAuthValidateResult = z.infer<typeof ForwardAuthValidateResult>;

/** What the server returns in place of a stored shared secret. */
export const FORWARD_AUTH_SECRET_MASK = '••••••••';
