import type { z } from 'zod';
import { OidcConfigSchema } from '@/server/openapi/schemas/auth';
import { defineSetting } from '../settings';

// Single-sourced in the OpenAPI schema module (also the
// GET/PATCH /api/auth/oidc/config view).
export { OidcConfigSchema };

export type OidcConfig = z.infer<typeof OidcConfigSchema>;

const DEFAULT: OidcConfig = {
  enabled: false,
  issuer: '',
  clientId: '',
  clientSecret: '',
  scopes: ['openid', 'profile', 'email', 'groups'],
  buttonLabel: 'Sign in with SSO',
  usernameClaim: 'preferred_username',
  emailClaim: 'email',
  groupsClaim: 'groups',
  allowedGroups: [],
  adminGroups: [],
  autoCreateUsers: true,
};

export const oidcConfigSetting = defineSetting('oidc-config', OidcConfigSchema, DEFAULT);

export function isOidcConfigured(cfg: OidcConfig): boolean {
  return (
    cfg.enabled && cfg.issuer.length > 0 && cfg.clientId.length > 0 && cfg.clientSecret.length > 0
  );
}

/**
 * Break-glass: `BOOKKEEPRR_ALLOW_LOCAL_LOGIN=1` (or `true`) forces password
 * sign-in back on, so a broken identity provider can never lock the operator
 * out of an SSO-only server.
 */
export function isLocalLoginForcedOn(): boolean {
  const v = (process.env.BOOKKEEPRR_ALLOW_LOCAL_LOGIN ?? '').trim().toLowerCase();
  return v === '1' || v === 'true';
}

/** SSO only, effective value for a given config (see isLocalLoginDisabled). */
export function localLoginDisabledFor(cfg: OidcConfig): boolean {
  return cfg.localLoginDisabled === true && isOidcConfigured(cfg) && !isLocalLoginForcedOn();
}

/**
 * True when password sign-in (POST /api/auth/login and login/totp) is turned
 * off: the `localLoginDisabled` setting is on, OIDC is configured, and the
 * break-glass env var is not set. QR pairing, API keys, mobile bearer tokens
 * and forward-auth are unaffected.
 */
export async function isLocalLoginDisabled(): Promise<boolean> {
  return localLoginDisabledFor(await oidcConfigSetting.get());
}

/** User-facing 403 message for a password sign-in on an SSO-only server. */
export const LOCAL_LOGIN_DISABLED_MESSAGE =
  'Password sign-in is turned off on this server. Use single sign-on.';
