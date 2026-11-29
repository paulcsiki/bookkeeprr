# Users, roles and the permission model

## What it is

bookkeeprr is multi-user. Every account has one of two roles: **admin** (everything, including users, sign-in and server settings) or **user** (a member: full library use, read-only views of a few settings, no server administration). Requests are authenticated by one of several credential kinds, and each API route decides which roles and which credential kinds it accepts. This page is the reference for that model.

## User flow (web)

- **Settings > Users** (`/settings/users`, admin only): list users, add a user (`/settings/users/new`), change role, disable / re-enable, reset password (sets a temporary password), unlock sign-in (clears a rate-limit lockout), reset two-factor (shown for users with two-factor on; see [authentication.md](authentication.md)) and delete.
- New accounts are created by an admin with an email and an initial password; by default the user must change it on first sign-in. There is no self sign-up. Accounts for single sign-on (OIDC) or forward-auth users are provisioned automatically on first sign-in (see [authentication.md](authentication.md)).
- Members see the settings rail filtered to the pages they may open (see [settings-hub-and-shell.md](settings-hub-and-shell.md)).

## How it works

### Credential kinds

`apps/web/src/server/auth/session-middleware.ts:authenticateRequest` resolves a request in this order and returns an actor plus a `credential` tag:

| Order | Credential                                                                             | Tag            | Actor                   |
| ----- | -------------------------------------------------------------------------------------- | -------------- | ----------------------- |
| 0     | In-process AI agent call (MCP tool dispatch, set only via `runAsAgent`)                | `agent`        | the agent's user        |
| 1     | `X-Api-Key` header matching the instance key                                           | `system`       | `'system'` (not a user) |
| 2     | Forward-auth identity headers from a trusted proxy                                     | `forward-auth` | the provisioned user    |
| 3     | `Authorization: Bearer bkr_...` personal API key (only when no session cookie is sent) | `api-key`      | the key's user          |
| 4     | `Authorization: Bearer ...` mobile token (only when no session cookie is sent)         | `mobile`       | the token's user        |
| 5     | `bookkeeprr_session` cookie                                                            | `session`      | the session's user      |

Disabled users never authenticate. The gates below re-read the role from the database on every request, so demotion and disabling take effect immediately.

### The global gate

`apps/web/src/proxy.ts:proxy` runs for every path except static assets:

- **No users yet:** everything except the first-run wizard, `/api/first-run/*`, `/api/health`, `/api/auth/*`, the anonymous mobile onboarding routes and the OAuth public endpoints redirects to `/first-run`.
- **Users exist:** a small set of paths is exempt and self-gates: `/api/health`, the calendar feed (`/api/calendar/feed.ics`, token in the URL), `/api/first-run/status`, every `/api/auth/*` route, the anonymous mobile routes (`handshake`, `version`, `exchange`, `mobile/auth/*`) and the OAuth discovery / register / token / revoke endpoints plus `/api/mcp`.
- The reader's EPUB resource and ebook download routes are let through when they carry a non-empty `?token=` (a scoped reader link they verify themselves, see [reader.md](../library/reader.md)).
- Every other `/api/*` request needs one of the credentials above, else **401** `{ "message": "Unauthorized" }`. Pages redirect to `/login?next=...`.
- A browser session (cookie or forward-auth) whose user must still change a temporary password gets **403** `{ "message": "must_change_password" }` on every API route except the handful needed to finish signing in, and page loads redirect to `/change-password`. Non-browser credentials are not confined this way.

### Route-level gates

