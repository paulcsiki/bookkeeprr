# AI agents (MCP server and OAuth)

## What it is

bookkeeprr is a Model Context Protocol server at `<origin>/api/mcp`. An agent connects through a built-in OAuth 2.1 authorization server: it registers itself, the user approves it in the browser (choosing Full or Read-only access and 7, 30 or 90 days), and the agent then calls tools that act as that user with that user's permissions.

## User flow (web)

- **Account > AI agents** (`/account/ai-agents`): the MCP URL, setup steps per client (`GET /api/mcp/setup-info`), the list of connected agents with **Revoke** (`GET /api/auth/me/agents`, `DELETE /api/auth/me/agents/{id}`), and **Create token** for an agent without a browser (`POST /api/auth/me/agents/manual-token`; own sign-in only; shown once).
- Consent screen `/oauth/authorize` (`app/oauth/authorize/ConsentCard.tsx`): requires a browser session (unauthenticated visitors go through `/login?next=...`), shows the client name, the redirect host (full URI when it is unusual) and the requested access; Approve / Decline.

## How it works

### OAuth server (`server/oauth/`)

- Discovery: `/.well-known/oauth-authorization-server` and `/.well-known/oauth-protected-resource/api/mcp` (served by `/api/oauth/metadata/*`, `server/oauth/metadata.ts`). The issuer origin comes from `server/oauth/public-url.ts:resolvePublicOrigin`: the configured public URL (Settings > Sign-in), else `X-Forwarded-Proto` / `X-Forwarded-Host` / `Host`.
- `POST /api/oauth/register` (RFC 7591, public clients only): redirect URIs must be `https`, loopback `http`, or a custom scheme that is not a browser-dangerous one (`server/oauth/redirect-uri.ts:validateRegistrationRedirectUri`); no fragments. Rate-limited 20 per hour per IP and 200 per hour overall (`server/oauth/rate-limit.ts`).
- `GET /api/oauth/authorize/request` and `POST /api/oauth/authorize/decision` (`server/oauth/authorize.ts:validateAuthorizeParams`): cookie session only (`requireCookieUser`), the decision checks `Origin` equals the public origin, refuses users who must change their password, requires a registered exact redirect URI, `response_type=code`, PKCE `S256` with a 43 to 128 character challenge, `resource` (if sent) equal to the MCP URL, scopes `read` / `write`. Scope `read` alone means Read-only; anything else means Full. Errors that cannot be redirected are shown on the page.
- `POST /api/oauth/token` (`server/oauth/token-endpoint.ts:handleTokenRequest`): `authorization_code` (60-second single-use code, burned on first use; client, redirect URI, PKCE verifier and resource must match) creates a grant and a token pair; `refresh_token` rotates the pair. Reusing a rotated refresh token more than 10 seconds later revokes the whole grant. Access tokens (`bkm_...`) live 1 hour, refresh tokens until the grant expires. All tokens are stored hashed.
- `POST /api/oauth/revoke`: revokes the grant behind an access or refresh token.
- Grants are revoked by Revoke, by sign out everywhere, by a password change or admin reset. Housekeeping purges expired codes, tokens, grants and unused clients (`purgeExpiredOauth`).

### MCP endpoint

- `app/api/mcp/route.ts` (Streamable HTTP, stateless, CORS enabled). `server/mcp/auth.ts:authenticateMcp` accepts only `bkm_` access tokens; anything else gets 401 with a `WWW-Authenticate` challenge pointing at the protected-resource metadata. The user is re-read on every request (disabled users are refused, role changes apply at once).
- `server/mcp/build-server.ts:buildMcpServer` registers only the tools the agent may see: admin-only tools are hidden from members, and Read-only grants see only tools whose every route is marked safe.
- Tools (`server/mcp/tools/*`) do not reimplement logic: `server/mcp/dispatch.ts:callRoute` invokes the real API route handler in-process inside `runAsAgent`, so the route's own permission checks apply to the agent's user. `callRoute` repeats the global gate (disabled user 401, must-change-password 403) and refuses non-safe routes for Read-only grants (fail closed). Path parameters are encoded and `.` / `..` are refused. Binary responses are never passed to the agent.
- Routes that mint or change credentials refuse agents (`denyIfAgent`, `ownCredentialRefusal`); `server/mcp/exclusions.ts:MCP_EXCLUDED` lists the API surface deliberately without a tool, and a drift test keeps tools and routes in sync.
- Audit events caused by an agent carry the agent's client name and grant id.

## Data

`oauth_clients` (name, redirect URIs, manual flag, last used), `oauth_auth_codes`, `oauth_grants` (user, client, access, expiry, revoked, last used), `oauth_tokens` (hash, kind, expiry, rotated).

## Content-type differences

None in the protocol. Tool descriptions tell agents that metadata and file handling differ per content type, and tools take a content type where the routes do.

## Edge cases and invariants

- An agent can never do more than its user: permissions come from the dispatched route, evaluated as that user.
- Read-only must fail closed: anything not explicitly safe is refused for a non-`full` grant.
- An agent cannot mint API keys, pair codes, other agent tokens, change passwords or two-factor, or sign the user out everywhere.

## Related

- [users-and-roles.md](users-and-roles.md), [account.md](account.md), [sessions-and-devices.md](sessions-and-devices.md)
- [docs/mcp.md](../../mcp.md), [docs/api.md - OAuth discovery and client registration](../../api.md#oauth-discovery-and-client-registration), [docs/api.md - MCP endpoint](../../api.md#mcp-endpoint)
