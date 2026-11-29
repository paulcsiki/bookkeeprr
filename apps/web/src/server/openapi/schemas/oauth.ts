import { z } from 'zod';

/** GET /api/oauth/metadata/authorization-server 200 (RFC 8414). */
export const OauthAuthorizationServerMetadata = z.object({
  issuer: z.string(),
  authorization_endpoint: z.string(),
  token_endpoint: z.string(),
  registration_endpoint: z.string(),
  revocation_endpoint: z.string(),
  response_types_supported: z.array(z.string()),
  grant_types_supported: z.array(z.string()),
  code_challenge_methods_supported: z.array(z.string()),
  token_endpoint_auth_methods_supported: z.array(z.string()),
  revocation_endpoint_auth_methods_supported: z.array(z.string()),
  scopes_supported: z.array(z.string()),
  authorization_response_iss_parameter_supported: z.boolean(),
});

/** GET /api/oauth/metadata/protected-resource 200 (RFC 9728). */
export const OauthProtectedResourceMetadata = z.object({
  resource: z.string(),
  authorization_servers: z.array(z.string()),
  scopes_supported: z.array(z.string()),
  bearer_methods_supported: z.array(z.string()),
  resource_name: z.string(),
});

/** POST /api/oauth/register body (RFC 7591, public clients only). */
export const OauthRegisterBody = z.object({
  client_name: z.string().optional().describe('Trimmed to 100 chars; defaults to "Unnamed agent".'),
  redirect_uris: z.array(z.string()).min(1).max(10),
  client_uri: z.string().optional(),
  logo_uri: z.string().optional(),
  token_endpoint_auth_method: z.literal('none').optional(),
  grant_types: z.array(z.string()).optional(),
  response_types: z.array(z.string()).optional(),
  scope: z.string().optional(),
});

/** POST /api/oauth/register 201. No client secret is ever issued. */
export const OauthRegisterResponse = z.object({
  client_id: z.string(),
  client_id_issued_at: z.number().int(),
  client_name: z.string(),
  redirect_uris: z.array(z.string()),
  grant_types: z.array(z.string()),
  response_types: z.array(z.string()),
  token_endpoint_auth_method: z.literal('none'),
});

/** OAuth error body. */
export const OauthErrorResponse = z.object({
  error: z.string(),
  error_description: z.string().optional(),
});

/** GET /api/oauth/authorize/request 200 (consent page data). */
export const OauthAuthorizeRequestResponse = z.object({
  client: z.object({
    name: z.string(),
    redirectHost: z.string(),
    clientUri: z.string().nullable(),
  }),
  requestedAccess: z.enum(['full', 'read']),
  user: z.object({ username: z.string(), role: z.string() }),
  durations: z.array(z.number().int()),
});

/** GET /api/oauth/authorize/request 400 and 403 bodies. */
export const OauthAuthorizeErrorResponse = z.object({
  error: z.string(),
  description: z.string().optional(),
  redirectable: z.boolean().optional(),
});

/** GET /api/oauth/authorize/request query (the OAuth authorization request). */
export const OauthAuthorizeRequestQuery = z.object({
  client_id: z.string(),
  redirect_uri: z.string(),
  response_type: z.string(),
  code_challenge: z.string(),
  code_challenge_method: z.string(),
  state: z.string().optional(),
  scope: z.string().optional(),
  resource: z.string().optional(),
});

/** POST /api/oauth/authorize/decision body. */
export const OauthAuthorizeDecisionBody = z.object({
  clientId: z.string(),
  redirectUri: z.string(),
  responseType: z.string(),
  codeChallenge: z.string(),
  codeChallengeMethod: z.string(),
  state: z.string().nullable().optional(),
  scope: z.string().nullable().optional(),
  resource: z.string().nullable().optional(),
  decision: z.enum(['approve', 'deny']),
  days: z.union([z.literal(7), z.literal(30), z.literal(90)]),
  access: z.enum(['full', 'read']),
});

/** POST /api/oauth/authorize/decision 200. */
export const OauthAuthorizeDecisionResponse = z.object({ redirectTo: z.string() });

/** POST /api/oauth/token body (form-encoded; JSON accepted). */
export const OauthTokenBody = z.object({
  grant_type: z.enum(['authorization_code', 'refresh_token']),
  client_id: z.string(),
  code: z.string().optional().describe('authorization_code grant.'),
  redirect_uri: z.string().optional().describe("authorization_code grant; must equal the code's."),
  code_verifier: z.string().optional().describe('authorization_code grant; PKCE S256.'),
  resource: z.string().optional().describe('Must equal the resource bound to the code, if any.'),
  refresh_token: z.string().optional().describe('refresh_token grant.'),
});

/** POST /api/oauth/token 200. */
export const OauthTokenResponse = z.object({
  access_token: z.string(),
  token_type: z.literal('Bearer'),
  expires_in: z.number().int().describe('Seconds; capped at the grant expiry.'),
  refresh_token: z.string(),
  scope: z.enum(['read', 'read write']),
});

/** POST /api/oauth/revoke body (RFC 7009; form-encoded, JSON accepted). */
export const OauthRevokeBody = z.object({ token: z.string() });
