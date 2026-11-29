import { z } from 'zod';

// ─────────────────────────────────────────────────────────────────────────────
// Auth family — request schemas are the single source of truth, used BOTH for
// runtime validation in the route handlers (app/api/auth/**) and for the
// generated OpenAPI spec. OidcConfigSchema / ForwardAuthConfigSchema are also
// the persistence schemas: src/server/db/settings/{oidc,forward-auth}.ts
// re-import them from here.
//
// Auth-mode reality (verified against the handlers, 2026-06):
// - The proxy (src/proxy.ts) exempts ALL of /api/auth/* from the middleware
//   gate; each handler self-gates.
// - me, me/profile, me/notifications read the session COOKIE directly —
//   bearer tokens / X-Api-Key do not work.
// - change-password and logout/all take the session cookie or a mobile bearer
//   token; a personal API key or AI agent gets 403.
// - me/api-keys and me/totp* run the full auth stack (cookie, bearer, personal
//   API key, forward-auth) but reject the X-Api-Key "system" actor.
// - Error envelope: this family predates the `{ error }` envelope — nearly all
//   errors are `{ message }` (MessageResponse).
// ─────────────────────────────────────────────────────────────────────────────

/** `{ ok: true }` — bare success acknowledgement used across the family. */
export const AuthOkResponse = z.object({ ok: z.literal(true) });

/**
 * POST /api/auth/logout/all. A mobile Bearer caller also gets a fresh
 * `knownDeviceToken` (the old one died with every other credential), so the
 * phone that asked stays a known device for its next sign-in. A browser gets
 * its known-device cookie instead and no token in the body.
 */
export const LogoutAllResponse = z.object({
  ok: z.literal(true),
  knownDeviceToken: z.string().optional(),
});

// ─── Login / first admin ─────────────────────────────────────────────────────

/** Longest username any sign-in route accepts (an email address fits). */
export const MAX_USERNAME_LENGTH = 320;

/** A sign-in username: trimmed, non-empty, capped at MAX_USERNAME_LENGTH. */
const SignInUsername = () => z.string().trim().min(1).max(MAX_USERNAME_LENGTH);

/** Longest password any route accepts: refused (400) before argon2 runs, so a
 *  huge body cannot burn memory/CPU in the hasher. */
export const MAX_PASSWORD_LENGTH = 1024;

/** A password field, capped at MAX_PASSWORD_LENGTH. */
const PasswordString = () =>
  z.string().max(MAX_PASSWORD_LENGTH, `password must be at most ${MAX_PASSWORD_LENGTH} characters`);

/** "Keep me signed in" flag shared by login, login/totp and change-password. */
const RememberField = z
  .boolean()
  .optional()
  .describe(
    'Keep me signed in (default true): true sets the 30-day persistent session ' +
      'cookie; false sets a browser-session cookie without Max-Age. The ' +
      'server-side session lifetime is the same either way.',
  );

/** POST /api/auth/login body. Accepts JSON or a classic form POST
 *  (`application/x-www-form-urlencoded` / `multipart/form-data`; a form's
 *  `remember` is read as false for `false`, `0` or `off`). */
export const LoginBody = z.object({
  // The username is trimmed defensively (mobile keyboards/autofill pad it);
  // the lookup is case-insensitive. Passwords are intentionally NOT trimmed.
  username: SignInUsername(),
  password: PasswordString(),
  return_to: z
    .string()
    .optional()
    .describe(
      'Mobile onboarding only — MUST be a `bookkeeprr://` URL. On success the ' +
        'response carries `redirect_to` with a one-time exchange code appended ' +
        '(or, for non-JSON form posts, a real 302 to it).',
    ),
  remember: RememberField,
});

/** The session-user snapshot returned by login / login/totp. */
export const SessionUser = z.object({
  id: z.number().int(),
  username: z.string(),
  role: z.enum(['admin', 'user']),
  mustChangePassword: z.boolean(),
});

/** POST /api/auth/login 200 when credentials are valid and 2FA is OFF
 *  (also POST /api/auth/login/totp 200). Sets the session cookie. */
export const LoginSuccessResponse = z.object({
  user: SessionUser,
  redirect_to: z
    .string()
    .optional()
    .describe('Only when a valid `return_to` was sent — `bookkeeprr://…?exchange=…`.'),
});

/** POST /api/auth/login 200 when the account has TOTP enabled: no session is
 *  issued yet — complete the challenge via POST /api/auth/login/totp. */
