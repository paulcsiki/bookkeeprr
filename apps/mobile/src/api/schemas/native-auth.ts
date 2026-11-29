import { z } from 'zod';

// Wire shapes of the native sign-in routes (apps/web/src/app/api/mobile/auth/*,
// schemas in apps/web/src/server/openapi/schemas/auth.ts: MobileTokenResponse,
// LoginTotpChallengeResponse, MobileMustChangeResponse).

/** A freshly issued bearer + refresh pair (camelCase, unlike /api/mobile/exchange). */
export const NativeTokenResponse = z.object({
  token: z.string(),
  refreshToken: z.string(),
  expiresAt: z.string(),
  /** Known-device token (newer servers): kept in secure storage, see known-device-store.ts. */
  knownDeviceToken: z.string().optional(),
});
export type NativeTokenResponse = z.infer<typeof NativeTokenResponse>;

export const TotpChallengeResponse = z.object({
  requiresTotp: z.literal(true),
  challengeToken: z.string(),
});

export const MustChangePasswordResponse = z.object({
  mustChangePassword: z.literal(true),
  changeToken: z.string(),
});

/** POST /api/mobile/auth/login and /login/totp 200 bodies. */
export const NativeLoginResponse = z.union([
  NativeTokenResponse,
  TotpChallengeResponse,
  MustChangePasswordResponse,
]);
export type NativeLoginResponse = z.infer<typeof NativeLoginResponse>;

/** GET /api/auth/oidc/info (public). */
export const OidcInfoResponse = z.object({
  enabled: z.boolean(),
  buttonLabel: z.string(),
  localDisabled: z.boolean().optional(),
});
export type OidcInfoResponse = z.infer<typeof OidcInfoResponse>;

/** GET /api/first-run/check-paths (public during setup). */
export const PathStatus = z.enum(['writable', 'not-writable', 'missing']);
export type PathStatus = z.infer<typeof PathStatus>;
export const FirstRunPaths = z.object({
  configDir: z.object({ path: z.string(), status: PathStatus }),
  mediaRoot: z.object({ path: z.string(), status: PathStatus }),
  configEnvSet: z.boolean(),
  mediaEnvSet: z.boolean(),
});
export type FirstRunPaths = z.infer<typeof FirstRunPaths>;

/** GET /api/settings/suwayomi (password masked). */
export const SuwayomiSettings = z.object({
  enabled: z.boolean(),
  baseUrl: z.string(),
  authMode: z.enum(['none', 'basic', 'ui_login']),
  username: z.string(),
  password: z.string(),
  preferredSources: z.array(z.object({ id: z.string(), name: z.string() })),
  maxEnqueuePerSeriesPerCycle: z.number(),
  maxConcurrentDownloads: z.number(),
});
export type SuwayomiSettings = z.infer<typeof SuwayomiSettings>;

/** POST /api/settings/suwayomi/test (200 ok, 502 `{ ok: false, error }`). */
export const SuwayomiTestResult = z.object({
  ok: z.boolean(),
  version: z.string().optional(),
  sourceCount: z.number().optional(),
  error: z.string().optional(),
});
export type SuwayomiTestResult = z.infer<typeof SuwayomiTestResult>;
