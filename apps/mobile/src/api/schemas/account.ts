import { z } from 'zod';

// The signed-in user's own account, from GET /api/auth/me (accepts the Bearer
// token). Fields the oldest servers lack are optional / defaulted so a mock or
// an older server still parses.
export const AccountUser = z.object({
  id: z.number(),
  username: z.string(),
  email: z.string().nullable().optional(),
  displayName: z.string().nullable().optional(),
  role: z.enum(['admin', 'user']),
  mustChangePassword: z.boolean().optional(),
  avatarUrl: z.string().nullable().optional(),
  authSource: z.enum(['local', 'oidc', 'forward_auth']).default('local'),
  totpEnabledAt: z.number().nullable().optional(),
  soleAdmin: z.boolean().default(false),
});
export type AccountUser = z.infer<typeof AccountUser>;

export const AccountResponse = z.object({ user: AccountUser.nullable() });

// PATCH /api/auth/me/profile 200.
export const ProfilePatchResponse = z.object({
  user: z.object({
    id: z.number(),
    username: z.string(),
    displayName: z.string().nullable(),
    email: z.string().nullable(),
    role: z.string(),
  }),
});

// POST /api/auth/change-password 200 (Bearer): the phone stays signed in and
// may get a fresh known-device token.
export const ChangePasswordReply = z.object({
  ok: z.literal(true),
  knownDeviceToken: z.string().optional(),
});

// Personal API keys: GET /api/auth/me/api-keys.
export const PersonalApiKey = z.object({
  id: z.number(),
  name: z.string(),
  keyPrefix: z.string(),
  createdAt: z.string(),
  lastUsedAt: z.string().nullable(),
});
export type PersonalApiKey = z.infer<typeof PersonalApiKey>;
export const PersonalApiKeysResponse = z.object({ keys: z.array(PersonalApiKey) });
// POST /api/auth/me/api-keys 201: the full key is shown once.
export const PersonalApiKeyCreated = z.object({
  id: z.number(),
  name: z.string(),
  keyPrefix: z.string(),
  plaintext: z.string(),
});
export type PersonalApiKeyCreated = z.infer<typeof PersonalApiKeyCreated>;

// AI agents: GET /api/auth/me/agents.
export const AgentAccess = z.enum(['full', 'read']);
export type AgentAccess = z.infer<typeof AgentAccess>;
export const AgentConnection = z.object({
  id: z.number(),
  name: z.string(),
  isManual: z.boolean(),
  access: AgentAccess,
  createdAt: z.string(),
  expiresAt: z.string(),
  lastUsedAt: z.string().nullable(),
});
export type AgentConnection = z.infer<typeof AgentConnection>;
export const AgentsResponse = z.object({ agents: z.array(AgentConnection) });
// POST /api/auth/me/agents/manual-token 201: the token is shown once.
export const ManualTokenCreated = z.object({
  id: z.number(),
  token: z.string(),
  expiresAt: z.string(),
});
export type ManualTokenCreated = z.infer<typeof ManualTokenCreated>;
// GET /api/mcp/setup-info (only the address is used on the phone).
export const McpSetupInfo = z.object({ mcpUrl: z.string() }).passthrough();

// Personal notification preferences: GET|PATCH /api/auth/me/notifications.
export const NotificationPrefs = z.object({
  eventGrabSuccess: z.boolean(),
  eventImportSuccess: z.boolean(),
  eventFailure: z.boolean(),
  eventUpdateAvailable: z.boolean(),
  channel: z.enum(['email', 'push', 'webhook']),
});
export type NotificationPrefs = z.infer<typeof NotificationPrefs>;
export const NotificationPrefsResponse = z.object({ prefs: NotificationPrefs.passthrough() });