export const LoginTotpChallengeResponse = z.object({
  requiresTotp: z.literal(true),
  challengeToken: z.string().describe('Short-lived signed token; pass to /api/auth/login/totp.'),
});

/** POST /api/auth/login 200 — one of the two success shapes. */
export const LoginResponse = z.union([LoginSuccessResponse, LoginTotpChallengeResponse]);

/** POST /api/auth/login totp-step body. */
export const LoginTotpBody = z.object({
  challengeToken: z.string().min(1),
  code: z
    .string()
    .min(1)
    .max(64)
    .describe('A 6-digit TOTP code OR a `xxxx-xxxx-xxxx` recovery code (consumed on use).'),
  return_to: z
    .string()
    .optional()
    .describe(
      'Mobile onboarding only - MUST be a `bookkeeprr://` URL (400 `{ error }` otherwise, ' +
        'before the code is checked). Re-send the value given to /api/auth/login.',
    ),
  remember: RememberField.describe(
    'Keep me signed in (default true). Re-send the value given to /api/auth/login: ' +
      'the challenge token does not carry it.',
  ),
});

/** POST /api/auth/register-first-admin body. */
export const RegisterFirstAdminBody = z.object({
  device_name: z
    .unknown()
    .optional()
    .describe(
      'Optional label for the signed-in phone (mobile app only). Typed loosely: a missing or invalid value is ignored and the User-Agent is used instead.',
    ),
  email: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .describe(
      'Doubles as the username. A valid email address (something@domain.tld, no spaces) ' +
        'of at most 64 characters; 400 otherwise.',
    ),
  password: PasswordString().describe('Must satisfy the password policy (min 8 chars).'),
  setupToken: z
    .string()
    .max(512)
    .optional()
    .describe(
      'Required only when the server sets BOOKKEEPRR_SETUP_TOKEN (403 when missing or ' +
        'wrong). May also be sent as the X-Bookkeeprr-Setup-Token header.',
    ),
});

/** POST /api/auth/register-first-admin 201. Sets the session cookie. */
export const RegisterFirstAdminResponse = z.object({
  user: z.object({
    id: z.number().int(),
    username: z.string(),
    email: z.string(),
    role: z.literal('admin'),
  }),
});

// ─── Me ──────────────────────────────────────────────────────────────────────

/** The current-user shape from GET /api/auth/me. */
export const MeUser = z.object({
  id: z.number().int(),
  username: z.string(),
  email: z.string().nullable(),
  displayName: z.string().nullable(),
  role: z.enum(['admin', 'user']),
  mustChangePassword: z.boolean(),
  avatarUrl: z
    .string()
    .nullable()
    .describe(
      '`/api/auth/me/avatar/{userId}?v=<updatedAt epoch ms>` when an avatar is set; the version changes on upload and removal so clients refetch.',
    ),
  authSource: z.enum(['local', 'oidc', 'forward_auth']),
  totpEnabledAt: z
    .number()
    .int()
    .nullable()
    .describe('Epoch milliseconds (NOT an ISO string); null when 2FA is off.'),
  soleAdmin: z
    .boolean()
    .describe(
      'True when this user is the only enabled admin. Such an account cannot be deleted, demoted or disabled (409).',
    ),
});

/** GET /api/auth/me 200 — `user` is null (NOT a 401) when the request carries
 *  no valid session cookie. */
export const MeResponse = z.object({ user: MeUser.nullable() });

/** DELETE /api/auth/me body — self-service account deletion. */
export const MeDeleteBody = z.object({
  currentPassword: PasswordString().describe('Local accounts only — OIDC/forward-auth get 400.'),
});

/** PATCH /api/auth/me/profile body. "" clears the field (stored as null). */
export const MeProfilePatchBody = z.object({
  displayName: z.string().trim().max(80).optional(),
  email: z
    .string()
    .trim()
    .max(64)
    .optional()
    .describe('"" clears; otherwise must be a valid email of at most 64 characters.'),
});

/** PATCH /api/auth/me/profile 200. */
export const MeProfileResponse = z.object({
  user: z.object({
    id: z.number().int(),
    username: z.string(),
    displayName: z.string().nullable(),
    email: z.string().nullable(),
    role: z.enum(['admin', 'user']),
  }),
});