| Helper                                                       | Accepts                                                                                                   | Refuses                                                                                                                   |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `server/auth/require-admin.ts:requireAdmin`                  | any user credential whose user is an admin                                                                | 401 for no user or the `system` actor; 403 `Forbidden` for a member                                                       |
| `server/auth/require-user.ts:requireUserId`                  | any user credential                                                                                       | `system` actor and anonymous (route answers 401)                                                                          |
| `server/auth/session-middleware.ts:ownCredentialRefusal`     | `session`, `forward-auth`, `mobile`                                                                       | 403 for `api-key` and `agent`                                                                                             |
| `server/auth/session-middleware.ts:isDelegatedCredential`    | -                                                                                                         | true for `api-key` and `agent`; used to stop delegated credentials from promoting, demoting, disabling or deleting admins |
| `server/mcp/deny-agent.ts:denyIfAgent`                       | -                                                                                                         | 403 inside an MCP agent call (credential-minting routes)                                                                  |
| `server/readarr/require-writer.ts`                           | `requireReadarrCaller`: any credential; `requireReadarrWriter`: `system` or an admin user                 | see [readarr-compat.md](readarr-compat.md)                                                                                |
| `server/first-run/gate.ts:requireSetupAccess`                | anyone while no user exists (with the setup token when `BOOKKEEPRR_SETUP_TOKEN` is set), then admins only | 403 without the setup token before the first account; see [first-run.md](first-run.md)                                    |
| `server/auth/require-series-manager.ts:requireSeriesManager` | admins, and the member who added the series (`series.added_by_user_id`)                                   | 401 for no user or the `system` actor; 403 for other members (series edit, refresh metadata, delete)                      |
| `server/oauth/authorize.ts:requireCookieUser`                | browser session cookie only                                                                               | everything else (OAuth consent)                                                                                           |

Routes with no helper of their own rely on the global gate: any authenticated caller, including the `system` actor, may use them. Examples: `GET /api/downloads`, `GET /api/quality-profiles`, `POST /api/releases/{id}/grab`, `GET /api/series/search`, Discover search/detail, the Readarr `GET` routes.

### 401 versus 403

401 means "no valid credential"; clients (notably the mobile app) treat it as signed out. 403 means "signed in, but not allowed" and must never sign a client out. Wrong-current-password answers on signed-in routes are 403 for the same reason. Every new route must keep this split.

### Rough permission map

- **Admin only:** user management, sign-in settings (OIDC, forward-auth, public URL), the instance API key, notifications, updates, audit log and logs, cloud, jobs list and manual job runs, indexers, download clients, storage, housekeeping, matcher, metadata-source settings, library import and scans, rename, edits and deletes of series added before adders were recorded or by an API-key caller, manual magnet grab, interactive grab of non-matching results, Suwayomi links.
- **Any signed-in user:** library and series reading, adding series (except a Suwayomi link on add), changing, refreshing and deleting the series they added, grabbing a known release, the reader, dashboard, calendar, their own account (profile, password, 2FA, sessions, API keys, AI agents).
- **Read-only to members:** a few settings pages (naming, library sync, download clients) render read-only views.

## Data

- `users`: `username` (the email for local accounts), `email`, `role` (`admin` | `user`), `disabled`, `must_change_password`, `auth_source` (`local` | `oidc` | `forward_auth`), `password_hash` (null for external accounts), OIDC issuer/subject, TOTP columns, `credential_epoch` (bumped to kill signed sign-in tokens), avatar and display name, `last_login_at`.
- Admin changes are written to `audit_events` (`user.create`, `user.update`, `user.delete`, password reset).

## Content-type differences

None.

## Edge cases and invariants

- There is always at least one enabled admin: demote, disable and delete (including deleting your own account) are checked and written under one lock (`server/db/users.ts:updateUserKeepingAnAdmin`, `deleteUserKeepingAnAdmin`); the last admin answers 409.
- An admin cannot disable or delete their own account from Settings > Users (409).
- A personal API key or AI agent can never promote, demote, disable, re-enable or delete an admin (403).
- Disabling a user signs them out everywhere: web sessions, mobile tokens, unredeemed sign-in codes and agent grants are deleted and pending two-factor challenges and remembered devices are invalidated, so re-enabling does not bring them back. Personal API keys are kept but never authenticate while the user is disabled.
- OIDC and forward-auth roles are recomputed from groups on each sign-in (OIDC) or each request (forward-auth), so a manual role change on such an account does not stick unless the groups agree.

## Related

- [authentication.md](authentication.md), [sessions-and-devices.md](sessions-and-devices.md), [api-keys.md](api-keys.md), [mcp-and-oauth.md](mcp-and-oauth.md)
- [docs/api.md - Conventions (authentication modes)](../../api.md#conventions), [docs/api.md - User-management endpoints](../../api.md#user-management-endpoints-admin-only), [docs/use.md - User accounts](../../use.md#user-accounts)