/** Per-user notification preferences row. */
export const NotificationPrefs = z.object({
  userId: z.number().int(),
  eventGrabSuccess: z.boolean(),
  eventImportSuccess: z.boolean(),
  eventFailure: z.boolean(),
  eventUpdateAvailable: z.boolean(),
  channel: z.enum(['email', 'push', 'webhook']),
  pushGrabSuccess: z.boolean().describe('Push to my paired phones when a release is grabbed.'),
  pushImportSuccess: z.boolean().describe('Push when an import finishes.'),
  pushFailure: z.boolean().describe('Push when a grab or import fails.'),
  pushUpdateAvailable: z.boolean().describe('Push when a new server version is out.'),
});

/** GET|PATCH /api/auth/me/notifications 200. */
export const NotificationPrefsResponse = z.object({ prefs: NotificationPrefs });

/** PATCH /api/auth/me/notifications body — strict partial merge. */
export const MeNotificationsPatchBody = z
  .object({
    eventGrabSuccess: z.boolean().optional(),
    eventImportSuccess: z.boolean().optional(),
    eventFailure: z.boolean().optional(),
    eventUpdateAvailable: z.boolean().optional(),
    pushGrabSuccess: z.boolean().optional(),
    pushImportSuccess: z.boolean().optional(),
    pushFailure: z.boolean().optional(),
    pushUpdateAvailable: z.boolean().optional(),
    channel: z.enum(['email', 'push', 'webhook']).optional(),
  })
  .strict();

// ─── Personal API keys ───────────────────────────────────────────────────────

/** POST /api/auth/me/api-keys body. */
export const ApiKeyCreateBody = z.object({ name: z.string().min(1).max(100) });

/** A personal API key row (the secret is never re-shown after creation). */
export const ApiKeyListItem = z.object({
  id: z.number().int(),
  name: z.string(),
  keyPrefix: z.string().describe('First 8 chars of the random part, for display.'),
  createdAt: z.string().describe('ISO timestamp.'),
  lastUsedAt: z.string().nullable().describe('ISO timestamp; null when never used.'),
});

/** GET /api/auth/me/api-keys 200. */
export const ApiKeysListResponse = z.object({ keys: z.array(ApiKeyListItem) });

/** POST /api/auth/me/api-keys 201 — `plaintext` (`bkr_…`) is shown ONCE. */
export const ApiKeyCreatedResponse = z.object({
  id: z.number().int(),
  name: z.string(),
  keyPrefix: z.string(),
  plaintext: z.string().describe('The full `bkr_…` key — shown only in this response.'),
});

// ─── TOTP (2FA) ──────────────────────────────────────────────────────────────

/** Password re-confirmation body (DELETE /api/auth/me/totp and
 *  POST /api/auth/me/totp/recovery-codes/regenerate). */
export const PasswordConfirmBody = z.object({
  password: PasswordString().describe('The current local password.'),
});

/** POST /api/auth/me/totp/setup 200 — nothing is persisted yet; the client
 *  must verify a code via /enable. */
export const TotpSetupResponse = z.object({
  secret: z.string().describe('Base32 TOTP secret.'),
  otpauthUri: z.string(),
  qrCodeDataUrl: z.string().describe('`data:image/png;base64,…` QR of the otpauth URI.'),
  recoveryCodes: z.array(z.string()).describe('10 plaintext recovery codes — shown once.'),
});

/** POST /api/auth/me/totp/enable body — echo the setup payload back with a
 *  valid current code. */
export const TotpEnableBody = z.object({
  secret: z.string().min(1),
  code: z.string().min(6).max(6),
  recoveryCodes: z.array(z.string()).min(10).max(10),
  currentPassword: PasswordString().describe('The current local password.'),
});

/** POST /api/auth/me/totp/recovery-codes/regenerate 200. */
export const RecoveryCodesResponse = z.object({
  recoveryCodes: z.array(z.string()).describe('10 fresh plaintext codes — shown once.'),
});

// ─── Password / sessions ─────────────────────────────────────────────────────

/** POST /api/auth/change-password body. `currentPassword` is required for a
 *  voluntary change; the forced (`mustChangePassword`) flow skips it. */
export const ChangePasswordBody = z.object({
  currentPassword: PasswordString().optional(),
  newPassword: PasswordString(),
  return_to: z
    .string()
    .optional()
    .describe(
      'Mobile onboarding only - MUST be a `bookkeeprr://` URL (400 `{ error }` ' +
        'otherwise, before anything changes). When this call clears a forced ' +
        '(`mustChangePassword`) change, the response carries `redirect_to` with ' +
        'a one-time exchange code; a voluntary change never does.',
    ),
  remember: RememberField.describe(
    'Keep me signed in for the reissued cookie (false = no Max-Age). When ' +
      'omitted, the reissued cookie keeps the persistence chosen at sign-in.',
  ),
});

/** POST /api/auth/change-password 200. */
export const ChangePasswordResponse = z.object({
  ok: z.literal(true),
  redirect_to: z
    .string()
    .optional()
    .describe(
      'Only after a forced change with a valid `return_to` - `bookkeeprr://...?exchange=...`.',
    ),
  knownDeviceToken: z
    .string()
    .optional()
    .describe(
      'Mobile Bearer callers only: a fresh known-device token for the phone that asked (the old one died with the change). Browsers get the known-device cookie instead.',
    ),
});

/** A session row as listed by GET /api/auth/sessions. */
export const SessionListItem = z.object({
  id: z.string().describe('First 12 chars of the session token — the revoke handle.'),
  createdAt: z.string().describe('ISO timestamp.'),
  lastSeenAt: z.string().describe('ISO timestamp.'),
  userAgent: z.string().nullable(),
  ipAddress: z.string().nullable(),
  current: z.boolean().describe('True for the session making this request.'),
});

/** GET /api/auth/sessions 200. */
export const SessionsListResponse = z.object({ sessions: z.array(SessionListItem) });

/** One paired phone (a live mobile app token) in GET /api/auth/devices. */
export const MobileDeviceListItem = z.object({
  id: z.number().int().describe('Handle for DELETE /api/auth/devices/{id}.'),
  label: z.string().nullable().describe('Device label (from the sign-in user agent or app).'),
  createdAt: z.string(),
  lastUsedAt: z.string().nullable(),
  expiresAt: z.string(),
  current: z.boolean().describe('True for the Bearer token this request was made with.'),
});

/** GET /api/auth/devices 200. */
export const MobileDevicesListResponse = z.object({ devices: z.array(MobileDeviceListItem) });

// ─── OIDC ────────────────────────────────────────────────────────────────────

/** OIDC SSO configuration — persistence schema (settings key `oidc-config`)
 *  AND the GET/PATCH /api/auth/oidc/config view. */
export const OidcConfigSchema = z.object({
  enabled: z.boolean(),
  issuer: z.string(),
  clientId: z.string(),
  clientSecret: z
    .string()
    .describe(
      'Masked to "••••••••" on GET ("" when unset). On PATCH: "" keeps the ' +
        'stored secret, null clears it (and force-disables OIDC), a real ' +
        'value rotates it.',
    ),
  scopes: z.array(z.string()),
  buttonLabel: z.string(),
  usernameClaim: z.string(),
  emailClaim: z.string(),
  groupsClaim: z.string(),
  allowedGroups: z.array(z.string()),
  adminGroups: z.array(z.string()),
  autoCreateUsers: z.boolean(),
  localLoginDisabled: z
    .boolean()
    .optional()
    .describe(
      'SSO only: turn password sign-in off. Absent = false. Saving true needs ' +
        'OIDC enabled and fully configured (400 otherwise); a save that leaves ' +
        'OIDC unconfigured resets it to false. Only takes effect while OIDC is ' +
        'configured, and the BOOKKEEPRR_ALLOW_LOCAL_LOGIN=1 env var overrides it.',
    ),
});

/** GET|PATCH /api/auth/oidc/config 200 — `clientSecret` comes back masked;
 *  `localLoginDisabled` is always present. */
export const OidcConfigResponse = z.object({
  config: OidcConfigSchema.extend({
    localLoginDisabled: z.boolean().describe('SSO only, as stored (see the PATCH body).'),
  }),
});

/** PATCH /api/auth/oidc/config body — partial merge. */
export const OidcConfigPatchBody = OidcConfigSchema.partial().extend({
  clientSecret: z
    .union([z.string(), z.null()])
    .optional()
    .describe('"" keeps the stored secret; null clears it AND disables OIDC.'),
});

/** GET /api/auth/oidc/info 200 — login-page hint, no secrets. */
export const OidcInfoResponse = z.object({
  enabled: z.boolean().describe('True only when OIDC is enabled AND fully configured.'),
  buttonLabel: z.string(),
  localDisabled: z
    .boolean()
    .describe(
      'True when password sign-in is turned off (SSO only): the setting is on, ' +
        'OIDC is configured and BOOKKEEPRR_ALLOW_LOCAL_LOGIN is not set.',
    ),
});

/** POST /api/auth/oidc/test body. */
export const OidcTestBody = z.object({
  issuer: z.string().min(1),
  clientId: z.string().min(1),
  clientSecret: z
    .string()
    .optional()
    .describe('Blank/absent/masked ("••••••••") falls back to the stored secret.'),
});

/** POST /api/auth/oidc/test 200 — discovery succeeded. */
export const OidcTestResponse = z.object({
  ok: z.literal(true),
  issuer: z.string(),
  authorizationEndpoint: z.string().nullable(),
  tokenEndpoint: z.string().nullable(),
  jwksUri: z.string().nullable(),
});

/** POST /api/auth/oidc/test 502 — discovery failed. */
export const OidcTestFailureResponse = z.object({
  ok: z.literal(false),
  error: z.literal('discovery_failed'),
  detail: z.string(),
});

// ─── Forward auth ────────────────────────────────────────────────────────────

/** Forward-auth (reverse-proxy header auth) configuration — persistence schema
 *  (settings key `forward-auth-config`) AND the GET/PATCH
 *  /api/auth/forward-auth/config view. Only `secretValue` is a secret: it
 *  comes back masked and is never echoed. */
export const ForwardAuthConfigSchema = z.object({
  enabled: z.boolean(),
  trustedProxies: z.array(z.string()).describe('CIDR list; every entry is validated on PATCH.'),
  userHeader: z.string(),
  emailHeader: z.string(),
  groupsHeader: z.string(),
  autoCreateUsers: z.boolean(),
  allowedGroups: z.array(z.string()),
  adminGroups: z.array(z.string()),
  secretHeaderName: z
    .string()
    .max(256)
    .optional()
    .describe(
      'Optional shared-secret header the proxy must also send (absent or "" = not ' +
        'required). Recommended when clients share a network with the proxy.',
    ),
  secretValue: z
    .string()
    .max(1024)
    .optional()
    .describe(
      'The shared secret. Masked to "••••••••" on GET ("" when unset); on PATCH "" ' +
        'keeps the stored value, null clears it, a real value rotates it.',
    ),
});

/** GET|PATCH /api/auth/forward-auth/config 200 (`secretValue` masked). */
export const ForwardAuthConfigResponse = z.object({
  config: ForwardAuthConfigSchema,
  proxyWarning: z
    .object({
      peerIp: z
        .string()
        .describe(
          'The private TCP peer that sent X-Forwarded-For (never a forwarded entry); of ' +
            'several, the one that sent the most such requests.',
        ),
      detectedAt: z
        .string()
        .describe('ISO time this peer was first seen since the server started.'),
    })
    .nullable()
    .optional()
    .describe(
      'GET only: a private address sent X-Forwarded-For without being a trusted proxy, so ' +
        'every client behind it shares one IP. Null when there is nothing to fix.',
    ),
});

/** PATCH /api/auth/forward-auth/config body — partial merge. */
export const ForwardAuthConfigPatchBody = ForwardAuthConfigSchema.partial().extend({
  secretValue: z
    .union([z.string().max(1024), z.null()])
    .optional()
    .describe('"" keeps the stored secret; null clears it (and the secret header name).'),
});

/** PATCH /api/auth/forward-auth/config 422 — either an invalid CIDR list, or
 *  the enable-transition readiness report (turning `enabled` on requires the
 *  CURRENT request to already arrive from a trusted proxy - judged on the TCP
 *  peer address, never X-Forwarded-For - with the user header, and the shared
 *  secret when one is configured). */
export const ForwardAuthConfigPatch422 = z.union([
  z.object({ error: z.literal('invalid_cidr'), invalidCidrs: z.array(z.string()) }),
  z.object({
    ready: z.literal(false),
    peerIp: z.string().nullable(),
    clientIp: z.string().nullable(),
    peerInTrustedProxies: z.boolean(),
    userHeaderName: z.string(),
    userHeaderPresent: z.boolean(),
    userHeaderValue: z.string().nullable(),
    secretHeaderRequired: z.boolean().describe('A shared-secret header is configured.'),
    secretHeaderMatches: z
      .boolean()
      .describe('The request carried the right secret (true when none is configured).'),
  }),
]);

// ─── Mobile pairing ──────────────────────────────────────────────────────────

/** POST /api/mobile/pair-code body (optional). `replaces` names a code this
 *  caller minted earlier; it is revoked if it is still unredeemed. */
export const PairCodeBody = z.object({
  replaces: z.string().min(1).max(512).optional(),
});

/** POST /api/mobile/pair-code/status body. */
export const PairStatusBody = z.object({
  code: z.string().min(1).max(512),
});

/** POST /api/mobile/pair-code/revoke body. */
export const PairRevokeBody = z.object({
  code: z.string().min(1).max(512),
});

/** POST /api/mobile/pair-code/status 200. */
export const PairStatusResponse = z.object({
  status: z
    .enum(['pending', 'scanned', 'done', 'failed', 'expired'])
    .describe(
      'pending: waiting for a phone; scanned: redeemed, token being issued; done: the phone is signed in; failed: redeemed but no token was issued (see reason); expired: expired, unknown or not yours.',
    ),
  device: z.string().nullable().describe('Label for the phone that redeemed it, when known.'),
  reason: z
    .enum(['account_disabled', 'must_change_password', 'error'])
    .optional()
    .describe('Only when status is failed: why the phone was not signed in.'),
});

// ─── Mobile native sign-in (internal: /api/mobile/** is not in the spec) ────

/** POST /api/mobile/auth/login body. */
export const MobileLoginBody = z.object({
  username: SignInUsername(),
  password: PasswordString().min(1),
  device_name: z
    .unknown()
    .optional()
    .describe(
      'Optional label for the signed-in phone (mobile app only). Typed loosely: a missing or invalid value is ignored and the User-Agent is used instead.',
    ),
});

/** POST /api/mobile/auth/change-password body. */
export const MobileChangePasswordBody = z.object({
  changeToken: z.string().min(1),
  newPassword: PasswordString(),
  device_name: z
    .unknown()
    .optional()
    .describe(
      'Optional label for the signed-in phone (mobile app only). Typed loosely: a missing or invalid value is ignored and the User-Agent is used instead.',
    ),
});

/** A freshly issued mobile bearer + refresh pair. */
export const MobileTokenResponse = z.object({
  token: z.string(),
  refreshToken: z.string(),
  expiresAt: z.string(),
  /**
   * Known-device token, returned after a completed password sign-in. Keep it
   * in secure storage and send it back in the X-Bookkeeprr-Device header on
   * later sign-ins: it lifts the account and IP lockouts for this device.
   */
  knownDeviceToken: z.string().optional(),
});

/** A temporary-password user must choose a password before a token is issued. */
export const MobileMustChangeResponse = z.object({
  mustChangePassword: z.literal(true),
  changeToken: z.string(),
});

/** POST /api/mobile/auth/login 200 (one of three shapes). */
export const MobileLoginResponse = z.union([
  MobileTokenResponse,
  LoginTotpChallengeResponse,
  MobileMustChangeResponse,
]);

// ─── AI agent (MCP) connections ──────────────────────────────────────────────

/** One active AI agent connection (an OAuth grant or a manual token). */
export const AgentListItem = z.object({
  id: z.number().int().describe('Grant id.'),
  name: z.string().describe('Client name shown to the user.'),
  isManual: z.boolean().describe('True for tokens created by hand rather than via OAuth.'),
  access: z.enum(['full', 'read']),
  createdAt: z.string().describe('ISO timestamp.'),
  expiresAt: z.string().describe('ISO timestamp.'),
  lastUsedAt: z.string().nullable().describe('ISO timestamp; null when never used.'),
});

/** GET /api/auth/me/agents 200. */
export const AgentsListResponse = z.object({ agents: z.array(AgentListItem) });

/** POST /api/auth/me/agents/manual-token body. */
export const ManualTokenBody = z.object({
  name: z.string().min(1).max(100),
  days: z.union([z.literal(7), z.literal(30), z.literal(90)]),
  access: z.enum(['full', 'read']),
});

/** POST /api/auth/me/agents/manual-token 201 - `token` (`bkm_...`) is shown ONCE. */
export const ManualTokenResponse = z.object({
  id: z.number().int(),
  token: z.string().describe('The full `bkm_...` access token - shown only in this response.'),
  expiresAt: z.string().describe('ISO timestamp.'),
});

const SetupStep = z.object({
  kind: z.enum(['command', 'config', 'text']),
  text: z.string(),
  language: z.enum(['shell', 'toml', 'yaml', 'json']).optional(),
});

/** GET /api/mcp/setup-info 200. */
export const McpSetupInfoResponse = z.object({
  mcpUrl: z.string().describe('The public URL of the MCP endpoint.'),
  clients: z.array(
    z.object({
      id: z.enum(['claude-code', 'claude-ai', 'codex', 'openclaw', 'hermes']),
      name: z.string(),
      steps: z.array(SetupStep).describe('Sign-in (OAuth) setup.'),
      headless: z
        .array(SetupStep)
        .optional()
        .describe('Setup with a manual token, for machines without a browser.'),
    }),
  ),
});
