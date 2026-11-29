# bookkeeprr HTTP API

Reference for the **native** bookkeeprr REST API. This is the surface the bundled UI uses - 144 documented operations across 109 paths today, organized by resource family (plus the 22-operation Readarr-compatible adapter over 15 paths, below). The machine-readable source of truth is the generated OpenAPI document (`src/server/openapi/` in the repo); this file carries the prose, conventions, and quirks.

> **Status:** internal-ish but stable. The shapes documented here mirror what the UI ships against. Inconsistencies that exist for historical reasons are flagged at the bottom rather than papered over - see [Quirks & inconsistencies](#quirks--inconsistencies).
>
> **Readarr compatibility:** a `/api/readarr/v1/*` adapter that maps bookkeeprr resources to Readarr's shapes ships alongside the native API - see [Readarr-compatible surface](#readarr-compatible-surface-apireadarrv1). Compat clients typically authenticate with the `X-Api-Key` header (session cookie also accepted; see [Readarr-compatible surface → Authentication](#authentication-1)).

## Conventions

**Base URL.** Whatever you bound `BOOKKEEPRR_PORT` to - by default `http://localhost:3000`. All paths below are relative to that origin.

**Authentication.** Parallel modes:

- **Personal API key bearer token** (`Authorization: Bearer bkr_…`) - the recommended mode for scripts and API clients. Keys are created under **Account → API keys** and act as the owning user. This is the mode the generated OpenAPI reference advertises.
- **`X-Api-Key` header** - the static system key, used by Readarr-compat clients. Generated under Settings → API Access.
- **Session cookie** (`bookkeeprr_session`) - used by the bundled UI. Created via `POST /api/auth/login`; cleared via `POST /api/auth/logout`. HttpOnly, SameSite=Lax, 30-day rolling expiry. Login with `remember: false` ("Keep me signed in" off) sets it without `Max-Age`, so the browser drops it when it closes; the server-side session lifetime is unchanged. Re-send `remember` on `login/totp`. An internal detail of the UI - don't build API clients on it.

Once any user exists (the first-run wizard's "Create admin" step has completed), **both surfaces** (`/api/*` and `/api/readarr/v1/*`) require **one** of the modes. Bare requests get 401. `/api/health`, `/api/first-run/status`, and `/api/auth/*` stay open; the rest of `/api/first-run/*` then needs an admin (the wizard finishes signed in as the admin it just created).

**Admin-only routes** accept any user credential (personal API key, mobile bearer token, session cookie, forward-auth) and check that user's role: **401** `{ "message": "Unauthorized" }` when there is no signed-in user, **403** `{ "message": "Forbidden" }` for a member. The `X-Api-Key` system key is not a user, so admin-only native routes answer it with **401**; it is the key for the Readarr-compatible surface, where it may also make changes (see [Readarr-compatible surface → Authentication](#authentication-1)). Use an admin's personal API key to script admin routes.

**OpenID Connect (OIDC).** When OIDC is configured in **Settings → Authentication**, the `/login` page renders a "Sign in with …" button below the local form. The browser flow is:

1. `POST /api/auth/oidc/start` → 302 to the IdP's authorization endpoint with PKCE (`code_challenge_method=S256`), `state`, and `nonce`. A short-lived HMAC-signed `bookkeeprr_oidc_pending` cookie carries the verifier and expected state/nonce. Optional `?remember=0` ("Keep me signed in" off) makes the final session cookie a browser-session cookie.
2. The IdP redirects back to `/api/auth/oidc/callback?code=…&state=…`. bookkeeprr validates the ID token (signature, `iss`, `aud`, `exp`, `nonce`), resolves the user by `(oidc_issuer, oidc_subject)`, and either auto-creates them (gated by `allowedGroups`) or reuses the existing row.
3. Admin role is recomputed from `adminGroups` membership on every login. The last-admin guard prevents demoting the only remaining admin.
4. On success: a 30-day rolling `bookkeeprr_session` cookie is set; the user is redirected to the original `?next=` target or `/`.
5. OIDC is auth-only - bookkeeprr never uses the access token for downstream calls and does not store refresh tokens.

The Readarr-compatible `/api/readarr/v1/*` surface passes through the same auth gate as the native surface - a session cookie or `X-Api-Key` both work. OIDC browser login is not in scope for Readarr-compat clients; point them at `X-Api-Key`.

**Forward-auth (reverse-proxy SSO).** When forward-auth is configured in **Settings → Authentication**, bookkeeprr trusts identity headers (`Remote-User` / `Remote-Email` / `Remote-Groups` by default, configurable) on every request - but only when the request's TCP peer address (the connection itself, never `X-Forwarded-For`) matches the configured trusted-proxy list and, when a shared-secret header is configured, the request carries it. First contact creates a real session + sets the `bookkeeprr_session` cookie; subsequent requests in the same session reuse it via the normal cookie path. Forms login at `/login` remains a runtime fallback when forward-auth headers/peer aren't present (e.g., when bookkeeprr is accessed directly via the LAN instead of through the proxy).

Forward-auth is **not** in scope for `/api/readarr/v1/*` clients - they authenticate via `X-Api-Key` (or session cookie) rather than identity headers.

**Audit log.** bookkeeprr persists auth events (login/logout/role-recompute) and admin operations (settings PATCH/PUT, user management) to an `audit_events` table. The table is append-only by convention; housekeeping prunes events older than 30 days (configurable). The bundled UI exposes the events at `/settings/audit` for admins. Pino still emits its operational log lines as usual; they are also written to daily-rotated files under `<CONFIG_DIR>/logs/` for in-UI viewing at `/settings/logs`.

```bash
# Personal API key (Account → API keys) - the recommended client mode
curl -H 'Authorization: Bearer bkr_…' http://localhost:3000/api/series

# Static system key (Settings → API Access) - Readarr-compat clients
curl -H 'X-Api-Key: <key>' http://localhost:3000/api/readarr/v1/system/status

# Session cookie - what the bundled UI does; shown for completeness
curl -c /tmp/cookies.txt -X POST http://localhost:3000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"…"}'
curl -b /tmp/cookies.txt http://localhost:3000/api/series
```

If you're not deploying behind a reverse proxy that handles TLS, the cookie's `Secure` flag won't be set - fine on localhost; for any other deployment, **terminate TLS at a reverse proxy.** See [deploy.md → Hardening](./deploy.md#hardening).

**Content-Type.** Send `Content-Type: application/json` on all writes. Responses are always JSON.

**Status codes:**

| Code | Meaning                                                                              |
| ---- | ------------------------------------------------------------------------------------ |
| 200  | Success (read or update)                                                             |
| 201  | Created (series, downloads, jobs)                                                    |
| 202  | Accepted (long-running job enqueued)                                                 |
| 204  | No content (deletes)                                                                 |
| 400  | Bad request - invalid id, malformed body, Zod validation failure                     |
| 404  | Not found                                                                            |
| 409  | Conflict - UNIQUE constraint violated, already-grabbed, concurrent job in progress   |
| 422  | Foreign-key violation - referencing a row that doesn't exist (e.g. qualityProfileId) |
| 502  | Upstream service failure (qBT, AniList, MangaDex, ComicVine, ABS, Calibre)           |
| 503  | Required service not configured (qBT creds missing, ComicVine API key missing)       |

**Error envelope.** Most errors return `{"error": "human message"}`. A few routes also include `{"detail": "..."}` (the underlying error string) or `{"hint": "..."}` (recovery suggestion). The pattern is not yet uniform - see [Quirks & inconsistencies](#quirks--inconsistencies).

**Masked secrets.** Settings endpoints that hold credentials never return the stored secret. The exact idiom varies per family (the code is the source of truth; the generated OpenAPI spec carries the per-field semantics in each field's description):

- **`"****"` family** - qBT password, ComicVine / Google Books / NYT API keys, MAL Client ID, Prowlarr API key: GET returns `"****"` when a value is stored, `""` when unset. On PUT, **empty string means "leave unchanged"** (MAL/NYT/Prowlarr also accept the literal `"****"` as "leave unchanged"). There is **no null-clear** on this family - these schemas reject `null`; once set, a secret can only be replaced.
- **`"••••••••"` family** - Discord/Apprise webhook URLs, Audiobookshelf API token, Calibre password: GET returns `"••••••••"` when configured, `null` when not. On PATCH, **empty string means "leave unchanged"** and **`null` means "clear"**. For Audiobookshelf/Calibre the `""`-means-keep idiom also applies to the non-secret nullable fields (`baseUrl`, `libraryId`, `username`).
- **Indexer secrets** (Torznab `apiKey`, MAM `mamId` inside `configJson`, private-tracker `passkey`) mask to `""` on GET; `""` on PATCH keeps the stored value.
- **Exception:** `GET /api/settings/api-key` (admin only) returns the static API key in **plaintext** when enabled (the admin UI shows it for copy/paste).

---

## Quick reference

| Resource family      | Endpoints                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Series**           | `GET /api/series` · `POST /api/series` · `GET /api/series/[id]` · `GET /api/series/[id]/chapters` · `GET /api/series/[id]/acquisition` · `PATCH /api/series/[id]` · `DELETE /api/series/[id]` · `GET /api/series/search` · `POST /api/series/search` · `GET /api/series/[id]/releases` · `POST /api/series/[id]/manual-grab`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **Search**           | `POST /api/search/interactive` · `POST /api/search/interactive/grab`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| **Releases**         | `POST /api/releases/[id]/grab`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| **Downloads**        | `GET /api/downloads` · `GET /api/downloads/counts` · `DELETE /api/downloads/[hash]` · `POST /api/downloads/[hash]/pause` · `POST /api/downloads/[hash]/resume` · `POST /api/downloads/pause-all` · `POST /api/downloads/[hash]/retry` · `POST /api/downloads/retry-failed` · `DELETE /api/downloads/history`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **Indexers**         | `GET /api/indexers` · `POST /api/indexers` · `PATCH /api/indexers/[id]` · `DELETE /api/indexers/[id]` · `POST /api/indexers/prowlarr/sync` · `POST /api/indexers/prowlarr/test` · `POST /api/indexers/torznab/caps`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **Quality profiles** | `GET\|POST /api/quality-profiles` · `PATCH\|DELETE /api/quality-profiles/[id]` · `POST /api/quality-profiles/[id]/default`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **Calendar**         | `GET /api/calendar` · `GET`/`POST /api/calendar/feed` · `GET /api/calendar/feed.ics`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| **Library**          | `GET /api/library/summary` · `GET /api/library/search` · `GET /api/library/destination` · `POST /api/library/health-scan` · `GET\|POST /api/library/rename-all` · `GET\|POST /api/library/groups` · `PATCH\|DELETE /api/library/groups/[id]` · `POST /api/library/import/scan` · `POST /api/library/import`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| **Library files**    | `POST /api/library-files/[id]/reroute`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **Reader bookmarks** | `GET\|POST /api/reader/bookmarks/{readableKey}` · `DELETE /api/reader/bookmarks/{readableKey}/{id}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **Book series**      | `GET /api/book-series` · `POST /api/book-series` · `GET /api/book-series/{id}` · `PATCH /api/book-series/{id}` · `DELETE /api/book-series/{id}` · `POST /api/book-series/{id}/members` · `DELETE /api/book-series/{id}/members/{seriesId}` · `POST /api/book-series/{id}/refresh` · `POST /api/book-series/match-candidates` · `POST /api/book-series/convert` · `POST /api/book-series/{id}/match`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **Jobs**             | `GET /api/jobs` · `GET /api/jobs/[id]` · `POST /api/jobs/run`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **Scan**             | `POST /api/scan` · `GET /api/scan/groups` · `POST /api/scan/groups/[dirHash]/match` · `POST /api/scan/groups/[dirHash]/confirm` · `POST /api/scan/groups/[dirHash]/reject`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **Settings**         | `GET\|PUT /api/settings/torrent-client` · `GET\|PUT /api/settings/qbt` (deprecated) · `GET\|PUT /api/settings/suwayomi` + `POST .../suwayomi/test` + `GET .../suwayomi/sources` · `GET\|PUT /api/settings/naming` · `GET\|PUT /api/settings/comicvine` · `GET\|PUT /api/settings/googlebooks` · `GET\|PUT /api/settings/mal` + `POST .../mal/test` · `GET\|PUT /api/settings/nyt` + `POST .../nyt/test` · `GET\|PUT /api/settings/prowlarr` · `GET\|PUT /api/settings/flaresolverr` + `POST .../flaresolverr/test` · `GET\|PUT /api/settings/discover` · `GET\|PUT /api/settings/search-providers` · `GET\|PUT /api/settings/storage` · `GET\|PATCH /api/settings/notifications` · `POST /api/settings/notifications/test` · `GET\|PATCH /api/settings/library-sync/audiobookshelf` · `POST .../audiobookshelf/test` · `GET .../audiobookshelf/libraries` · `GET\|PATCH /api/settings/library-sync/calibre` · `POST .../calibre/test` · `GET\|PATCH /api/settings/api-key` + `POST .../api-key/test` · `GET\|PATCH /api/settings/auto-grab` · `GET /api/settings/housekeeping` + `PATCH .../housekeeping/{jobs,backups,releases,visibility}` · `PATCH /api/settings/updates` · `GET\|PUT /api/settings/public-url` · `GET /api/settings/matcher` + `PATCH .../matcher/{weights,adult-filter,auto-replay}` |
| **Suwayomi**         | `GET /api/suwayomi/links` · `GET /api/suwayomi/unlinked` · `GET /api/suwayomi/thumbnail` · `GET /api/suwayomi/manga/[mangaId]` · `GET /api/suwayomi/match` · `POST /api/suwayomi/links/[seriesId]/{confirm,reject,propose}` · `GET /api/series/[id]/suwayomi/search` · `GET\|PUT\|DELETE /api/series/[id]/suwayomi/link` · `GET /api/series/[id]/suwayomi-cover`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **Connection tests** | `POST /api/torrent-client/test` · `POST /api/torrent-client/test-path` · `POST /api/qbt/test-connection` (deprecated) · `POST /api/comicvine/test-connection`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **Health & wizard**  | `GET /api/health` · `GET /api/first-run/status` · `POST /api/first-run/complete`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **Auth**             | `POST /api/auth/register-first-admin` · `POST /api/auth/login` (+ `login/totp`) · `POST /api/auth/logout` (+ `logout/all`) · `GET\|DELETE /api/auth/me` (+ `me/profile`, `me/notifications`, `me/api-keys`, `me/totp*`) · `POST /api/auth/change-password` · `GET /api/auth/sessions` (+ `DELETE [tokenPrefix]`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **Users**            | `GET /api/users` · `POST /api/users` · `PATCH /api/users/[id]` · `DELETE /api/users/[id]` · `POST /api/users/[id]/reset-password`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

### Auth endpoints

| Method    | Path                                          | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST      | `/api/auth/register-first-admin`              | Create the first admin (allowed only when no users exist). Body `{email, password, setupToken?}` - the email (at most 64 characters) doubles as the username; `setupToken` (or the `X-Bookkeeprr-Setup-Token` header) is required only when the server sets `BOOKKEEPRR_SETUP_TOKEN` (**403** `{message}` otherwise; the first-run routes need the header too while no account exists). **201** `{user}` + session cookie + `bookkeeprr_device` cookie. |
| POST      | `/api/auth/login`                             | `{username, password, remember?}` → set session cookie. When the account has 2FA, returns `{requiresTotp: true, challengeToken}` instead (no cookie yet). 403 when SSO only.                                                                                                                                                                                                                                                                            |
| POST      | `/api/auth/login/totp`                        | `{challengeToken, code, remember?}` - 6-digit TOTP or `xxxx-xxxx-xxxx` recovery code (consumed) → session cookie.                                                                                                                                                                                                                                                                                                                                       |
| POST      | `/api/auth/logout`                            | Revoke current session + clear cookie. Always **204**.                                                                                                                                                                                                                                                                                                                                                                                                  |
| POST      | `/api/auth/logout/all`                        | Sign out everywhere (incl. the caller). Session cookie or mobile Bearer; **403** for a personal API key or agent. **200** `{ok: true, knownDeviceToken?}`.                                                                                                                                                                                                                                                                                              |
| GET       | `/api/auth/me`                                | Returns `{user}` (or `{user: null}` - HTTP 200 - if unauthenticated). `totpEnabledAt` is epoch **ms**. `soleAdmin` is true for the only enabled admin. Also sets the `bookkeeprr_device` cookie on a signed-in browser that has none (see sign-in rate limits).                                                                                                                                                                                         |
| DELETE    | `/api/auth/me`                                | Self-service account deletion. Body `{currentPassword}`; local accounts only. **409** for the only enabled admin.                                                                                                                                                                                                                                                                                                                                       |
| PATCH     | `/api/auth/me/profile`                        | Update `{displayName?, email?}`; `""` clears a field. The email must be a valid address of at most 64 characters (**400** otherwise).                                                                                                                                                                                                                                                                                                                   |
| GET/PATCH | `/api/auth/me/notifications`                  | My notification prefs `{prefs}`; PATCH is a strict partial merge. `pushGrabSuccess`, `pushImportSuccess`, `pushFailure` and `pushUpdateAvailable` (default `true`) choose which events push to the mobile app on my paired phones, independent of the server's Discord / Apprise event toggles. The `event*` flags and `channel` are kept for older app builds and have no effect.                                                                      |
| GET/POST  | `/api/auth/me/api-keys`                       | Personal API keys. POST `{name}` → **201** with the full `bkr_…` key in `plaintext` (shown once); use as `Authorization: Bearer bkr_…`. POST needs your own sign-in: **403** for a personal API key.                                                                                                                                                                                                                                                    |
| DELETE    | `/api/auth/me/api-keys/[id]`                  | Revoke a personal API key.                                                                                                                                                                                                                                                                                                                                                                                                                              |
| GET       | `/api/auth/me/agents`                         | Active AI agent connections: `{ agents: [{ id, name, isManual, access, createdAt, expiresAt, lastUsedAt }] }`.                                                                                                                                                                                                                                                                                                                                          |
| DELETE    | `/api/auth/me/agents/[id]`                    | Revoke an agent connection (**204**; **404** if not yours).                                                                                                                                                                                                                                                                                                                                                                                             |
| POST      | `/api/auth/me/agents/manual-token`            | Body `{ name, days (7, 30 or 90), access (full or read) }` -> **201** `{ id, token, expiresAt }`; the `bkm_...` token is shown once. **422** on invalid values; **403** for a personal API key.                                                                                                                                                                                                                                                         |
| GET       | `/api/mcp/setup-info`                         | `{ mcpUrl, clients: [{ id, name, steps, headless? }] }` connection instructions for Claude Code, claude.ai, Codex, OpenClaw and Hermes.                                                                                                                                                                                                                                                                                                                 |
| POST      | `/api/auth/me/totp/setup`                     | Start 2FA setup: `{secret, otpauthUri, qrCodeDataUrl, recoveryCodes}` - nothing persisted until `/enable`. 409 while 2FA is on.                                                                                                                                                                                                                                                                                                                         |
| POST      | `/api/auth/me/totp/enable`                    | Enable 2FA: echo `{secret, code, recoveryCodes}` back plus `currentPassword`. 403 wrong password, 409 already on, 422 bad code.                                                                                                                                                                                                                                                                                                                         |
| DELETE    | `/api/auth/me/totp`                           | Disable 2FA. Body `{password}`.                                                                                                                                                                                                                                                                                                                                                                                                                         |
| POST      | `/api/auth/me/totp/recovery-codes/regenerate` | Body `{password}` → `{recoveryCodes}` (10 fresh codes, shown once).                                                                                                                                                                                                                                                                                                                                                                                     |
| POST      | `/api/auth/change-password`                   | Voluntary (`{currentPassword, newPassword}`) or forced (`{newPassword}` while `mustChangePassword`) change, plus optional `return_to`, `remember` (omitted = keep the persistence chosen at sign-in). Session cookie or mobile Bearer (**403** for a personal API key or agent). Revokes every other credential; a browser gets a fresh cookie, a phone keeps its token and gets `knownDeviceToken`.                                                    |
| GET       | `/api/auth/devices`                           | List my paired phones (one per signed-in mobile app install): `{devices: [{id, label, createdAt, lastUsedAt, expiresAt, current}]}`; `current` marks the Bearer token of the request.                                                                                                                                                                                                                                                                   |
| DELETE    | `/api/auth/devices/[id]`                      | Sign one paired phone out (its token and refresh token); other devices are untouched. 404 when it is not yours; 403 for a personal API key.                                                                                                                                                                                                                                                                                                             |
| GET       | `/api/auth/sessions`                          | List my sessions; `id` is the first 12 chars of the session id (a hash of the token).                                                                                                                                                                                                                                                                                                                                                                   |
| DELETE    | `/api/auth/sessions/[tokenPrefix]`            | Revoke another session by id prefix. 400 for the current session (use logout); 409 when the prefix is ambiguous; 403 for a personal API key.                                                                                                                                                                                                                                                                                                            |

Auth-mode reality: the gate exempts all of `/api/auth/*`; each handler self-gates. `change-password` and `logout/all` take the session cookie or the mobile app's Bearer token and refuse a personal API key or AI agent with **403** (the X-Api-Key system actor gets 401). A mobile `logout/all` caller's own token is revoked with the rest and the reply carries a fresh `knownDeviceToken` (full if the app sent a valid full one in `X-Bookkeeprr-Device`, else opportunistic) so the phone stays a known device. A mobile `change-password` caller keeps its own token (every other session, token and agent grant is revoked), gets no cookie, and the reply is `{ok: true, knownDeviceToken}` with a fresh full token. Both also revoke every AI agent (OAuth) grant, every mobile bearer token, every mobile push registration (the phone that keeps its token registers again on its next launch) and every unredeemed mobile exchange or QR pair code the user has (personal API keys are not revoked); `logout/all` also replaces the iCal feed link if one was issued, a password change does not; a password change then signs the calling browser back in with a fresh cookie. An admin `POST /api/users/[id]/reset-password` revokes the same set for the target and replaces their feed link; an admin resetting their own password keeps the session or mobile token the request came with. `me`, `me/profile`, `me/api-keys`, `me/totp*`, `me/notifications`, and `sessions` accept any user credential but reject the X-Api-Key "system" actor (credential-minting and credential-revealing calls are narrower, see below) (the mobile app relies on bearer for the sessions and 2FA screens). Errors across this family use the `{ "message": "..." }` envelope.

Re-auth checks: a wrong current password on `DELETE /api/auth/me`, `POST /api/auth/me/totp/enable` (`currentPassword`), `DELETE /api/auth/me/totp`, `POST /api/auth/me/totp/recovery-codes/regenerate` and `POST /api/auth/change-password` answers **403** `{ "message": "..." }` ("Current password incorrect" or "Incorrect password."). 401 is kept for "not signed in", so clients that sign out on 401 keep the session and can show the error inline. Two-factor changes (`me/totp*`: setup, enable, disable, recovery codes) only accept the user's own sign-in, a browser session (cookie or forward-auth) or a mobile Bearer token: a personal API key or an AI agent acting as the user gets **403**. Setup and enable answer **409** while 2FA is already on; the existing secret and recovery codes are never replaced, so re-enrolling an authenticator means turning 2FA off first.

Sign-in rate limits: `POST /api/auth/login`, `login/totp`, `register-first-admin` and the mobile counterparts (`/api/mobile/auth/login`, `login/totp`, `change-password`, `register-first-admin`) share an in-process limiter. Wrong current passwords at `POST /api/auth/change-password`, `DELETE /api/auth/me`, `POST /api/auth/me/totp/enable`, `DELETE /api/auth/me/totp` and `POST /api/auth/me/totp/recovery-codes/regenerate` are limited too (403, then 429 once the budget is used up), but those callers are already signed in, so they answer to a small budget of their own per user (default 5, the known-device budget) instead of the account and IP lockouts: someone guessing at the sign-in form cannot lock a signed-in user out of changing their password or turning off two-factor sign-in. Failed attempts are counted per account (username, case-insensitive; default 5) and per client IP (IPv6 per /56; default 20); attempts still being checked count against the budget, so parallel guesses get no extra tries. Once a budget is used up the key is locked out for 30 seconds, doubling with each further failure up to an hour. Failures of a key that was never locked are forgotten after 15 minutes without a new one; a key that has been locked keeps its count until a day has passed since the lockout ended, so waiting out a lockout does not reset the budget. A locked key answers every attempt (even with the right password) with **429** `{ "message": "Too many attempts. Try again in 30 seconds." }` and a `Retry-After` header in seconds. A locked account refuses every client, whatever its IP, except a **known device**: after a completed sign-in the web login, `login/totp` and `register-first-admin` set a `bookkeeprr_device` cookie (HttpOnly, SameSite=Lax, `Path=/api/auth`, Secure on HTTPS; kept for a year, or only for the browser session when the sign-in had `remember: false`) and the mobile sign-in routes return `knownDeviceToken`, which the app sends back in an `X-Bookkeeprr-Device` header. A valid token for the account being signed in to skips the account and IP lockouts and has its own budget (default 5); an invalid, expired or other user's token is ignored. Clients that signed in before known devices existed are covered without a new sign-in: `GET /api/auth/me` sets the cookie on a browser signed in with a session cookie that carries no valid one (persistent or browser-session as the session was), and `GET /api/mobile/me` adds `knownDeviceToken` to its reply when the app sent no valid `X-Bookkeeprr-Device` header (or one from an older server version that every install of the user shared); both are derived from the existing credential (for the app, its install, which a token refresh keeps), so asking again never yields a fresh failure budget, and one install's wrong guesses never lock out another. Tokens die when the password changes or is reset and on sign out everywhere; `change-password` and `logout/all` hand the calling browser a fresh cookie, and the mobile change-password, a Bearer `change-password` and a Bearer `logout/all` return a fresh `knownDeviceToken`. An IP lockout is strict for public addresses; a private, loopback or CGNAT address over its budget still admits attempts at accounts within their own budget (a reverse proxy missing from the trusted list). A completed sign-in clears the account's count (on a two-factor account, only once the code is accepted; not when a known device signs in during a lockout). A 6-digit code is single-use per account: once a code is accepted (by the web or mobile `login/totp`, or by `POST /api/auth/me/totp/enable`), that code and any code from an earlier 30-second step answer **401** `{ "message": "This code was just used. Wait for the next code and try again." }`, so a code cannot be replayed inside its validity window (signing in on a second device within the same 30 seconds means waiting for the next code). A reused code is not counted as a wrong code against the challenge or the account. Each TOTP challenge token allows 5 wrong codes, then answers **401** `{ "message": "Too many wrong codes. Please sign in again." }` (wrong codes also count toward the account budget). A challenge token also dies when the password changes (or an admin resets it) or the user signs out everywhere before the code is entered (**401** `Challenge token expired or invalid. Please sign in again.`). The client IP is the TCP peer address; only when the peer is a trusted proxy (the forward-auth trusted-proxy list plus `BOOKKEEPRR_TRUSTED_PROXIES`) is it the rightmost `X-Forwarded-For` entry that is not itself a trusted proxy. Login answers `Invalid username or password` for an unknown account and a wrong password alike (same timing); `Account disabled` only after the correct password. Every password field is capped at 1024 characters and sign-in usernames at 320 (**400** above that). Limits are configurable with `BOOKKEEPRR_SIGNIN_*` env vars (see the deploy guide).

Temporary passwords: a browser session (session cookie or forward-auth) whose user has `mustChangePassword: true` can only finish signing in. Every `/api/*` call answers **403** `{ "message": "must_change_password" }` except `POST /api/auth/change-password`, `GET /api/auth/me`, `POST /api/auth/logout` (+ `logout/all`), the sign-in endpoints (`login`, `login/totp`, `oidc/*`, `forward-auth/*`), `/api/health`, the anonymous mobile and OAuth endpoints, and `/api/oauth/authorize/*` (which refuse these users themselves). This stops a temporary password from being turned into a mobile pairing code, personal API key or other credential before it is changed.

AI agents (MCP) act as their user but can never mint credentials: `POST /api/auth/me/api-keys`, `POST /api/auth/me/agents/manual-token`, `POST /api/mobile/pair-code` and `PATCH /api/settings/api-key` return **403** `{ "message": "Not available to AI agents" }` for an agent call.

A personal API key cannot mint, reveal or revoke the user's other credentials either: `POST /api/auth/me/api-keys`, `POST /api/auth/me/agents/manual-token`, `GET`/`POST /api/calendar/feed`, `DELETE /api/auth/sessions/[tokenPrefix]`, `POST /api/mobile/pair-code`, `GET`/`PATCH /api/settings/api-key` and `POST /api/users/[id]/reset-password` on an admin answer **403** `{ "message": "... while signed in, not with an API key ..." }` to a `bkr_` key. A browser session (cookie or forward-auth) and a mobile Bearer token keep working; an AI agent may still revoke a session (the `manage_account_credentials` tool).

### Mobile pairing

`POST /api/mobile/pair-code` mints a single-use pairing code for the signed-in user; the web app renders it as a QR code and the phone redeems it at `POST /api/mobile/exchange` for a bearer + refresh token pair. Only the user's own sign-in works (session cookie, mobile bearer token, forward-auth): a personal API key gets **403** `{ "message": "A pairing code can only be made while signed in, not with an API key or agent." }`, since the code redeems for a mobile bearer token (which the two-factor routes accept); the X-Api-Key "system" actor gets **401**, and a user who must still change a temporary password gets **403** `{ "message": "must_change_password" }`. Response **200** `{code, expires_at}`; the code is valid for 5 minutes.

`POST /api/mobile/pair-code/status` lets the web dialog follow a code it minted. Body `{code}`; same credentials as the mint. Response **200** `{status, device}` where `status` is `pending` (waiting for a phone), `scanned` (redeemed, token being issued), `done` (the phone is signed in), `failed` (redeemed, but no token was issued; a `reason` of `account_disabled`, `must_change_password` or `error` says why) or `expired` (expired, unknown or not yours), and `device` is a label for the phone when known. `POST /api/mobile/exchange` accepts an optional `device_name` string for that label; without one the server guesses the platform from the User-Agent. The same label names the phone under Account > Paired phones. The pairing protocol itself is unchanged.

`POST /api/mobile/pair-code/revoke` revokes a code the caller minted while it is still unredeemed, so a code that was shown stops working as soon as the dialog or screen is closed. Body `{code}` (**400** when missing or over 512 characters); same credentials as the status route (session cookie, mobile bearer token, forward-auth, personal API key; an AI agent gets **403**, the X-Api-Key "system" actor and a disabled user **401**). Revoking can only reduce access, so a personal API key is accepted. Always **200** `{ "ok": true }` whatever happened (unknown, expired, already redeemed or another user's code), so it leaks nothing. An audit event `mobile.pair_code_revoke` is written only when a code was actually deleted, never with the code itself. A redeemed code cannot be revoked; the phone it signed in stays signed in.

`POST /api/mobile/exchange` answers **200** `{token, refresh_token, expires_at}`, **401** `{ "error": "invalid_or_expired_code" }` for an unknown, expired or already used code, and, for a valid code whose user cannot be signed in, **403** `{ "error": "account_disabled" | "must_change_password", "message" }` (no token is issued; `message` is copy the app shows as is). A failure while issuing the token is **500** `{ "error": "token_issue_failed", "message" }`. Unknown codes count against the per-address miss budget described at `POST /api/mobile/auth/refresh` (300 per 15 minutes): past it an unknown code gets **429** `{ "message" }` with `Retry-After` (a valid code always gets through). The code is spent in every case after it was found valid.

The JSON body is optional: `{replaces?: string}`. "Regenerate" passes the code it is replacing, and the server revokes **only that code**, and only if it is still unredeemed and belongs to the same user. An unknown, already redeemed or other user's code is silently ignored and a new code is still minted; other codes of the same user are never touched. An absent, empty or malformed body is treated as `{}`. The code value is never written to the audit log.

### Mobile handshake

`GET /api/mobile/handshake` is anonymous; the mobile app calls it when the user enters a server address. **200** `{server_version, supported_auth_modes, brand, push_enabled, setup_required, admin_exists, setup_token_required, server_id}`. `server_id` is a stable 32-hex id for this server, the same at every address it is reached by (LAN, tailnet, https), so a client can key per-server data; it is derived one-way from the install id. Older servers omit it. `setup_token_required` is `true` when the server sets `BOOKKEEPRR_SETUP_TOKEN`: first-admin setup must then send it as `setupToken`. `setup_required` is `true` until the first-run wizard has been completed (`POST /api/first-run/complete`), so a client can tell a server that still needs setup from one that is ready to sign in to. `admin_exists` is `true` once any account exists: the app offers first-admin setup only when it is `false`, and otherwise goes to sign-in even if the wizard was never finished. Older servers omit both fields, which clients treat as `false` / unknown.

### Mobile version and audit

`GET /api/mobile/version` is anonymous. **200** `{current, min_supported, app_latest, app_store_url, play_store_url}`: `current` is the server version, `min_supported` the oldest app build the server signs in, `app_latest` the newest app build live in both stores (`null` when unknown; the operator can override it with `BOOKKEEPRR_MOBILE_LATEST_VERSION`), and the two store URLs are where the app is installed from. The app shows an update prompt only when it is older than `app_latest`.

`GET /api/mobile/audit/events` (admin) takes `filter` (`all`, `writes`, `logins` or `errors`), `action` (exact action name), `cursor` and `limit`. `nextCursor` is an opaque string (`k:<timestampMs>:<id>` of the last row returned) that pages by position, so events written while the screen is open never repeat rows on the next page; a plain integer cursor (the offset form older builds were given) is still accepted, and a malformed cursor is **400**. Every filter runs in the database, so `total`, `nextCursor` and paging describe the filtered set: `errors` matches actions containing `failure` or `.failed`, `writes` excludes login and logout events, `logins` matches `auth.*`.

### Mobile native sign-in

The app's sign-in forms call these anonymous routes (the proxy exempts them; each self-gates). They return a mobile bearer + refresh pair directly and never create a web session or set a cookie. Each sign-in route accepts an optional `device_name` (a short string without control characters, at most 64): it labels the token under Account > Paired phones; a missing or invalid value is ignored and the User-Agent is used instead. Errors are `{ "message": "..." }`.

- `POST /api/mobile/auth/login` `{username, password, device_name?}` (the username is the email for email accounts; trimmed, case-insensitive). Optional `X-Bookkeeprr-Device` header: the `knownDeviceToken` from an earlier sign-in (see "Sign-in rate limits"). **200** is one of: `{token, refreshToken, expiresAt, knownDeviceToken}` (signed in; keep `knownDeviceToken` in secure storage and send it on later sign-ins); `{requiresTotp: true, challengeToken}` (finish at `/api/mobile/auth/login/totp`); `{mustChangePassword: true, changeToken}` (a temporary password; finish at `/api/mobile/auth/change-password`). **401** `Invalid username or password` for wrong credentials or an unknown account (same message and timing); `Account disabled` only once the correct password was given; **403** when password sign-in is turned off (SSO only); **400** malformed body.
- `POST /api/mobile/auth/login/totp` `{challengeToken, code, device_name?}` (a 6-digit code or a `xxxx-xxxx-xxxx` recovery code, both consumed on use). **200** `{token, refreshToken, expiresAt, knownDeviceToken}`, or `{mustChangePassword: true, changeToken}` for a temporary-password user. **401** wrong code or expired challenge (also after a password change/reset or "sign out everywhere" since the password step); **403** SSO only.
- `POST /api/mobile/auth/refresh` `{refreshToken, device_name?}` (anonymous; `device_name` names an install that has no label yet and never replaces an existing one). **200** `{token, refreshToken, expiresAt}`: a new pair valid 90 days from now for the same install; the old token stops working at once and the old refresh token is single use, except that a replay of the previous refresh token (a lost response) returns another fresh pair: always within 60 seconds, and after that for as long as the new pair has not been used once (a bearer request with it, or its refresh token presented). **401** `{ "error": "invalid_refresh_token" }` for an unknown, expired or spent refresh token (a token from before the previous one, or the previous one presented after the new pair was used and 60 seconds passed, which also signs the install out) or a disabled account. **401** `{ "error": "invalid_refresh_token", "code": "sso-lifetime", "message" }` when the install belongs to an OIDC or forward-auth account and its 7-day lifetime has ended: the app says to scan a new code. Refresh before the token expires to stay signed in. For accounts that sign in through OIDC or forward-auth the token and its refreshes are capped at 7 days from the install; after that the app must pair again (the response fields are unchanged, `expiresAt` is simply earlier). Bad tokens count against a per-address miss budget of its own (much larger than sign-in's, 300 per 15 minutes, with no escalating lockout, so phones sharing a proxy address are not locked out; the same bad token repeated is cut off after 10): **429** `{ "message" }` with `Retry-After`. The budget is checked only for a token that is not found, so a valid refresh token always gets through.
- `POST /api/mobile/auth/logout` (Bearer): deletes the calling token, so the app's sign-out also ends it on the server. Optional JSON body `{device_token}`: also removes this install's push registration (locally, then on the cloud relay when no other account on this server now holds the token, best effort with a 5 second limit), so the phone stops receiving the account's notifications. The token is revoked before the push cleanup, so a slow relay never keeps it alive. **200** `{ok: true}`; **401** when the token is missing or no longer valid.
- `POST /api/mobile/push/register` (Bearer) `{device_token, platform}` registers this install for pushes to the calling account; a token belongs to one account at a time, so registering it removes it from any other account. `DELETE /api/mobile/push/register/{deviceToken}` (Bearer) removes it (**204**).
- `POST /api/mobile/auth/change-password` `{changeToken, newPassword, device_name?}`. The change token lives 10 minutes and is bound to the temporary password it was issued for: it is spent atomically on first use, and an admin password reset in between invalidates it. **200** `{token, refreshToken, expiresAt, knownDeviceToken}`; the user's other sessions, mobile tokens, AI agent connections and known devices are revoked, as with the web change. **401** expired, used, superseded (password reset since) or wrong kind of token; **400** password policy (8 to 1024 characters).
- All four are rate limited like the web sign-in (see "Sign-in rate limits" above): **429** `{message}` + `Retry-After`. A TOTP challenge dies after 5 wrong codes (**401**).
- `POST /api/mobile/auth/register-first-admin` `{email, password, setupToken?, device_name?}`: the phone's "set it up here" path. Same rules as `POST /api/auth/register-first-admin` (only while no users exist, **409** afterwards; the email doubles as the username) but **201** is `{token, refreshToken, expiresAt, knownDeviceToken}` instead of a session cookie. The app then finishes setup with its bearer token (`/api/first-run/*`, which needs the admin's credentials once an account exists, plus qBittorrent and Suwayomi settings).

`GET /api/mobile/me` (Bearer) returns the signed-in user's `{id, username, email, displayName, role, avatarUrl}` (`avatarUrl` is `/api/auth/me/avatar/{userId}?v=<updatedAt epoch ms>`, or `null` without an avatar; every `avatarUrl` in the API carries that version, which changes on upload and removal, and the unversioned URL still works); when the request carries no valid `X-Bookkeeprr-Device` header for that user and the account has a local password, it also returns `knownDeviceToken`, which the app keeps like the one sign-in returns.

Single sign-on from the app opens `GET /api/auth/oidc/start?return_to=bookkeeprr://auth/callback` in the system's in-app browser; the callback redirects to `return_to` with an exchange code (see below). QR sign-in never opens a browser.

### Mobile sign-in hand-off (`return_to`)

The mobile app signs in by opening the web sign-in page in an in-app browser with `?return_to=bookkeeprr://...`. The routes below accept that `return_to` in the body. It must start with `bookkeeprr://` (max 2048 chars) and carry no fragment (`#`), whitespace or control characters; anything else is **400** `{ "error": "invalid return_to scheme" }`, checked before any side effect. On success the JSON response carries `redirect_to`: the `return_to` URL with `?exchange=<code>` (or `&exchange=`) appended. The page navigates to it, and the app trades the one-time code (60 seconds) at `POST /api/mobile/exchange` for its tokens.

- `POST /api/auth/login`, `POST /api/auth/login/totp`: `redirect_to` on success. A no-JS form post (`Accept: text/html`) gets a real **302** to it instead. **Temporary passwords:** when the user has `mustChangePassword: true`, the response has no `redirect_to` (the session cookie is still set); the client asks for a new password first.
- `POST /api/auth/change-password`: send the same `return_to`. When the call clears a forced change, the **200** is `{ "ok": true, "redirect_to": "bookkeeprr://...?exchange=..." }`. A voluntary change never returns `redirect_to`.

### User-management endpoints (admin-only)

| Method | Path                               | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------ | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/users`                       | List users (no `passwordHash` in response).                                                                                                                                                                                                                                                                                                                                                                                               |
| POST   | `/api/users`                       | Create a user: `{username (the email, at most 64 characters), password, role, mustChangePassword?, displayName?}`. **409** `An account with this email already exists`. `displayName` is optional (max 80, trimmed; blank or `null` leaves it unset). Force-change is always on for AI agents and personal API keys, and both get **403** for `role: "admin"`.                                                                            |
| PATCH  | `/api/users/[id]`                  | Update `role` or `disabled`. **409** when it would demote or disable the last enabled admin. **403** for a personal API key or AI agent promoting to admin, or demoting, disabling or re-enabling an admin.                                                                                                                                                                                                                               |
| DELETE | `/api/users/[id]`                  | Delete a user. **409** for yourself or the last enabled admin. Cascades sessions. **403** for a personal API key or AI agent deleting an admin.                                                                                                                                                                                                                                                                                           |
| POST   | `/api/users/[id]/reset-password`   | Admin resets a user's password + forces change. Revokes sessions, mobile tokens, pending exchange / pair codes, AI agents (not personal API keys); resetting your own keeps the current session or token; a personal API key or AI agent gets 403 for any admin target. With an AI agent or personal API key the change is always forced. **409** for a single sign-on or reverse-proxy account (no local password).                      |
| POST   | `/api/users/[id]/reset-two-factor` | Turn two-factor off for a user who lost their authenticator and recovery codes (secret and recovery codes cleared, pending two-factor steps and remembered devices invalidated). Admin's own sign-in only: a personal API key or AI agent gets **403**. **200** `{ok: true}`; **409** when two-factor is not on or the target is the caller's own account (use Account > Security, which asks for the password). Audited as `totp.reset`. |
| POST   | `/api/users/[id]/unlock-sign-in`   | Clear the sign-in lockout of one account (and of its known devices and signed-in password checks) so the user can sign in again at once; per-IP lockouts stay. **200** `{ok: true, wasLocked}`. Audit-logged as `user.unlock_sign_in`. **403** for a personal API key or AI agent unlocking an admin. A server restart also clears every lockout.                                                                                         |

### Auth (OIDC) endpoints

| Method | Path                      | Purpose                                                                                                                             |
| ------ | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/auth/oidc/info`     | Public; returns `{enabled, buttonLabel, localDisabled}` so `/login` can render.                                                     |
| POST   | `/api/auth/oidc/start`    | Begins the auth-code flow; sets pending cookie; 302 to the IdP. `GET` does the same (the mobile app opens it in an in-app browser). |
| GET    | `/api/auth/oidc/callback` | Receives the IdP redirect; exchanges code; sets session cookie.                                                                     |
| GET    | `/api/auth/oidc/config`   | Admin-only; returns masked config (`clientSecret = '••••••••'`).                                                                    |
| PATCH  | `/api/auth/oidc/config`   | Admin-only; merge-update. Empty-string secret keeps; `null` clears. **403** for a personal API key or AI agent.                     |
| POST   | `/api/auth/oidc/test`     | Admin-only; tests discovery + returns resolved endpoints. **403** for a personal API key or AI agent.                               |

**SSO only.** `localLoginDisabled` on the OIDC config (`PATCH /api/auth/oidc/config` `{"localLoginDisabled": true}`; always present on `GET`, `false` when never set) turns password sign-in off. Saving `true` is **400** `{message}` unless the merged config has OIDC enabled with issuer, client id and secret; a save that leaves OIDC unconfigured (disabling it, clearing the secret) resets it to `false`. While it is in effect (setting on, OIDC configured, and the `BOOKKEEPRR_ALLOW_LOCAL_LOGIN` break-glass env var not set), `POST /api/auth/login` and `POST /api/auth/login/totp` return **403** `{ "message": "Password sign-in is turned off on this server. Use single sign-on." }` before checking credentials, `GET /api/auth/oidc/info` reports `localDisabled: true`, and `GET /api/mobile/handshake` leaves `password` out of `supported_auth_modes`. Sessions that already exist, QR pairing, mobile bearer tokens, API keys and forward-auth are unaffected.

### Auth (Forward-auth) endpoints

| Method | Path                              | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------ | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| POST   | `/api/auth/forward-auth/validate` | Admin-only; given a candidate `trustedProxies` + `userHeader` (and optional `secretHeaderName` / `secretValue`; a blank or masked value uses the stored secret), returns whether the current request would pass forward-auth's checks: `peerIp` (the TCP peer, which must be the proxy's own address), `clientIp`, `peerInTrustedProxies`, the user header, `secretHeaderRequired` and `secretHeaderMatches`.                                                            |
| GET    | `/api/auth/forward-auth/config`   | Admin-only; returns `{config, proxyWarning}`. `secretValue` is masked (`"••••••••"`, `""` when unset). `proxyWarning` is `{peerIp, detectedAt}` when a private address sent `X-Forwarded-For` without being a trusted proxy (a reverse proxy missing from the list, so every client shares its IP), else `null`. `peerIp` is the TCP peer (never a forwarded entry); of several such peers, the one with the most such requests. It clears once that address is trusted. |
| PATCH  | `/api/auth/forward-auth/config`   | Admin-only; merge-update. `secretValue`: `""` or the mask keeps the stored secret, `null` clears it together with `secretHeaderName`; 400 when only one of the two would be set. When `enabled` transitions `false → true`, server re-runs the validate check (including the shared secret) and returns 422 with a diagnostic if it fails. Needs the admin's own sign-in: a personal API key or AI agent gets 403 for any change.                                        |

### OAuth discovery and client registration

Anonymous endpoints used by agent clients (the MCP server sign-in flow; client setup in [docs/mcp.md](mcp.md)). URLs in the documents use the public origin (see `GET /api/settings/public-url`).

| Method | Path                                                                                        | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------ | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GET    | `/api/oauth/metadata/authorization-server` (also `/.well-known/oauth-authorization-server`) | RFC 8414 authorization server metadata: PKCE `S256` only, public clients (`none`), scopes `read` and `write`; the authorization response includes `iss` (RFC 9207).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| GET    | `/api/oauth/metadata/protected-resource` (also `/.well-known/oauth-protected-resource`)     | RFC 9728 metadata for the MCP endpoint (`/api/mcp`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| POST   | `/api/oauth/register`                                                                       | RFC 7591 dynamic client registration. Body `{ client_name?, redirect_uris (1-10), client_uri?, logo_uri?, token_endpoint_auth_method? = "none", ... }`; returns **201** `{ client_id, client_id_issued_at, client_name, redirect_uris, grant_types, response_types, token_endpoint_auth_method }` and never a secret. **400** `invalid_client_metadata` / `invalid_redirect_uri`; **429** after 20 registrations per IP per hour. Redirect URIs: https, loopback http, or a custom scheme; no fragments. `client_uri` and `logo_uri` must be https URLs. CORS enabled.                                                                                       |
| POST   | `/api/oauth/token`                                                                          | Unauthenticated (public clients + PKCE); form-encoded or JSON. `grant_type=authorization_code` with `code`, `redirect_uri`, `client_id`, `code_verifier` (optional `resource`), or `grant_type=refresh_token` with `refresh_token`, `client_id` (rotates the refresh token). Returns `{ access_token, token_type: "Bearer", expires_in, refresh_token, scope }` (`scope` is `read` or `read write`; access tokens last 1 hour, capped at the grant expiry). Errors: `{ error, error_description }` with `invalid_request`, `invalid_client` (**401**), `invalid_grant`, `unsupported_grant_type`; **429** past 120 requests per minute per IP. CORS enabled. |
| POST   | `/api/oauth/revoke`                                                                         | RFC 7009; form `token` (access or refresh). Revokes the whole grant; always **200**, even for unknown tokens. CORS enabled.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| GET    | `/api/oauth/authorize/request`                                                              | Consent page data. Cookie session only (bearer and API keys get **401**). Query: the OAuth authorization request (`client_id`, `redirect_uri`, `response_type=code`, `code_challenge`, `code_challenge_method=S256`, `state`, `scope`, `resource`). **200** `{ client: { name, redirectHost, clientUri }, requestedAccess, user, durations }`; **400** `{ error, description, redirectable }`; **403** `must_change_password`.                                                                                                                                                                                                                               |
| POST   | `/api/oauth/authorize/decision`                                                             | Cookie session plus an `Origin` header equal to the public origin (else **403**). Body: the request params in camelCase plus `decision` (`approve` or `deny`), `days` (7, 30 or 90) and `access` (`full` or `read`); **422** on invalid values. Returns `{ redirectTo }` with `code`, `state`, `iss` or `error=access_denied`.                                                                                                                                                                                                                                                                                                                               |

### MCP endpoint

`GET`/`POST`/`DELETE /api/mcp` is the Model Context Protocol endpoint (Streamable HTTP, stateless JSON-RPC) for AI agents. It accepts only agent access tokens (`Authorization: Bearer bkm_...`) issued by the OAuth flow above; personal API keys, mobile tokens, session cookies and `X-Api-Key` get **401** `{ "error": "invalid_token" }` with a `WWW-Authenticate: Bearer resource_metadata="<origin>/.well-known/oauth-protected-resource/api/mcp"` challenge. CORS is enabled (`OPTIONS` preflight, `Access-Control-Expose-Headers: WWW-Authenticate, Mcp-Session-Id`) for browser-based clients. Agent tokens are not accepted anywhere else in the API. Tools, setup and permissions are described in [docs/mcp.md](mcp.md).

### Audit endpoints

| Method | Path                           | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------ | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/audit/events`            | Admin-only; paginated audit-event query (`limit` up to 200, `offset`, or the keyset cursor `before=<timestampMs>:<id>` returning only events older than that row, so new events never shift later pages; `total` counts the whole filtered set) with filters: `action` (exact), `actionPrefix` (comma-separated, any matches), `q` (free text over action, actor, target, metadata and IPs), `actorUserId`, `from`, `to`. |
| GET    | `/api/audit/logs/files`        | Admin-only; lists daily-rotated log files (name, sizeBytes, mtime).                                                                                                                                                                                                                                                                                                                                                       |
| GET    | `/api/audit/logs/files/[name]` | Admin-only; paginated tail of a log file (path-traversal guarded).                                                                                                                                                                                                                                                                                                                                                        |

---

## Series

bookkeeprr models media as a series with N volumes and M chapters. The five content types each have a tailored creation shape but share the read/update/delete surface.

### `GET /api/series`

List series with pagination.

**Query:** `page` (int ≥ 1, default `1`) · `limit` (int ≤ 100, default `20`) · `sort` (`added_at:desc` | `added_at:asc` | `title:asc`, default `added_at:desc`) · `q` (optional title filter, case-insensitive substring match on the English title)

Each row is the series record plus enrichment: `title` (first non-null of english/romaji/native), `monitored` (bool), `volumes` / `downloaded` (counts; `downloaded` is volumes with a file), `downloadedChapters` (distinct chapters with a file of their own, for manga and comics grabbed chapter by chapter; `0` when none), `readState` (`unread` | `reading` | `finished`, per current user), `health` (`complete` | `missing` | `downloading` | `error`), `primaryFormat` (uppercase extension most common among the series' files, ties broken by total bytes, e.g. `"EPUB"`; `null` when the series has no files), `sizeBytes` (total bytes of the series' files; `null` when no files), `newestReleaseAt` / `newestLabel` (the "new this week" marker: when the newest grabbed release landed on disk, ISO 8601, and what it was, e.g. `"Vol 14"`, `"Issue 57"` for comics, `"Ch 120"` for chapter files; only files imported from a grabbed release within the last 7 days of server time count, files adopted from disk never do; both `null` when nothing is new, and `newestLabel` is `null` when the file has no volume or chapter, e.g. a single ebook), `lastFileAt` (when a file for the series last landed on disk from any source, ISO 8601, for the "Recently updated" sort; `null` when it has no files), and the library-group fields `groupId` (int | null) / `groupPath` (display path, ancestor names joined with `" / "` - e.g. `"Engineering / Architecture"`; `""` when ungrouped).

**200:**

```json
{
  "rows": [/* SeriesRow */],
  "total": 412,
  "page": 1,
  "limit": 20
}
```

### `POST /api/series`

Create a series. Open to every signed-in user (only `suwayomiLink` is admin only). The creating user is stored as `addedByUserId` and may then change, refresh and delete the series like an admin. The request body is a union discriminated on `contentType` (omitted means `manga`); each arm has its own fields. Common fields: `qualityProfileId` (required), `monitoring` (`all` | `missing` | `future` | `none` | `auto`, default `all`; ebooks and audiobooks store only `all` or `none`, any other value becomes `all`). `auto` is resolved by the server when the series is created, from the body's `status` (default `releasing` where optional) and `totalVolumes` (always 1 for a single ebook and an audiobook): a finished or cancelled series, or a known total of 1 or less, becomes `all`; anything else becomes `future`. The stored and returned `monitoring` is always one of the four concrete modes. A series that resolved to `future` keeps `monitoringAuto: true` on its row, and when metadata later shows it finished, cancelled or a single volume it is re-resolved to `all` (and a release search is queued) instead of being switched off; once it resolves to `all`, or any `PATCH` sets `monitoring`, `monitoringAuto` is `false` again, and an optional `groupId` to file the new series under a [library group](#library-groups) (**422** when the group doesn't exist). `rootPath` is optional on the manga, comic and light novel arms and kept for older clients; the web app no longer sends it (the server derives `<library dir>/<title>`, the library dir being what [`GET /api/library/destination`](#get-apilibrarydestination) returns) and not accepted on the ebook and audiobook arms (always `<mediaRoot>/<type folder>/<author>/<title>`).

| `contentType`  | Identifiers                                                      | Required title fields | Background jobs                                                                                                                                                                                                                                                     |
| -------------- | ---------------------------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `manga`        | optional `anilistId`, `malId`, `mangadexId`; `status` required   | none                  | AniList id (or no AniList/MAL id): `metadata_hydrate`, which for a manga without an AniList id hands off to `mangadex_volume_hydrate` + `mangadex_chapter_sync`. MAL id without AniList id: `mal_hydrate`. Optional `granularity` (`volume` default, or `chapter`). |
| `comic`        | `comicvineId`                                                    | `titleEnglish`        | `comicvine_hydrate` (issues become chapter rows). Optional `publisher`, `startYear`.                                                                                                                                                                                |
| `light_novel`  | `anilistId` or `novelUpdatesSlug` (at least one)                 | `titleEnglish`        | `metadata_hydrate` + `googlebooks_hydrate`, plus `novel_updates_hydrate` with a slug. A NovelUpdates-only novel is filled from the NovelUpdates page at create time. Optional `author`.                                                                             |
| `ebook` single | `olid` (OpenLibrary work key); optional `isbn`                   | `title`               | `flow: "single"` - a 1-volume series. `ebook_hydrate` + `book_series_detect`.                                                                                                                                                                                       |
| `ebook` series | `olid`; optional `isbn`                                          | `title`               | `flow: "series"` - `totalVolumes` (1-200) required. Same jobs as single.                                                                                                                                                                                            |
| `audiobook`    | optional `asin` (without it the audiobook is keyed by its title) | `title`               | `audiobook_hydrate` + `book_series_detect`. Optional `narrator`, `runtimeMinutes`.                                                                                                                                                                                  |

Every arm also enqueues `series_release_search` unless `monitoring` is `none`, so the Releases tab fills in right away. Monitored manga and comics also get a Suwayomi link proposal when Suwayomi is configured (unless `suwayomiLink` was sent).

**Example (manga):**

```bash
curl -X POST http://localhost:3000/api/series \
  -H 'Content-Type: application/json' \
  -d '{
    "contentType": "manga",
    "anilistId": 105778,
    "titleEnglish": "Chainsaw Man",
    "titleRomaji": "Chainsaw Man",
    "coverUrl": "https://...",
    "status": "releasing",
    "rootPath": "/media/comics/Chainsaw Man",
    "qualityProfileId": 1,
    "monitoring": "all",
    "granularity": "chapter"
  }'
```

**201:** the full series object (including `groupId` / `groupPath`) - except the `light_novel` branch, which returns just `{ "id": 7 }` (see [Quirks](#quirks--inconsistencies)). **409** `{ "error": "series already exists", "detail", "id"? }` when a series with the same `anilistId`, `malId`, `comicvineId`, `olid` (OpenLibrary id) or `asin` is already in the library, or (checked before anything is created) a manga with the same `mangadexId`, a light novel with the same `novelUpdatesSlug`, an ebook with the same Google Books volume (`olid` of the form `gb:<id>`), or an audiobook sent without `asin` whose title and author match an existing audiobook (case-insensitive); `id` is that existing series when it can be identified, so clients can offer to open it. **422** if `qualityProfileId` or `groupId` doesn't resolve.

**Join a collection on create.** The `ebook` and `audiobook` bodies accept an optional `bookSeriesId`: after the title is created it joins that collection as a manual member, with the same move semantics as [`POST /api/book-series/{id}/members`](#post-apibook-seriesidmembers) (a title lives in one collection, so it leaves any other). It is **admin only** (**403** `{ "message" }` for a member, nothing created). **404** `{ "error", "code": "book-series-not-found" }` for an unknown id and **422** `{ "error", "code": "book-series-content-type-mismatch" }` when the collection holds the other content type; nothing is created in either case. **400** when sent on another content type. The 201 body is the series object plus `bookSeries: { "id", "name", "position": null, "linkSource": "manual", "moved": [{ "fromBookSeriesId": 3 }] }`. Add from a collection page's missing-book card to pass it.

**Link to Suwayomi on create.** The `manga` and `comic` bodies accept an optional `suwayomiLink` (same shape as the [`PUT /api/series/[id]/suwayomi/link`](#suwayomi-series-links) body: `sourceId`, `sourceName`, `mangaId`, `mangaTitle`, `mangaUrl`, optional `thumbnailUrl`, `chapterCount`, `switchToChapters`, `ownedThroughChapter`). It is **admin only**: a non-admin gets **403** and nothing is created. A malformed link (the Local source `"0"`, or `ownedThroughChapter` without `switchToChapters: true`) is **400** before anything is created. When present, the link replaces the automatic proposal. The 201 body is the series object plus `suwayomiLink`: `{ "ok": true, "pollJobId": 12, "needsGranularityChoice": false }` when linked, or `{ "ok": false, "error": "needs-granularity-choice", "ownedVolumeFiles": 0 }` when the series was created but the link was not made (a volume-granularity series needs the granularity choice; pass `granularity: "chapter"` or `switchToChapters: true`). When the link is made and the series' `coverUrl` is empty or an admin-only `/api/suwayomi/thumbnail` URL, it is set to `/api/series/<id>/suwayomi-cover`, which every signed-in user can load. Other content types ignore `suwayomiLink`.

### `GET /api/series/[id]`

Fetch one series.

**200:** full series object plus enrichment (`title`, `monitored`, `volumes`, `downloaded`, `volumesList`, `groupId` / `groupPath`). Also includes `hydrating: boolean` - `true` while any background job (metadata/volume hydrate, chapter sync, import) is still active for this series. Clients should poll at ~4 s until `hydrating` flips false to pick up freshly-enriched covers/volumes.

Each `volumesList` entry also lists `libraryFiles` (`[{ "id", "format", "sizeBytes" }]`: every volume-level file, oldest first; `libraryFileId` is the first; older servers omit it). Each entry has `status`: `imported` (has a file), `downloading` (an active grab covers it; `downloadPct` 0-100 when the client reports progress, else `null`), `unaired` (release date in the future) or `wanted` (missing). `files` summarises the library files: `{ "count": 12, "sizeBytes": 2147483648, "format": "CBZ" }` (`format` lists up to two extensions, `null` with no files). `currentDir` is where the files actually live (derived from the tracked files; `rootPath` when there are none). `suwayomiConfigured` is `true` when a Suwayomi server is set up. Ebook and audiobook titles also carry `bookSeries`: `{ "id": 7, "name": "Saga", "position": 2, "linkSource": "manual" }`, the collection the title belongs to, or `null` when it is in none (absent for other content types; older servers omit it). **400** invalid id. **404** not found.

### `GET /api/series/[id]/chapters`

The series' chapters in order, for the signed-in user (session or Bearer).

**200:** `{ "chapters": [{ "id": 31, "number": "12", "numberSort": 12, "title": "Chapter 12", "released": "2024-03-11", "volumeNumber": 2, "present": true, "downloading": false, "loose": false, "read": true, "fileId": 7 }] }`. `present` is true when the chapter has its own file, a volume file holds it, or it is covered by `ownedThroughChapter`. A volume file holds a chapter when the chapter belongs to that volume and the file is an ordinary volume file (it holds every chapter of its volume) or a bundled volume file that lists the chapter; a bundle made before the chapter was mapped to the volume does not hold it, so that chapter reads as missing. `loose` marks a chapter file that is not inside a volume file yet. `read` is the current user's read flag (toggle with `POST /api/series/[id]/chapters/[chapterId]/read`). `fileId` is the library file to open: the chapter's own file, else the volume file that holds it (same rule), else `null`. `libraryFiles` (`[{ "id", "format", "sizeBytes" }]`) lists every file the chapter owns itself (not the volume file that holds it), oldest first, `[]` when none; use it to re-route a chapter file. **400** invalid id. **401** no signed-in user. **404** not found.

### `GET /api/series/[id]/acquisition`

Live acquisition state for each volume (or chapter, on chapter-granularity series), for the signed-in user (session or Bearer). Sent with `Cache-Control: no-store`; poll it while a series is acquiring.

**200:** `{ "seriesId": 7, "unitTargeting": "exact", "seriesDownloads": 0, "monitoring": "future", "futureFloor": 4, "jobs": { "searching": false, "importing": false, "hydrating": false }, "units": [{ "unitId": 31, "kind": "volume", "number": 2, "state": "downloading", "progress": 0.42, "speedBps": 2400000, "etaSeconds": 95, "releaseTitle": "Series v02", "client": "qbittorrent", "downloadId": 12, "updatedAt": "2026-11-22T10:00:00.000Z" }], "counts": { "owned": 1, "total": 5, "inFlight": 1 } }`. `state` is one of `owned`, `importing`, `downloading`, `queued`, `searching`, `missing`, `upcoming`, `unmonitored`. `progress`, `speedBps`, `etaSeconds`, `releaseTitle`, `client` (`qbittorrent` | `suwayomi` | `rtorrent`), `downloadId` and `updatedAt` are `null` when the unit has no active download or the client does not report them. `unitTargeting` is `exact` when grabs name specific units and `series` when a grab covers the whole series; `seriesDownloads` is the number of live downloads that name no unit (`0` when `unitTargeting` is `exact`). `monitoring` is the series' monitoring mode and `futureFloor` its `future` floor (`null` in other modes, or while no floor is frozen yet). Under `future` (and under `none`), a unit that is not owned and has no live download is `unmonitored` when it is numbered at or below the floor (or the floor is `null`); a unit with a live download keeps its live state, and a unit with a future release date stays `upcoming`. `jobs.importing` is also true while an import job is active for the series. **400** invalid id. **401** no signed-in user (the system `X-Api-Key` included). **404** not found.

### `PATCH /api/series/[id]`

**Admins and the member who added the series** (its `addedByUserId`; series without one, added before this was tracked or by an API-key caller, are admin only): **401** `{ "message": "Unauthorized" }` when not signed in, **403** `{ "message": "Forbidden" }` for any other member. Partial update. Body is strict (extra fields rejected). Updatable: `titleEnglish`, `titleRomaji`, `titleNative`, `mangadexId`, `status`, `coverUrl`, `description`, `totalVolumes`, `totalChapters`, `rootPath`, `monitoring`, `granularity`, `ownedThroughChapter`, `qualityProfileId`, `extraSearchTermsJson`, `groupId`. `ownedThroughChapter` (number >= 0, or `null` to clear) applies to chapter-granularity series: every known chapter numbered at or below it counts as owned (covered by volume files) for auto-grab, missing-search and the release views. Series rows carry it (`null` when unset). Series rows (`GET /api/series`, `GET /api/series/[id]`) also carry `futureFloor` (`number | null`): under `monitoring: "future"`, only units numbered above it are grabbed automatically. It is the highest unit number known when `future` takes effect (or the newest owned unit if higher), stays `null` until metadata lists units (no automatic grabs until then), is cleared when monitoring leaves `future`, and is read-only (set by the server when monitoring changes).

Any `monitoring` value clears `monitoringAutoDisabledAt` (series rows carry it: the time `future` monitoring was switched automatically because the series finished, was cancelled or turned out to be a single book - to `none`, recorded as a `series.monitoring_auto_disabled` audit event, or to `all` for a series added with `auto`, recorded as `series.monitoring_auto_resolved`; null otherwise). For ebooks and audiobooks (single books) `monitoring` is stored as `all` or `none` only: `missing` is saved as `all` and `future` as `none`. Changing `monitoring` to any value other than `none` also queues a release search for the series (skipped when one is already pending), so units that just became monitored are picked up. `groupId` moves the series into a [library group](#library-groups) (`null` ungroups it). The move is validated before any other field is applied - **422** when the group doesn't exist, and nothing is written. **200:** the updated series row including `groupId` / `groupPath`. When a title or the group changed, the row also carries `misplacedFiles`: how many tracked files a rename (`POST /api/series/[id]/rename`) would now move. Nothing moves until a rename runs; clients offer a "Rename files" prompt when it is above 0.

### `DELETE /api/series/[id]`

**Admins and the member who added the series** (as for `PATCH`): **401** when not signed in, **403** `{ "message": "Forbidden" }` for any other member (deleting with `deleteFiles` removes files from disk). Permanent. Cascades to volumes, chapters, releases, downloads, library_files rows.

**Query:** `deleteFiles` (`true` | `false`, default `false`). When `true`, the series' files are also deleted from disk and its torrents are removed from qBittorrent with their data (best-effort - a qBittorrent failure is recorded in the audit log but never blocks the delete). The series folder is removed recursively when it lies strictly inside the content type's library root and no other series tracks files inside it; otherwise each tracked file is unlinked individually and parent folders are left alone. Missing files are skipped, so retrying after a partial failure is safe.

**204** on success. **400** invalid id or malformed `deleteFiles`. **500** disk deletion failed - the series is NOT deleted so the operation can be retried.

### `GET /api/series/search`

Federated metadata search.

**Query:** `q` (required) · `contentType` (`manga` | `comic` | `light_novel` | `ebook` | `audiobook`, default `manga`)

**200:** shape depends on type. Manga returns `{ contentType, hits: [...] }`. Comic/LN/ebook/audiobook return `{ contentType, results: [...] }`. The per-type element shape mirrors each provider's hit row (AniList, ComicVine, OpenLibrary, iTunes). The audiobook branch searches iTunes (Audnex has no title-search endpoint), so each hit's `asin`, `narrator`, and `runtimeMinutes` are `null` - the add flow creates the series without an ASIN (`AudiobookBody.asin` is optional) and hydrates by title.

**502** upstream provider failure. **503** ComicVine not configured (only on `contentType=comic`).

### `POST /api/series/search`

Legacy body-based form of the manga search (AniList with MangaDex completion fallback). Prefer `GET /api/series/search?contentType=manga`.

**Body:** `{ "query": "chainsaw man" }`

**200:** `{ "hits": [...] }` (AniList hit rows, no `contentType` discriminator). **400** empty/missing query. **502** upstream failure.

### `GET /api/series/[id]/releases`

List candidate releases for a series, annotated with ownership.

**200:**

```json
{
  "releases": [
    {
      "id": 42,
      "title": "[Group] Chainsaw Man v01 (2019) (Digital)",
      "indexerGuid": "nyaa-1234567",
      "seeders": 12,
      "leechers": 1,
      "sizeBytes": 134217728,
      "score": 87,
      "ownership": "none"
    }
  ]
}
```

`ownership` is `"none" | "downloading" | "in-library"`. `suwayomiStale` is `true` for a Suwayomi release that cannot be grabbed (not from the series' confirmed link, the series has none, or the series is volume-based with no chapters mapped to volumes); it is `false` for every other release. Capped at 200 rows: the highest-scored first (unscored last), newest first among equal scores.

### `POST /api/series/[id]/manual-grab`

Grab a user-supplied magnet link or `.torrent` file for this series, bypassing the indexers. The download flows through the normal pipeline (qBittorrent → import → library). **Admin only** (members grab releases the indexers found): **401** `{ "message": "Unauthorized" }` when not signed in, **403** `{ "message": "Forbidden" }` for a member.

**Body:** either JSON `{ "magnet": "magnet:?xt=urn:btih:..." }`, or `multipart/form-data` with a `torrent` file field (max 2 MiB).

**201:**

```json
{
  "releaseId": 42,
  "downloadId": 7,
  "qbtHash": "abcdef0123456789abcdef0123456789abcdef01",
  "status": "queued"
}
```

**400** invalid magnet / malformed torrent / missing field. **404** series not found. **409** the torrent is already active or imported: `{ "error", "code": "duplicate-grab", "downloadId" }` (other grab conflicts use the `code` values listed under `POST /api/releases/[id]/grab`). **502** qBittorrent add failed. **503** qBittorrent not configured.

---

## Search

### `POST /api/search/interactive`

Run interactive indexer search for a series (forces a fresh poll, doesn't use cached releases).

**Body:** `{ "seriesId": 1, "queryOverride": "optional alternate query" }`

**200:**

```json
{
  "results": [
    {
      "item": {
        "guid": "...",
        "title": "...",
        "link": "magnet:...",
        "seeders": 5,
        "leechers": 0,
        "sizeBytes": 1234567,
        "publishedAt": "2026-04-12T08:00:00Z",
        "indexerId": 1,
        "indexerName": "Nyaa.si",
        "indexerKind": "nyaa",
        "infoUrl": "https://nyaa.si/view/...",
        "freeleech": true,
        "vip": false
      },
      "parsed": {
        "cleanTitle": "test series",
        "targetKind": "volume",
        "targetLow": 1,
        "targetHigh": 1,
        "group": "Group",
        "language": "en",
        "isBatch": false,
        "confidence": 0.9,
        "contentTypeHint": null,
        "debug": { "matched": "v01", "stripped": "..." }
      },
      "matchResult": { "matches": true, "score": 87 },
      "ownership": "none",
      "releaseId": 42
    }
  ],
  "errors": [{ "indexerId": 2, "indexerName": "Books", "message": "indexer: 401 invalid auth" }],
  "searchedIndexers": ["Nyaa", "Books"]
}
```

`errors` has one entry per failed query (an indexer is queried once per known title), each with the indexer's name. `searchedIndexers` names the indexers that were queried (those covering the series' content type); it is empty when no enabled indexer covers it. The 502 body carries `errors` and `searchedIndexers` too.

`matchResult` is `{ "matches": true, "score": n }` or `{ "matches": false, "reason": "title-mismatch" | "granularity-mismatch" | "content-type-mismatch" | "language" | "size" | "adult-filter" | "rejected" }`. `ownership` is `none` | `in-library` | `downloading`. `releaseId` is set only for matching results. `item.freeleech` and `item.vip` are optional booleans emitted by indexers that surface those flags (e.g. MAM).

Results sorted matches-first (by score), then by seeders. Matching releases are upserted into the `releases` table as a side-effect (so subsequent grabs work). **502** only when every indexer that was searched (those covering the series' content type) failed all of its queries and there are zero results.

### `POST /api/search/interactive/grab`

Force-grab a result straight from an interactive search - including a non-matching result, which has no release row yet. Pass the `item` and `parsed` objects back verbatim from the search response; the route upserts the release row, then sends it to qBittorrent. Members may grab only a result their own recent interactive search of the same series returned (or a release the indexers already stored) with its `link` unchanged; any other link is a free-form grab like [`manual-grab`](#post-apiseriesidmanual-grab), which is admin-only: **403** `{ "message": "Only admins can grab a link that no search returned" }` for a member, **401** when not signed in. The series, title, parsed target and score of an offered result are taken from what the search returned (remembered per user and series for a few hours), never from the body; a stored release is grabbed as stored. A member gets **403** `This release belongs to another series. Only admins can move it.` for a release already filed under another series, and a release whose download is in flight is never rewritten (the grab answers **409**).

**Body:** `{ "seriesId": 1, "item": { "guid", "title", "link", "seeders", "leechers", "sizeBytes", "publishedAt", "indexerId" }, "parsed": { "targetKind", "targetLow", "targetHigh", "group", "language", "isBatch" }, "score": null, "force": false }`. `force` is optional; see "Grab anyway" under `POST /api/releases/[id]/grab`.

**201:** `{ "downloadId": 99, "qbtHash": "abc...", "status": "queued" }`

**Errors:** same mapping as `POST /api/releases/[id]/grab` below (400 / 404 / 409 / 502 / 503); the 409 body includes `code` as described there.

---

## Releases & downloads

### `POST /api/releases/[id]/grab`

Send a release to its download client (qBittorrent, or Suwayomi for a Suwayomi chapter release).

**Body (optional):** `{ "force": true }` is "Grab anyway". When the release's only blocker is its own failed or superseded download row, that row is re-added to the client and set back to `queued`, the release's rejection (and stall and backoff state) is cleared, and the answer is the normal **201** with that row's `downloadId`. A terminal row owned by a different release still answers **409** `duplicate-grab`. An active or imported download always answers **409** `already-grabbed`. Without `force` nothing changes. An empty body is a plain grab.

**201:** `{ "downloadId": 99, "qbtHash": "abc...", "status": "queued" }`

**Errors:**

- **400** malformed magnet/link.
- **404** release or its series no longer exists.
- **409** release already has a download row, or (Suwayomi releases) the release is not from the manga the series is currently linked to, the link is not confirmed, or the series is excluded from Suwayomi grabs by the granularity choice. The body is `{ "error", "code", "downloadId" }` with `code` one of `already-grabbed`, `duplicate-grab` or `suwayomi-not-linked`; `downloadId` is the download row that blocks the grab (absent for `suwayomi-not-linked`) so a client can link to it.
- **502** the torrent client (qBittorrent or rTorrent) rejected the add, or the hash never appeared in its category/label after a 10×500ms poll.
- **503** `{ "error", "hint" }` when the download client is not configured; `hint` is `configure /settings/download-clients` (`configure /settings/suwayomi` for a Suwayomi release).

### `GET /api/downloads`

Activity feed.

Query: `seriesId` (optional, positive integer) - only that series' downloads, filtered before the 200-row cap so a series' older rows are not crowded out by newer rows of other series. A malformed value returns `400 { "message": "Invalid query" }`.

**200:**

```json
{
  "downloads": [
    {
      "id": 99,
      "client": "qbittorrent",
      "clientRef": "abc...",
      "qbtHash": "abc...",
      "status": "downloading",
      "addedAt": "2026-05-24T14:00:00Z",
      "completedAt": null,
      "importedAt": null,
      "error": null,
      "errorKind": null,
      "progress": 0.42,
      "downloadSpeed": 1048576,
      "eta": 120,
      "seeds": 8,
      "sizeBytes": 734003200,
      "paused": false,
      "release": {
        "id": 42,
        "title": "...",
        "indexerGuid": "...",
        "indexerName": "Nyaa.si",
        "indexerKind": "nyaa"
      },
      "series": {
        "id": 1,
        "title": "Chainsaw Man",
        "coverUrl": "/api/img?u=...",
        "contentType": "manga"
      }
    }
  ],
  "clients": { "torrent": { "client": "qbittorrent", "state": "ok", "error": null } }
}
```

Capped at 200 most-recent (after the `seriesId` filter when given). `clients.torrent` is `{ "client", "state", "error" }` and says how the live-stats call to the active torrent client went: `client` is its kind (`qbittorrent` or `rtorrent`, `null` when none is set up) and `state` is `ok`, `unreachable` (with the failure in `error`, so clients can say the progress shown is stale; URL userinfo and credential query params are redacted from it), `not-configured`, or `idle` when no row of the active client is active and it was not asked. Status enum: `queued` | `downloading` | `importing` | `completed` | `imported` | `failed` | `superseded`. `client` is `qbittorrent`, `rtorrent` or `suwayomi`; `clientRef` is the client-side identifier (torrent hash, or `mangaId:chapterId` for Suwayomi). `qbtHash` is a **deprecated** alias of `clientRef`, populated for every row; the installed mobile app still reads it. For torrent rows (qBittorrent or rTorrent) `progress` / `downloadSpeed` / `eta` / `seeds` / `sizeBytes` are live transfer stats from the active torrent client, merged best-effort for active rows - all `null` when the torrent isn't active, the row belongs to a torrent client other than the active one (rows left from before a qBittorrent / rTorrent switch), or the client is unconfigured/unreachable (`seeds` is always `null` for rTorrent). In those cases `progress` falls back to the last progress the download watcher stored for the row (`null` when it has none). `paused` is `true` when the client reports the unfinished torrent as paused/stopped (qBittorrent `pausedDL` on 4.x, `stoppedDL` on 5.x; rTorrent stopped, or paused as ruTorrent's Pause does); the row keeps `status: "downloading"`, clients show it as Paused with a Resume action, and the stall watcher never fails or removes it. It is `false` otherwise (including Suwayomi rows and when the client is unreachable). For Suwayomi rows `progress` (0..1) is the persisted value, and `suwayomiSourceName` is the source name of the series' Suwayomi link (`null` for qBittorrent rows or when there is no link). Manual grabs and qbt-adopted torrents carry the sentinel indexer (`indexerKind: "manual"`). External CDN covers are rewritten through the caching `/api/img` proxy. The `series` object includes `contentType` (`manga` | `comic` | `light_novel` | `ebook` | `audiobook`) so clients can pick a content-type-matched placeholder when the cover is absent.

`errorKind` classifies `error` for failed rows (`stalled` | `health_rejected` | `missing` | `client_failed` | `other`) and is `null` for any other status.

### `GET /api/downloads/counts`

Cheap counts for the Activity nav badge (any authenticated user; session cookie or Bearer token). **200:** `{ "active": 3, "failed": 2, "failedRecent": 1 }`. `active` counts `queued`, `downloading` and `importing` rows; `failed` counts `failed` rows; `failedRecent` counts failed rows whose `completedAt` (else `addedAt`) is within the last 24 hours. A row that fails gets `completedAt` set to the failure time unless it already had one.

### Download control (admin only)

These endpoints require an **admin** session/token (401 = not signed in, 403 = signed in but not admin) and return errors as `{ "message": "..." }` rather than the shared `{ "error": ... }` envelope - see [Quirks](#quirks--inconsistencies).

#### `POST /api/downloads/[hash]/pause` · `POST /api/downloads/[hash]/resume`

Pause/resume the torrent in the active torrent client (qBittorrent or rTorrent) by hash. For qBittorrent this works with both qBittorrent 4.x (`torrents/pause` / `torrents/resume`) and 5.x (`torrents/stop` / `torrents/start`); the server falls back on a 404 and remembers which names the client speaks; for rTorrent pause stops the download and resume starts it (also un-pausing one paused in ruTorrent). **200:** `{ "ok": true }`. **409** `{ "error": "Suwayomi downloads cannot be paused or resumed", "code": "not-supported" }` for a Suwayomi download (pass its `clientRef`, percent-encoded). **502** (`"no torrent client configured"` when none is set up) when the call fails.

#### `POST /api/downloads/pause-all`

Pause every torrent across the per-content-type categories (qBittorrent categories or rTorrent labels, `bookkeeprr-*` by default) in the active torrent client. **200:** `{ "ok": true }`. **502** when no torrent client is configured or the call fails.

#### `DELETE /api/downloads/[hash]`

Cancel a download: `[hash]` is the download's `clientRef` (percent-encode it; Suwayomi refs contain `:`). Removes it (with files) from its owning download client **and** deletes the download row so it leaves the activity feed. Both steps are best-effort and idempotent - a failed client removal still clears the row. A ref with no download row is removed from the active torrent client (skipped when none is set up); a row detached from its client by a client switch only has its row cleared. A torrent left in the client (`deleteFiles=false`, or a failed removal) is remembered so the adopt job does not track it again. **200:** `{ "ok": true }`.

#### `POST /api/downloads/[hash]/retry`

Re-search a failed download. `[hash]` is the download's `clientRef` (percent-encode it). Only `failed` rows qualify: any other status is a **409** and the row is left untouched (also when a concurrent retry claimed the row first); an unknown ref is a **404**. A stalled torrent or a health-rejected release is rejected (so the search will not grab it again) and removed from its client with its files; any other failure, including a stalled Suwayomi chapter, is removed without touching files and its grab backoff is cleared, so the search may grab the same release again (a re-grabbed torrent or chapter reuses the row). Client removal is best-effort. The row becomes `superseded` and a release search is queued for its series. **200:** `{ "queued": true, "rejected": true }` - `queued` is `false` when the release has no series or the series is unmonitored (`monitoring: "none"`); the row is still retired.

#### `POST /api/downloads/retry-failed`

Re-search every failed download. Optional body `{ "kind": "stalled" }` limits it to one `errorKind` (`stalled` | `health_rejected` | `missing` | `client_failed` | `other`). Each row is retried as above and one release search is queued per distinct monitored series. Rows a concurrent retry already claimed are not counted in `retried`, and unmonitored series are not counted in `searches`. **200:** `{ "retried": 3, "searches": 2 }`. **400** for an invalid body.

#### `DELETE /api/downloads/history`

Clear history: deletes all `imported` and `failed` download rows; active rows and `completed` rows (still waiting for their import) are kept. The client is not touched; the cleared torrents are remembered so the adopt job never tracks and imports them again. **200:** `{ "ok": true, "deleted": 3 }`.

---

## Indexers

Admin-only family - 401/403 responses use the `{ "message": "..." }` envelope.

### `GET /api/indexers`

**200:**

```json
{
  "indexers": [
    {
      "id": 1,
      "kind": "nyaa",
      "name": "Nyaa.si",
      "baseUrl": "https://nyaa.si",
      "enabled": true,
      "configJson": "...",
      "secretStored": false,
      "lastRssAt": "2026-05-24T13:45:00Z",
      "lastSearchAt": null
    }
  ]
}
```

`configJson` is the per-kind config object as a JSON-encoded string; secrets within (torznab `apiKey`, mam `mamId`, private-tracker `passkey`) come back masked to `""`; `secretStored` says whether that secret is set (always `false` for `nyaa`, which has none). The internal `manual` sentinel indexer (which holds hand-added torrents) is never listed, and neither is the `suwayomi` indexer (created and enabled/disabled by the [Suwayomi settings](#suwayomi---getput-apisettingssuwayomi); it is never used for free-text search).

### `POST /api/indexers`

Add an indexer. **Body:** `{ kind, name, baseUrl, enabled?, configJson }` where `kind` is one of `nyaa` / `torznab` / `mam` and `configJson` is the matching per-kind config object (see PATCH below for shapes; `pollIntervalSeconds` is **required** on create). `kind` must equal `configJson.kind` (mismatch → **400**); a body that fails schema validation returns **422** with `{ error, issues }`. `kind: "suwayomi"` or `"manual"` returns **400**: bookkeeprr creates those rows itself.

**201:** `{ "id": 3 }`.

### `PATCH /api/indexers/[id]`

Update indexer config. Body must match the existing row's `kind` (sending a `torznab` body to a `nyaa` row returns 400).

**Body (nyaa):**

```json
{
  "enabled": true,
  "configJson": {
    "kind": "nyaa",
    "queryTemplate": "{title}",
    "contentTypes": ["manga"],
    "categoryByContentType": { "manga": "3_3" }
  }
}
```

**Body (mam):**

```json
{
  "enabled": true,
  "configJson": {
    "kind": "mam",
    "queryTemplate": "{title}",
    "contentTypes": ["light_novel"],
    "categoryByContentType": { "light_novel": 14 },
    "proxyUrl": "",
    "searchIn": [],
    "mamId": ""
  }
}
```

`passkey: ""` leaves the existing passkey untouched (same for a torznab `apiKey: ""` and a mam `mamId: ""`). Send the real value to rotate it. `pollIntervalSeconds` is optional here - omitting it re-applies the default.

**200:** `{ "ok": true }`. **404** when the id doesn't exist. **409** when the body sets `enabled` on the `suwayomi` indexer (it follows the Suwayomi settings).

### `DELETE /api/indexers/[id]`

Remove an indexer, with its releases and their download rows. Torrents of settled downloads (`imported` / `failed` / `superseded`) are remembered so the adopt job does not re-import them; in-flight torrents stay adoptable and are picked up as Manual releases. **200:** `{ "ok": true }`. **400** on a non-numeric id; **404** when the id doesn't exist; **409** for the `suwayomi` indexer (disable Suwayomi in its settings instead).

### `POST /api/indexers/prowlarr/sync`

Mirror every Prowlarr indexer as a managed torznab row (adds new ones, updates existing ones, disables rows that disappeared). **Body (optional):** `{ "url": "http://prowlarr:9696", "apiKey": "..." }` - when both are present the connection is persisted first; otherwise the stored connection is used.

**200:** `{ "added": 1, "updated": 0, "disabled": 0 }`. **502** when Prowlarr is unreachable or not configured.

### `POST /api/indexers/prowlarr/test`

Test the Prowlarr connection. **Body:** `{ "url": "...", "apiKey": "..." }` - blank/absent fields fall back to the stored connection (so a test works without re-entering the masked key); **400** when neither the body nor the store yields both.

**200:** `{ "ok": true }`. **502** when the connection test fails.

### `POST /api/indexers/torznab/caps`

Probe a Torznab endpoint's capabilities (`t=caps`). **Body:** `{ "url": "http://prowlarr/1/api", "apiKey": "...", "indexerId": 3 }` - send `apiKey: ""` plus `indexerId` to fall back to that row's stored key (the edit form masks it); **400** when no key is available.

**200:** `{ "categories": [{ "id": "7000", "name": "Books", "subcats": [{ "id": "7020", "name": "EBook" }] }] }`. **502** when the probe fails.

---

## Quality profiles

### `GET /api/quality-profiles`

Returns the array directly (not wrapped). Each row: `{ id, name, preferCompleteBatches, preferredGroupsJson, preferredLanguagesJson, minSizeMb, maxSizeMb, isDefault }` - `preferredGroupsJson` / `preferredLanguagesJson` are JSON-encoded string arrays (e.g. `"[\"en\"]"`). Used by the series-add UI and the matcher.

### `POST /api/quality-profiles`

Admin only. Body `{ name, preferredGroups?, preferredLanguages?, minSizeMb?, maxSizeMb?, preferCompleteBatches? }`: `preferredGroups` is an ordered list of release groups (first is most preferred), `preferredLanguages` a list of `en` / `jp` (default `["en"]`), sizes in MiB or `null` for no bound. **201:** the new row. **400** invalid body (an empty name, `minSizeMb` above `maxSizeMb`). Errors use the `{ "message": "..." }` envelope.

### `PATCH /api/quality-profiles/[id]`

Admin only. Same fields as create, all optional (partial merge). **200:** the updated row. **400** invalid body or id, **404** unknown id.

### `DELETE /api/quality-profiles/[id]`

Admin only. **200:** `{ "ok": true }`. **409** `{ "message": "...", "seriesCount": 3 }` when the profile is the default (make another one the default first) or series still use it (move them first). **404** unknown id.

### `POST /api/quality-profiles/[id]/default`

Admin only. Make profile `id` the single default: clears the flag on every other row and sets it on `id`, atomically. No request body.

**200:** the updated profile row. All error responses on this endpoint (**400** non-numeric id, **401/403**, **404** unknown id) use the `{ "message": "..." }` envelope.

---

## Calendar

### `GET /api/calendar`

Release calendar: every volume (and with `units=all` every chapter / comic issue) with a known release date inside the window.

**Query:** `from` · `to` - both `YYYY-MM-DD`, interpreted as UTC midnight. The window is `[from, to)` - **`to` is exclusive** and must be after `from`. Optional `units`: `volumes` (default) or `all`, which adds chapter entries for series tracked by chapter (comics, chapter-granularity series) or with no dated volume. **400** `{ "error": ... }` on a malformed date or an inverted/empty window.

**200:**

```json
{
  "entries": [
    {
      "date": "2026-06-15",
      "kind": "volume",
      "key": "v12",
      "volumeId": 12,
      "volumeNumber": 3,
      "volumeTitle": "Vol. 3",
      "chapterId": null,
      "chapterNumber": null,
      "seriesId": 4,
      "seriesTitle": "Dandadan",
      "contentType": "manga",
      "coverUrl": "https://…",
      "author": "Yukinobu Tatsu",
      "publisher": null,
      "monitoring": "future",
      "futureFloor": 2,
      "preFloor": false,
      "onDisk": false,
      "download": { "status": "downloading", "progress": 0.42 }
    }
  ]
}
```

Entries are sorted by `date`, then `seriesTitle`, volumes before chapters, then unit number. A `kind: "chapter"` entry (only with `units=all`) has `chapterId`, `chapterNumber` (as shown, e.g. `"52"`), its chapter / issue title in `volumeTitle`, `volumeNumber: null` and `volumeId` only when the chapter is linked to a volume; its `onDisk` and `download` refer to the chapter (a chapter release covering the number, or a batch with no range). `key` is unique across kinds (`v<volumeId>` / `c<chapterId>`). Dates come from the providers: MangaDex volume and chapter dates, NovelUpdates chapter dates, ComicVine issue on-sale dates, and full publication dates of single ebooks (Google Books / Open Library) and audiobooks (Apple Books). `seriesTitle` is the first non-null of english/romaji/native; `coverUrl` is the series cover (not per-volume).

`futureFloor` is the series' Future only start when `monitoring` is `future` (units numbered above it are grab targets), else `null` (also `null` when no start is set yet). `preFloor` tells clients whether the unit is before that start and so never an automatic grab target: `true` when `monitoring` is `future` and the unit is at or below `futureFloor` (or none is set), `false` when it is above it or monitoring is not `future`, `null` when the unit is not of the series' tracked granularity (a chapter entry on a volume-tracked series, or a volume entry on a chapter-tracked one).

`onDisk` is true when a library file is linked to the volume. `download` is the active download (`queued`, `downloading`, `completed` or `importing`) whose release covers the volume, or `null`: a volume or batch release of the same series whose target range includes the volume number, or a batch with no range. When several cover it, the furthest along wins. `progress` is 0..1 (the download client's own progress when it reports one, else bytes downloaded over the release size), or `null` when unknown.

### `GET /api/calendar/feed`

The signed-in user's iCalendar feed link. The read-only feed token is created on first use and only unlocks `GET /api/calendar/feed.ics`, never the rest of the API. **401** for the `X-Api-Key` system actor (the feed belongs to a user); **403** for a personal API key or under an AI agent (MCP) context (the token is a long-lived credential in a URL). Signing out everywhere (`POST /api/auth/logout/all`) and an admin password reset replace the token; changing your own password does not.

**200:** `{ "token": "…", "url": "https://books.example.com/api/calendar/feed.ics?token=…", "webcalUrl": "webcal://books.example.com/api/calendar/feed.ics?token=…" }`. The origin is the configured public URL (`/api/settings/public-url`), else `X-Forwarded-Proto` + `X-Forwarded-Host` / `Host`, else the request's own origin.

### `POST /api/calendar/feed`

Replaces the caller's feed token; the previous link stops working at once. No body. **200:** same shape as the GET. **403** for a personal API key or an AI agent.

### `GET /api/calendar/feed.ics`

The release calendar as `text/calendar` (RFC 5545). **No session or Bearer credential:** the proxy lets this path through and the `token` query parameter authenticates the request. An unknown or replaced token, or a disabled user, gets **404** `{ "message": "Not found" }`. One all-day `VEVENT` per release from 90 days ago to a year ahead (UID `volume-<volumeId>@bookkeeprr`, summary `<series> <unit>`, description with the content type, author and publisher). Not in the OpenAPI spec (the spec covers JSON endpoints only). A reverse proxy that enforces its own auth in front of bookkeeprr has to let this path through for calendar apps to subscribe.
---

## Library

### `GET /api/library/summary`

Aggregate series counts. **Bearer-only**: requires a mobile API token (`Authorization: Bearer …`); session cookies are not accepted on this endpoint.

**200:** `{ "total": 42, "monitored": 30, "missing": 3 }`. `monitored` counts series with `monitoring != "none"`; `missing` counts monitored series whose `totalVolumes` is set and whose imported volume-file count is below it (chapter-granularity series and series without `totalVolumes` count as not missing).

### `GET /api/library/search`

Searches what is already in the library; powers the web search palette (Cmd/Ctrl+K). Accepts any credential (session, mobile Bearer, API key).

**Query:** `q` (required, 1-100 chars after trimming), `limit` (per section, 1-50, default 20).

Case-insensitive substring match (`%` and `_` in `q` match literally) over series titles (English, romaji, native) and author, collection names and the authors of their member series, and library group names. Each section is ranked exact title, title prefix, title substring, alternate title, then author.

**200:**

```json
{
  "query": "solo",
  "series": [
    {
      "id": 1,
      "title": "Solo Leveling",
      "contentType": "manga",
      "coverUrl": "/api/img?u=...",
      "author": "Chugong",
      "matchedField": "title",
      "matchedText": "Solo Leveling",
      "owned": 18,
      "total": 18,
      "groupId": null,
      "groupName": null,
      "progressPercent": 34,
      "resume": { "readableKey": "page:file:42", "position": 0.34 }
    }
  ],
  "collections": [
    {
      "id": 3,
      "name": "The Old Kingdom",
      "contentType": "audiobook",
      "coverUrl": null,
      "author": "Garth Nix",
      "matchedField": "author",
      "matchedText": "Garth Nix",
      "memberCount": 4,
      "totalBooks": 6
    }
  ],
  "groups": [
    { "id": 2, "name": "Book club", "path": "Book club", "seriesCount": 4, "subgroupCount": 0 }
  ]
}
```

`matchedField` is `title`, `altTitle` or `author`; `matchedText` is the value that matched (render "also known as X" / "by X"). `resume` is the caller's most recently touched in-progress readable for the series (not finished, position between 0 and 0.999), `progressPercent` its whole percent; both are null otherwise and always null for the X-Api-Key system actor. `owned` counts volumes with a library file; `total` is `totalVolumes` when set, else the known volume count. **400** on an empty `q` or out-of-range `limit`; **401** without credentials.

### `GET /api/library/destination`

Where imported files of a content type go: the per-type library root override (Settings -> Library) when set, otherwise `<media root>/<type folder>`. Each series gets its own folder under it, named by the naming template. The add forms show this as a read-only "Files go to" preview instead of asking for a root path. Accepts any credential (session, mobile Bearer, API key).

**Query:** `contentType` (`manga` | `light_novel` | `comic` | `ebook` | `audiobook`, required).

**200:** `{ "contentType": "comic", "dir": "/media/comics" }`. **400** unknown or missing `contentType`. **401** not signed in.

### `POST /api/library/health-scan`

Admin only. No body. Enqueues a background `library_health_scan` job that opens every library file with the reader probers and deletes / re-grabs corrupt or wrong-format downloaded content. Bad files you adopted from disk yourself are never deleted: they are kept and counted as `flagged` in the job result.

**202:** `{ "jobId": 7 }` - poll `GET /api/jobs/[id]`. **409** `{ "error": "...", "existingJobId": 5 }` when a health scan is already pending/running.

### `GET /api/library/rename-all`

Admin only. Dry-run preview: computes the rename plan for every series and returns only those with pending changes. Nothing is written to disk.

**200:** `{ "series": [{ "seriesId", "title", "folder": { "current", "proposed", "changed" }, "files": [{ "libraryFileId", "currentPath", "proposedPath" }] }], "seriesChanged": 1, "totalChanges": 3 }`.

### `POST /api/library/rename-all`

Admin only. No body. Enqueues a background `library_rename_all` job that re-applies the naming templates to every series on disk.

**202:** `{ "jobId": 7 }` - poll `GET /api/jobs/[id]`. **409:** `{ "error": "...", "existingJobId": 7 }` when a rename-all is already pending or running.

### Library groups

User-defined nested folders for organising series. A series belongs to at most one group (`series.groupId`); groups nest arbitrarily deep. Sibling names must be unique (per parent, including at the root).

| Method   | Endpoint                   | Purpose                                   |
| -------- | -------------------------- | ----------------------------------------- |
| `GET`    | `/api/library/groups`      | List all groups with paths + counts       |
| `POST`   | `/api/library/groups`      | Create a group (admin only)               |
| `PATCH`  | `/api/library/groups/[id]` | Rename and/or reparent (admin only)       |
| `DELETE` | `/api/library/groups/[id]` | **Recursive cascade delete** (admin only) |

#### `GET /api/library/groups`

**200:** `{ "groups": [{ "id", "name", "parentId", "path", "seriesCount", "subgroupCount" }] }`. `path` is the display path - ancestor names joined with `" / "`, e.g. `"Engineering / Architecture"`. `seriesCount` is **recursive** (members of subgroups count into the ancestor); `subgroupCount` counts direct children only.

#### `POST /api/library/groups`

Admin only. **Body:** `{ "name": "Architecture", "parentId": 3 }` - `name` 1-40 chars (trimmed); omit `parentId` for a root group.

**201:** the full group row (same shape as a `GET` entry, with `path` and counts). **409** when a sibling with the same name already exists; **422** when `parentId` does not exist.

#### `PATCH /api/library/groups/[id]`

Admin only. **Body:** `{ "name": "..." }` and/or `{ "parentId": 3 }` - at least one required. `"parentId": null` moves the group to the root.

**200:** the updated row plus `misplacedFiles` (tracked files of every series in the group and its subgroups that a rename would now move; nothing moves until a rename runs). **409** sibling-name conflict in the (new) location; **422** when the reparent would create a cycle or the group/parent does not exist.

#### `DELETE /api/library/groups/[id]`

Admin only. ⚠️ **Recursive cascade**: deletes the group, every subgroup beneath it, **and every member series record**. Each series goes through the regular series-delete path, so its volumes, files, and download records cascade exactly like a manual series delete. **Disk files are untouched** - only database records are removed.

**200:** `{ "deletedGroups": 2, "deletedSeries": 5 }`. **422** on an unknown id.

Errors on this family: 401/403 use the `{ "message": "..." }` envelope; 400/409/422 use the standard `{ "error": "..." }` envelope.

### Library import

Two-step import pipeline for adopting files that already exist on disk but are not yet tracked in the library. This is the import flow the web uses for every content type; the [Scan](#scan) routes remain for older clients.

| Method | Endpoint                   | Purpose                                                                      |
| ------ | -------------------------- | ---------------------------------------------------------------------------- |
| `POST` | `/api/library/import/scan` | Scan roots (or a folder) for untracked files + suggest metadata (admin only) |
| `POST` | `/api/library/import`      | Adopt confirmed rows into the library (admin only)                           |

#### `POST /api/library/import/scan`

Admin only. **Body (optional):** `{ "path": "/downloads/old" }` scans that absolute folder instead of the library roots, detecting the content type per folder from the extensions (archives: `manga`, documents: `ebook`, audio: `audiobook`); **400** when the body is invalid or `path` is not an absolute, readable folder. Without a body every configured library root is scanned for files not already tracked as `library_file` rows; each physical file is scanned once even when two content types share a directory (`light_novel`+`ebook` → `books`, `manga`+`comic` → `comics`).

Items: ebooks and light novels are one item per file; manga, comics and audiobooks are one item per title folder (volume folders such as `Vol 01` and audiobook disc folders such as `CD1` roll up into their parent; an audiobook folder nested below the root reads `Author - Title`); loose files directly in a root are one item each. An item whose parsed title matches a series already in the library is returned with an `existingSeries` match (its `best` stays `null`, no provider call is made). The rest are queried against the provider for their content type (parallelized, cap 8) with the parser-cleaned title: ebooks and light novels use OpenLibrary and Google Books, audiobooks the iTunes catalog (`source: "itunes"`), manga AniList (`source: "anilist"`), comics ComicVine (`source: "comicvine"`, publisher in `author`) when its API key is set, otherwise AniList. AniList and ComicVine candidates carry the numeric id as `sourceId`, and AniList ones a `status`. Provider failures are swallowed silently - an item whose lookup fails gets `best: null` and `alternatives: []`.

**200:** `{ "items": [{ "path", "detectedTitle", "contentType", "files", "sizeBytes", "best": Candidate | null, "alternatives": [Candidate], "existingSeries": { "seriesId", "title", "contentType", "volume" } | null }] }`. When `existingSeries` is set, its `contentType` is authoritative (overrides the scan guess) and `volume` is the volume parsed from the filename.

#### `POST /api/library/import`

Admin only. **Body:** `{ "rows": [{ "item": ScanItem, "match": Candidate | null, "existingSeries": { "seriesId", "title", "contentType", "volume" } | null, "monitor": true, "qualityProfileId": 1, "groupId": 3 }] }`. Each row adopts in one of two modes: with `existingSeries` set, the file is adopted into that library series at the parsed `volume` (the volume is created if missing) and the series' monitoring is left untouched; otherwise `match` drives it - finds or creates the series record (by provider id, then by `title+contentType`), creating it in the optional library group `groupId`, and reconciles monitoring. Optional `"structure": "mirror"` (default `"flat"`) files a created series into nested groups that mirror its folders below `scanRoot` (the scanned folder; defaults to the library folder of the row's content type) under `groupId`, creating missing groups: `<scanRoot>/Shonen/Akira` lands in a `Shonen` group; series folders directly in `scanRoot` land in `groupId` itself. Every content type can be created: manga and comics need an `anilist` or `comicvine` match (manga: volume granularity; comics: chapter granularity). Manga and comic files link to the volume parsed from their own file name; other files share the row's volume (1 for a new series). Either way a `library_file` row is inserted for each untracked file. Fully idempotent - re-running the same rows creates 0 new rows. Rows that fail for any reason (for example a manga matched to a book provider) are skipped rather than aborting the batch - they appear in `skipped` with a reason.

**200:** `{ "imported": 1, "seriesIds": [42], "skipped": [] }`. `imported` is the number of new `library_file` rows created; `seriesIds` is the deduplicated list of series ids touched; `skipped` is an array of `{ "path": string, "reason": string }` for each row that could not be adopted.

Errors: 401/403 use the `{ "message": "..." }` envelope; 400 on an invalid body uses the standard `{ "error": "..." }` envelope.

---

## Library files

### `POST /api/library-files/[id]/reroute`

Admin only (it moves the file on disk): **401** `{ "message": "Unauthorized" }` when not signed in, **403** `{ "message": "Forbidden", "code": "forbidden" }` for a member. Re-route an existing file to a different series and volume or chapter. Renames the file on disk using the current naming template.

**Body:** `{ "seriesId": 1, "volumeNumber": 2 }` OR `{ "seriesId": 1, "chapterNumber": "12.5" }` - exactly one of `volumeNumber` / `chapterNumber`.

**200:** `{ "oldPath": "...", "newPath": "...", "libraryFileId": 7 }`.

**Errors** carry `{ "error": "...", "code": "..." }` where a stable `code` exists: **409** `destination-exists` (a different file is already at the rendered path), **409** `same-destination` (the file is already there), **404** `source-missing` (the tracked file is gone from disk; nothing is created), **404** `file-not-found` (unknown library file), **404** `series-not-found` (unknown target series), **400** `unit-not-allowed` (`chapterNumber` sent for an ebook or audiobook series, which only hold `volumeNumber`). **400** when neither or both of `volumeNumber` / `chapterNumber` are sent.

The unit a file can move to follows the target series: manga and light novels take a volume or a chapter, comics a trade (`volumeNumber`) or an issue (`chapterNumber`), ebooks a book and audiobooks a part (both `volumeNumber` only). A unit with several files (multi-track audiobook parts, an EPUB plus a PDF) is moved one file per call; a file whose rendered name is held by another file already tracked in the same target volume or chapter is kept apart instead of refused: audio tracks of a multi-track audiobook part are all named with their track number (`Title - 01.mp3`, `Title - 02.mp3`, taken from the source file name, else the next free slot), so playback order survives whatever order the files are moved in; any other collision gets a numbered suffix (`Title (1).pdf`). Repeating a call for a file that already moved answers `same-destination`: `GET /api/series/{id}` lists them in `volumesList[].libraryFiles` (`[{ id, format, sizeBytes }]`, volume files only, oldest first; `libraryFileId` stays the first). Chapter rows of `GET /api/series/{id}/chapters` list a chapter's own files the same way (`libraryFiles`).

---

## Reader bookmarks

Per-user saved places in a readable, shared across the user's devices (web and mobile). Session cookie or Bearer token. Like the rest of `/api/reader/**`, the shapes are owned by `@bookkeeprr/types` (`ReaderBookmarkSchema`, `CreateReaderBookmarkSchema`) and are not part of the OpenAPI spec.

A `readableKey` is `page:file:<libraryFileId>` (a paged file) or `audio:vol:<volumeId>` (an audiobook volume), URL-encoded in the path. `position` is the same 0..1 coordinate as reading progress and `locator` the same resume target (`{ page }`, `{ spineIdx, pageInItem, scrollFrac? }`, `{ frac }` or `{ sec }`), so opening a bookmark is a progress seek. In an EPUB locator `pageInItem` is always an integer page (column) index within the spine item, `0` when unknown; the optional `scrollFrac` (0..1) is the scroll offset within the spine item, written by the web reader's scroll mode. Clients that do not use it ignore it; without it a scroll-mode reader opens the spine item at the top.

### `GET /api/reader/bookmarks/{readableKey}`

**200:** `{ "bookmarks": [{ "id": 3, "readableKey": "page:file:7", "position": 0.42, "locator": { "page": 88 }, "label": "Page 89", "excerpt": "Ch. 64", "note": null, "deviceName": "Firefox on Linux", "createdAt": "2026-11-20T10:00:00.000Z" }] }`, ordered by position. **400** for a malformed key.

### `POST /api/reader/bookmarks/{readableKey}`

**Body:** `{ "position": 0.42, "locator": { "page": 88 }, "label": "Page 89", "excerpt": "Ch. 64", "note": null, "deviceName": "Firefox on Linux" }`. `position` and a non-empty `label` are required; unknown keys are rejected. A `label` longer than 200 characters or an `excerpt` longer than 500 is cut to that length, ending in an ellipsis, rather than rejected (clients build labels from chapter titles).

**201:** the created bookmark. **400** on a malformed key or body.

### `DELETE /api/reader/bookmarks/{readableKey}/{id}`

**200:** `{ "ok": true }`. **404** when the bookmark does not exist or belongs to another user or readable.

### `PUT /api/reader/progress/{readableKey}`

Saves the caller's reading position. **Body:** `{ "position": 0.42, "locator": { "page": 88 }, "seriesId": 1, "volumeId": 2, "libraryFileId": 7, "contentType": "manga", "deviceId": "...", "deviceName": "your iPhone", "clientUpdatedAt": 1795356826097 }`. `position` reaching 0.999 marks the readable finished. `clientUpdatedAt` (optional, epoch ms or ISO 8601) is sent only when replaying a write queued while offline: when it was made. A replay made before the stored progress was last saved is not applied and the route answers **200** with the stored progress plus `"stale": true`, so it never overwrites newer progress saved from another device. A time in the future is treated as now. Live writes omit it and always apply (the web reader never sends it), and the stored time is always the server's, so a phone with a wrong clock only affects its own offline replays. Finishing a volume queues the series' next owned volume as "up next" (a 0% progress row); a replay is never judged stale against that untouched placeholder, so a phone that finished one volume and started the next while offline keeps both. **200:** `{ "readableKey", "position", "locator", "finished" }` (plus `stale` when ignored). **400** on a malformed key or body, or a series, volume or file that does not exist.

### Reader manifest additions

`GET /api/reader/manifest` may also carry `upNext` (`{ volumeId, title, reader, fileId, coverUrl }`, the next owned volume of the series) and each `toc` entry an optional `depth` (0 = top level). Both are optional; older clients ignore them.

---

## Book series

Book series are ebook/audiobook-only Seerr-style collections that group library series (titles) into a named franchise or sequence. They are distinct from library groups, which are organisational folders for any content type.

**Content types.** Only `ebook` and `audiobook` are valid for book series. `manga`, `comic`, and `light_novel` are not supported.

**Sources.** Manually created series have `source: "manual"`. Future tasks will add `openlibrary`, `itunes`, `audible`, and `googlebooks` as provider-backed sources.

Admin-only writes - 401/403 responses use the `{ "message": "..." }` envelope; a 403 also carries `"code": "forbidden"`.

### `GET /api/book-series`

List all book series. Optionally filter by `?contentType=ebook` or `?contentType=audiobook`. Returns 400 when `contentType` is not a valid book-series content type.

**200:**

```json
{
  "bookSeries": [
    {
      "id": 1,
      "name": "His Dark Materials",
      "contentType": "ebook",
      "coverUrl": null,
      "totalBooks": null,
      "memberCount": 3,
      "source": "manual"
    }
  ]
}
```

### `POST /api/book-series`

Admin only. Create a book series manually.

**Body:** `{ "name": "His Dark Materials", "contentType": "ebook" }`. Optional: `description` (string | null), `coverUrl` (valid URL | null).

**201:** The created series summary (same shape as a list entry, `memberCount` always `0` at creation).

### `GET /api/book-series/{id}`

Return full detail for a book series, including the merged `books` list.

The `books` array merges owned library members with unmatched saga entries. Entries matched by `externalRef` (isbn/asin) or title+position are marked `owned: true` with their `seriesId`; unmatched entries have `owned: false, seriesId: null`. Members that have no matching saga entry are appended as owned orphans. The list is sorted by position (nulls last).

**200:**

```json
{
  "id": 1,
  "name": "His Dark Materials",
  "contentType": "ebook",
  "coverUrl": null,
  "totalBooks": 3,
  "memberCount": 2,
  "source": "manual",
  "description": null,
  "books": [
    {
      "position": 1,
      "title": "Northern Lights",
      "externalRef": "111",
      "coverUrl": null,
      "owned": true,
      "seriesId": 42
    },
    {
      "position": 2,
      "title": "The Subtle Knife",
      "externalRef": "222",
      "coverUrl": null,
      "owned": false,
      "seriesId": null
    }
  ]
}
```

**404** when the book series does not exist.

### `PATCH /api/book-series/{id}`

Admin only. Update `name`, `description`, and/or `coverUrl`. At least one field is required (empty body returns 400). 401/403 use the `{ "message": "..." }` envelope.

**Body:** any subset of `{ "name": "...", "description": "...", "coverUrl": "..." }`.

**200:** The updated series summary (same shape as a list entry).

**404** when the book series does not exist.

### `DELETE /api/book-series/{id}`

Admin only. Remove the book series, its member links, and its saga entries. The linked library series themselves are not deleted. 401/403 use the `{ "message": "..." }` envelope.

**200:** `{ "ok": true }`.

**404** when the book series does not exist.

### `POST /api/book-series/{id}/members`

Admin only. Assign (link) a library series to this book series. Assign means move: a title lives in one collection, so if it is a member of another collection that membership is removed in the same transaction. Re-assigning a series that is already a member updates its position and the link becomes `manual` - a repeat call never returns 409. Returns the refreshed detail on success.

**Body:** `{ "seriesId": 42, "position": 1 }`. `position` is optional (null when omitted).

**200:** Refreshed book series detail (same shape as `GET /api/book-series/{id}`) plus `moved`: `[{ "fromBookSeriesId": 7 }]`, the collections the title was moved out of (empty when it was in none or already in this one). Clients that ignore `moved` keep working.

**422** when the library series does not exist, or its content type does not match the book series. Nothing changes in that case. 401/403 use the `{ "message": "..." }` envelope.

### `DELETE /api/book-series/{id}/members/{seriesId}`

Admin only. Unassign (unlink) a library series from this book series. Idempotent: deleting a series that is not a member is a no-op and returns 200.

**200:** `{ "ok": true }`. 401/403 use the `{ "message": "..." }` envelope.

### `POST /api/book-series/{id}/refresh`

Admin only. Re-runs series detection for every member of the book series: enqueues one `book_series_detect` job per member title and returns immediately. Detection never moves a title out of a collection it was placed in by hand.

**202:** `{ "ok": true, "enqueued": 3 }` (`enqueued` is the number of member titles). **400** non-numeric id, **404** unknown book series. 401/403 use the `{ "message": "..." }` envelope.

### `POST /api/book-series/match-candidates`

Admin only. Candidate discovery for converting existing titles into a book series. Two modes: pass `seriesIds` to auto-match (detection runs across the selected titles; candidates are ranked by how many titles agree, reported in `matchedSeriesIds`), or pass `query` to search providers by name (Google Books + Open Library for ebooks, iTunes for audiobooks). Best-effort: a provider that fails or times out just contributes nothing, so a partial outage shrinks the list, and zero candidates is a normal 200 (the providers answered with nothing). The exception is `query` mode when every provider failed or timed out: that is a **422** `{ "error": "...", "code": "providers-unavailable" }`, so clients can say "try again" instead of "no results". `seriesIds` mode stays best-effort (always 200).

**Body:** `{ "contentType": "ebook", "seriesIds": [11, 12] }` or `{ "contentType": "audiobook", "query": "kingkiller" }`. Exactly one of `seriesIds`/`query` is required (400 otherwise). `seriesIds` is capped at 50.

**200:**

```json
{
  "candidates": [
    {
      "source": "googlebooks",
      "contentType": "ebook",
      "externalId": "v1QBAJ",
      "name": "Mistborn",
      "coverUrl": "https://...",
      "description": "An epic.",
      "totalBooks": 3,
      "entries": [
        { "position": 1, "title": "The Final Empire", "externalRef": "v1QBAJ", "coverUrl": null }
      ],
      "matchedSeriesIds": [11, 12]
    }
  ]
}
```

**422** `providers-unavailable` as above; also **422** when a series id does not exist or does not match `contentType`. 401/403 use the `{ "message": "..." }` envelope.

### `POST /api/book-series/convert`

Admin only. Atomically converts the selected standalone titles into a book series. With `candidate` (an object from `match-candidates`, round-tripped verbatim): creates the book series with the provider's name/cover/description/catalogue, or merges into an existing book series that already carries the same `externalId`. Members are linked with linkSource `manual` (auto-detection never overrides them) and positioned by matching each title against the candidate's entries. Titles already in another book series are moved; the response lists the moves and the emptied book series is left in place. With `manualName` instead: creates a blank manual book series. With `targetBookSeriesId` instead: merges the titles into that existing book series, whatever its source, without touching its name, cover or catalogue (`merged` is `true`; positions are left as they are). Idempotent: re-converting titles into a book series they are already in is a no-op merge.

**Body:** `{ "seriesIds": [11, 12], "candidate": { ... } }` or `{ "seriesIds": [11], "manualName": "My Saga" }` or `{ "seriesIds": [11, 12], "targetBookSeriesId": 7 }`. Exactly one of `candidate`/`manualName`/`targetBookSeriesId` is required (400 otherwise).

**200:**

```json
{ "bookSeriesId": 7, "merged": false, "moved": [{ "seriesId": 12, "fromBookSeriesId": 3 }] }
```

**404** `{ "error": "...", "code": "book-series-not-found" }` when `targetBookSeriesId` names no book series. **422** when a series id does not exist, the selection spans content types, the selection is not ebook/audiobook, or the candidate's (or target's) content type does not match. 401/403 use the `{ "message": "..." }` envelope.

### `POST /api/book-series/{id}/match`

Admin only. Stamps an existing book series with a confirmed provider identity (a candidate from `match-candidates`): overwrites `name`, `source`, `externalId`, `coverUrl`, `description` and `totalBooks`, replaces the catalogue entries, and back-fills member positions from the new catalogue without touching manually-set positions. This is how a manually-created book series gains its catalogue and missing-book cards, and how a wrong auto-match is corrected.

**Body:** `{ "candidate": { ... } }` - a candidate object round-tripped from `match-candidates`.

**200:** Refreshed book series detail (same shape as `GET /api/book-series/{id}`).

**404** when the book series does not exist. **409** `{ "error", "existingBookSeriesId" }` when another book series already carries that provider identity (nothing is changed; open or merge into that one instead). **422** when the candidate's content type does not match. 401/403 use the `{ "message": "..." }` envelope.

---

## Jobs

### `GET /api/jobs`

Admin only (401 / 403 use the `{ "message" }` envelope). Recent tasks for the mobile Activity "Tasks" view: the 50 most recent user-facing jobs, newest first. Scheduler housekeeping kinds that run on a timer (`qbt_watch`, `indexer_poll`, `indexer_poll_fanout`, `novel_updates_chapter_sync_fanout`, `updates_check`, `cloud_key_rotation`, `system`) are left out.

**200:** `{ "jobs": [{ "id": 12, "kind": "library_rename_all", "status": "running", "scheduledFor": "...", "startedAt": "...", "finishedAt": null, "error": null, "attempt": 1 }] }` - the job row without `payloadJson` / `resultJson` (poll `GET /api/jobs/[id]` for those). There is no per-job progress and no cancel endpoint.

### `GET /api/jobs/[id]`

Poll a background job's status. Admin only (**403** `{ message }` for members, **401** when not signed in); every route that returns a job id to poll is admin-only too.

**200:** the job row as stored: `{ id, kind, status, scheduledFor, startedAt, finishedAt, payloadJson, resultJson, error, attempt }`. `payloadJson` / `resultJson` are JSON-encoded strings; timestamps are ISO strings. Status enum: `pending` | `running` | `completed` | `failed` | `interrupted` | `cancelled`. Job `kind` is a slug such as `metadata_hydrate`, `mangadex_chapter_sync`, `library_scan`, `indexer_poll`, `missing_search`, `qbt_watch`, `import`, `housekeeping`, `comicvine_hydrate`, `library_health_scan`, `library_rename_all`.

Typical durations: `metadata_hydrate` < 5s; `library_scan` 1s-10min depending on tree size; `import` < 30s per release.

### `POST /api/jobs/run`

Admin only. Start draining the pending jobs of a kind now, in the background: the request answers at once, so a long import never holds it open past a reverse proxy's timeout.

**Body:** `{ "kind": "qbt_watch" }` - one of `qbt_watch` | `import` | `library_scan` | `housekeeping`.

Self-enqueueable kinds (`qbt_watch`, `housekeeping`) get a fresh empty-payload job enqueued first, so this works as a "run it now" trigger; `import` / `library_scan` only drain what something else already enqueued.

**200:** `{ "ok": true, "kind": "qbt_watch", "ran": 1 }` - `ran` = due jobs the drain was started for (`0` when idle); follow them on `GET /api/jobs`.

---

## Scan

The scan workflow finds existing files on disk and matches them to series. Every scan route is **admin only**, like [`/api/library/import*`](#post-apilibraryimportscan): **401** `{ "message": "Unauthorized" }` when not signed in, **403** `{ "message": "Forbidden" }` for a member.

| Step | Endpoint                                  | Purpose                                                         |
| ---- | ----------------------------------------- | --------------------------------------------------------------- |
| 1    | `POST /api/scan`                          | Kick off a scan job for a directory.                            |
| 2    | `GET /api/jobs/[id]`                      | Poll until `status === "completed"`.                            |
| 3    | `GET /api/scan/groups`                    | List unconfirmed match groups (one per directory).              |
| 4    | `POST /api/scan/groups/[dirHash]/match`   | Attach an AniList match to the group (optional, manual fix-up). |
| 5    | `POST /api/scan/groups/[dirHash]/confirm` | Import the group into the library.                              |
| 5'   | `POST /api/scan/groups/[dirHash]/reject`  | Discard the group.                                              |

### `POST /api/scan`

**Body:** `{ "rootPath": "/media/comics", "targetGroupId": 3, "structure": "mirror" }` - `targetGroupId` and `structure` are optional.

`targetGroupId` + `structure` (`"flat"`, the default, or `"mirror"`) are **scan-session params**: they are stamped onto every pending scan match the job produces (a rescan refreshes them - the latest scan wins) and take effect at confirm time:

- **flat** - every series created by a confirm gets `groupId = targetGroupId` (omitted → the library root).
- **mirror** - the matched series directory's path relative to `rootPath`, minus the series folder itself, materializes as nested [library groups](#library-groups) under the target: confirming `<rootPath>/Shonen/Vinland Saga` creates group `Shonen` under the target and files the series inside it. Segments find-or-create idempotently, so sibling confirms reuse the same groups. A series folder directly at the scan root lands in the target group itself (no group created).

**Only newly created series are assigned.** A confirm that matches a pre-existing series never moves it - existing series keep their group.

**202:** `{ "jobId": 7 }`. **400** path not readable. **409** another scan is already running. **422** `targetGroupId` does not exist.

### `GET /api/scan/groups`

**200:** `{ "groups": [...] }`. Each group includes the directory, file count, proposed AniList ID & title, average parser confidence, per-file parsed metadata, and two scan-session fields: `relativeDir` - the series dir relative to the scan root (e.g. `"Shonen/Vinland Saga"`), the preview of what a mirror import will materialize (`""` for directories at the scan root and for rows that predate scan-session params) - and `structure` - the session's import structure (`"flat"` / `"mirror"`; `null` when the scan omitted it, which is the flat default, or the rows predate scan-session params).

### `POST /api/scan/groups/[dirHash]/match`

**Body:** `{ "anilistId": 105778 }`

**200:** `{ "ok": true, "updated": 12 }`. **502** AniList lookup failed.

### `POST /api/scan/groups/[dirHash]/confirm`

No body. Creates the series if not already in the library, inserts volumes/chapters, registers `library_files` rows. Transactional. Files already in the library are counted in `skippedCount`; when a folder holds only such files the response names the series that owns them (`importedCount: 0`) and no series is created. A newly created series is filed into a library group per the scan session's `targetGroupId`/`structure` (see [`POST /api/scan`](#post-apiscan)); pre-existing matched series keep their group.

**200:** `{ "seriesId": 1, "importedCount": 12, "skippedCount": 0 }`. **400** if no match has been attached. **404** group already resolved.

### `POST /api/scan/groups/[dirHash]/reject`

No body. Marks the group rejected so it won't reappear in `GET /api/scan/groups`.

**200:** `{ "rejectedCount": 12 }`.

---

## Settings

All settings endpoints follow the same pattern: `GET` returns the current blob (with secrets masked - see [Masked secrets](#conventions)), `PUT`/`PATCH` updates it (with the empty-string-means-keep idiom for secrets). Test endpoints (`POST .../test`, plus `POST /api/qbt/test-connection` and `POST /api/comicvine/test-connection`) fire a probe against the third-party service without persisting, and are admin-only (`POST /api/settings/api-key/test`, which only checks an `X-Api-Key` header against the stored key, is the exception). Reads are open to any authenticated user (except `storage`, `auto-grab`, `housekeeping`, `matcher`, `suwayomi/sources`, the metadata sources - `comicvine`, `googlebooks`, `mal`, `nyt`, `flaresolverr`, `discover`, `search-providers` - and `notifications`, which are admin-only even on GET); **all writes are admin-only** and return their 401/403 as `{ "message": "..." }`.

### Torrent client - `GET|PUT /api/settings/torrent-client`

Exactly one torrent client (qBittorrent or rTorrent) is active at a time. Admin-only (Bearer tokens accepted).

**GET** returns `{ "kind": "qbittorrent" | "rtorrent" | null, "qbittorrent": { host, port, username, password, useHttps }, "rtorrent": { url, username, password }, "downloadDir", "pathMappings": [{ remote, local }], "leftoverCount" }`. Passwords are masked to `"****"` (`""` when unset). `leftoverCount` is the number of imported torrents the active client still holds: bookkeeprr asks the client (best-effort, a few seconds at most) which of its imported, still-attached downloads it still lists, and falls back to counting those rows when the client can't be reached.

**PUT** takes the same shape (without `leftoverCount`) plus optional `confirmClearOld` and `deleteOldData`. A blank or `"****"` password keeps the stored one only while that client's endpoint (qBittorrent host, port and `useHttps`; rTorrent url) is unchanged; if the endpoint changed, the password is cleared, so re-enter it. **200:** `{ "ok": true, "cleared": 0, "clearErrors": [] }`. Changing `kind` is refused with **409** `{ "reason": "active" | "leftovers", "count", "message" }`: `active` while the old client still has downloads in flight, `leftovers` when it still holds imported torrents. Resend with `confirmClearOld: true` to remove those torrents from the old client (with their data when `deleteOldData` is true; per-torrent failures are listed in `clearErrors` and do not block the switch); `cleared` is how many it removed. Only torrents the old client still lists count: imported rows whose torrent is already gone (for example removed by the Storage cleanup policy) are detached without a prompt. If the old client can't be reached, the 409 counts all imported, attached rows, and a confirmed switch detaches them with a single `clearErrors` entry instead of trying each removal. **400** `{ "error": "..." }` for an invalid body (one readable `field: problem` line per issue), including an rTorrent `url` that isn't http(s) or embeds credentials (`""` is allowed), a qBittorrent `host` containing `@` (both answer with a message telling you to use the username/password fields) and path mappings whose `remote` or `local` isn't an absolute path.

`POST /api/torrent-client/test` (admin-only) takes `{ "kind": "qbittorrent", host, port, username, password?, useHttps }` or `{ "kind": "rtorrent", url, username, password? }` and probes that client with the submitted, unsaved fields. A blank or `"****"` password falls back to the stored one only when the full endpoint matches the stored one (qBittorrent host, port and `useHttps`; rTorrent url); otherwise **400** `"Supply the credential to test a different host"` (also **400** for an rTorrent `url` that isn't http(s) or embeds credentials, or a qBittorrent `host` containing `@`). **200:** `{ "ok": true, "version": "..." }` (rTorrent reports the client and libtorrent versions, e.g. `"0.16.25 (libtorrent 0.16.25)"`); **502:** `{ "ok": false, "error": "..." }`.

`POST /api/torrent-client/test-path` (admin-only) takes `{ "path": "/downloads/x", "pathMappings"?: [{ remote, local }] }` (mappings default to the stored ones; supplied ones must use absolute paths, else **400**) and returns `{ "mapped": "<local path>", "exists": true }`.

### qBittorrent (deprecated) - `GET|PUT /api/settings/qbt`

**Deprecated:** use `/api/settings/torrent-client`. These routes follow the same stored-password rule (blank keeps it only for an unchanged host, port and `useHttps`; the test route answers 400 otherwise) and refuse a `host` containing `@` with **400**. They read and write only the `qbittorrent` block and never change the active client, except on a fresh install (no client chosen yet) where saving a configured qBittorrent block activates qBittorrent, so older mobile onboarding keeps working. `POST /api/qbt/test-connection` is likewise deprecated in favour of `POST /api/torrent-client/test`.

**Body (PUT):** `{ "host": "127.0.0.1", "port": 8080, "username": "admin", "password": "...", "useHttps": false }` - `password: ""` keeps the stored password only while host, port and `useHttps` are unchanged (otherwise it is cleared; no null-clear).

`POST /api/qbt/test-connection` (admin-only) with the same body (password optional - blank falls back to the stored one only when host, port and `useHttps` match the stored endpoint, else 400) returns `{ "ok": true }` on success or `{ "ok": false, "error": "..." }` on failure (with 502).

### Suwayomi - `GET|PUT /api/settings/suwayomi`

Suwayomi-Server as a second download client for manga and comics. Install sources in Suwayomi itself; bookkeeprr only picks from what is installed. Admin only, both verbs (401/403 use the `{ message }` envelope).

**Body (PUT, full replace):**

```json
{
  "enabled": true,
  "baseUrl": "http://suwayomi:4567",
  "authMode": "none",
  "username": "",
  "password": "",
  "preferredSources": [{ "id": "2499283573021220255", "name": "Example Source (EN)" }],
  "maxEnqueuePerSeriesPerCycle": 5,
  "maxConcurrentDownloads": 3
}
```

- `authMode`: `none`, `basic` (HTTP Basic) or `ui_login` (Suwayomi's login, tokens cached in memory). Suwayomi's `simple_login` mode is not supported.
- `password`: GET masks it to `"****"` (`""` when unset); `""` or `"****"` on PUT keeps the stored password, unless `baseUrl` moves to a different origin: then the stored password is cleared (send it again), so it is never sent to another server. There is no null-clear.
- `baseUrl` must be `http(s)` and must not embed credentials (**400** otherwise).
- `preferredSources` is the ordered list searched when proposing series links.

Saving drops cached Suwayomi login tokens (new credentials apply at once) and syncs the `suwayomi` indexer row: created on first save, enabled while Suwayomi is `enabled` with a `baseUrl`, disabled otherwise. The first enable, and any later save that changes the preferred sources (set or order) while enabled, queues one link-proposal pass over every eligible manga/comic series; a save that does both queues a single pass. The PUT's **200** is `{ "ok": true, "proposeJobId": 12 }`; `proposeJobId` is that job (poll `GET /api/jobs/[id]`), or `null` when the save queued none.

`POST /api/settings/suwayomi/test` (admin) probes the server: version (older than the minimum supported version fails), an authenticated read (proves the credentials) and the installed sources. The body is optional - `{ "baseUrl"?, "authMode"?, "username"?, "password"? }` - and omitted fields fall back to the stored settings; a blank password uses the stored one only when the URL has the same origin as the stored URL. **200:** `{ "ok": true, "version": "v2.4.2366", "sourceCount": 4, "downloadAsCbz": false }`, plus `"warning": "enable-download-as-cbz"` when bookkeeprr needs Suwayomi's "download as CBZ" setting on and it is off. Failure (including "not configured"): **502** `{ "ok": false, "error": "Suwayomi unreachable at http://suwayomi:4567" }`.

`GET /api/settings/suwayomi/sources` (admin) lists installed sources for the picker: **200** `{ "sources": [{ "id": "2499283573021220255", "displayName": "Example Source (EN)", "lang": "en", "isNsfw": false, "supportsLatest": true }] }`. `supportsLatest` is true when the source offers a Latest listing as well as Popular. The built-in Local source is never listed (it cannot download). Works while Suwayomi is turned off, so sources can be chosen before enabling it. **409** `{ "error" }` when no server URL is saved, **502** `{ "error" }` when it cannot be reached.

#### Suwayomi series links

Each manga/comic series can be linked to one Suwayomi manga. A background job proposes links: it searches the preferred sources in order with the series' English, romaji and native titles, keeps candidates the import title matcher accepts, and stores the one whose chapter count is closest to the series' total as `proposed` (`score` is that closeness, 0..1; below 0.2 nothing is proposed and the next source is tried). The job runs when a monitored manga/comic series is added, when monitoring is turned on, once over every series when Suwayomi is first enabled or its preferred sources change, and on demand. It never touches a `confirmed` or `rejected` link. A link is `broken` when its manga can no longer be fetched.

A link object:

```json
{
  "id": 1,
  "seriesId": 12,
  "sourceId": "2499283573021220255",
  "sourceName": "Example Source (EN)",
  "mangaId": 45,
  "mangaTitle": "Solo Leveling",
  "mangaUrl": "/manga/solo-leveling",
  "thumbnailUrl": "/api/v1/manga/45/thumbnail",
  "chapterCount": 200,
  "status": "proposed",
  "score": 0.98,
  "brokenReason": null,
  "createdAt": "2026-11-13T10:00:00.000Z",
  "confirmedAt": null,
  "lastCheckedAt": "2026-11-13T10:00:00.000Z"
}
```

- `GET /api/suwayomi/links?status=proposed|confirmed|rejected|broken` (admin only) - **200** `{ "links": [...] }`, each link plus `series: { id, title, contentType, granularity, coverUrl }` `needsGranularityChoice` and `matchReason` (a short reason for the score: title equality and chapter-count closeness for a proposed link, the broken reason for a broken one, `null` otherwise). Omit `status` for every link.
- `GET /api/suwayomi/unlinked` (admin) - **200** `{ "series": [{ id, title, contentType, granularity, coverUrl, rejected }] }`: manga and comic series with no link, or whose proposal was rejected (`rejected: true`). Backs the "Not linked" tab of the links review page.
- `POST /api/suwayomi/links/[seriesId]/confirm` (admin) - optional body `{ "switchToChapters"?: boolean, "ownedThroughChapter"?: number, "mangaId"?: number }`. **200** `{ "link", "needsGranularityChoice", "pollJobId" }`. Only a `proposed` or `rejected` link can be confirmed; any other status (e.g. `broken`) is **409** `{ "error": "link-not-confirmable", "detail" }` - re-link with the `PUT` below. `mangaId` is the proposal the client showed; if the stored proposal has changed since, **409** `{ "error": "proposal-changed" }`. Confirming queues a poll of the Suwayomi indexer; `pollJobId` is that job (poll `GET /api/jobs/[id]` to know when new releases are in), or `null` when Suwayomi is not configured.
- `POST /api/suwayomi/links/[seriesId]/reject` (admin) - **200** `{ "link", "needsGranularityChoice" }` with `status: "rejected"`. No more proposals for the series until it is linked by hand.
- `POST /api/suwayomi/links/[seriesId]/propose` (admin) - re-runs the proposal for this series in the background (only this job is started at once; other pending proposals keep waiting for the worker): **202** `{ "enqueued": true, "jobId": 7 }`. **400** for a series that is not manga or comic, **409** when Suwayomi is not configured.
- `GET /api/suwayomi/thumbnail?u=<path>` (admin) - proxies a manga thumbnail with the stored Suwayomi credentials. `u` is `/api/v1/manga/<id>/thumbnail` or that path as an absolute URL on the configured Suwayomi origin (query string dropped); anything else is **400** `{ "error" }`. **200** is the image bytes with the upstream `image/*` `Content-Type` and `Cache-Control: private, max-age=86400`. **409** `{ "error": "Suwayomi is not configured" }` when Suwayomi is not configured (the same body as the other Suwayomi routes), **502** when it fails or does not return an image.
- `GET /api/suwayomi/manga/[mangaId]` (admin) - one Suwayomi manga: **200** `{ "mangaId", "title", "url", "realUrl", "thumbnailUrl", "author", "artist", "description", "genres", "status", "sourceId", "sourceName", "chapterCount" }`. The lookup also refreshes the manga's chapter list from its source, so successful results are cached for 10 minutes. `sourceId` and `sourceName` are empty strings when Suwayomi reports no source. **400** for a non-numeric id, **404** `{ "error" }` when Suwayomi does not know the manga, **409** when not configured, **502** when Suwayomi fails.
- `GET /api/suwayomi/match?contentType=manga|comic&q=&sourceId=&mangaId=` (admin) - metadata candidates for a Suwayomi manga being added: **200** `{ "candidates": [{ "result", "library" }], "linkedSeries" }`. Manga searches AniList, MyAnimeList and MangaDex (each only while enabled in the Search Providers setting); comic searches ComicVine. `result` has the shape of a Discover search result; at most 8 candidates. `library` is `{ "seriesId", "title", "kind" }` or `null`: the library series of the same content type the candidate already is, by a shared provider id (`kind: "id"`) or else the same title, ignoring case (`kind: "title"`). `linkedSeries` is `{ "seriesId", "title" }` for the series with a confirmed link to `sourceId` + `mangaId` (both must be sent), else `null`. **400** for an invalid query, **409** when not configured.
- Discover search, browse and category results (`GET /api/discover/search`, `/api/discover/browse`, `/api/discover/category`) each carry `inLib` (boolean) and `inLibSeriesId` (the id of the library series of the same content type with the same title, ignoring case; lowest id when several match; `null` when none, and always `null` for Suwayomi results). Use `inLibSeriesId` to link to the series page; `inLib` is kept for older clients.
- `GET /api/discover/search?q=&contentType=&provider=&sourceId=&page=` - `contentType` (`manga` | `light_novel` | `comic` | `ebook` | `audiobook`, default `all`) routes the search to that type's providers only and returns that type's full result set; `all` fans out to every type and, after de-duplication, keeps the top 10 results of each content type (so a type with many hits cannot crowd out the others). **200** `{ results, tookMs, providerErrors, errors?, hasNextPage? }`. A result may carry `status` (`releasing` | `finished` | `hiatus` | `cancelled`) when the provider reports it (AniList, MyAnimeList, MangaDex). `notConfigured` lists providers that are switched on but not set up and were therefore skipped (no outage): `{ provider, contentType, settingsPath }` with `provider` `comicvine` (no API key), `googlebooks` (no API key), `mal` (no client id) or `novelupdates` (no FlareSolverr; a direct fetch is blocked by Cloudflare, so NovelUpdates is not searched without it). Clients show one "not set up" hint per provider linking to `settingsPath`, not an outage notice; these providers never appear in `providerErrors` for being unconfigured. `providerErrors` is always present: one `{ provider, contentType, message }` per provider that failed, threw or timed out (`provider` is e.g. `anilist`, `mal`, `mangadex`, `comicvine`, `openlibrary`, `googlebooks`, `audnex`, `itunes`, `novelupdates`, `suwayomi`; `contentType` is `null` for Suwayomi, whose `message` is prefixed with the source name). The other providers' results are still returned, so clients should show a non-blocking notice naming the failed providers. Credentials echoed in a provider's message (`api_key=`, `api-key=`, `apikey=`, `x-api-key=`, `key=`, `token=`, `refresh_token=`, `id_token=`, `passwd=`, `mam_id=`, a `SID=` cookie, ..., JSON fields such as `"password": "..."`, an `X-Api-Key:` or `Authorization:` header, and `user:pass@` URL userinfo) are redacted, in both `providerErrors` and `errors`. The same redaction applies to the `error` / `detail` of the Discover browse, category and resolve-audiobook error responses. `errors` is the older map (keyed by content type on a typed search, by fan-out entry on `all`, by `suwayomi:<sourceId>` for Suwayomi) and omits some failures (MyAnimeList, NovelUpdates, iTunes); prefer `providerErrors`.
- `GET /api/discover/browse?contentType=&provider=&sourceId=` - **200** `{ rows, providerErrors }`. A row whose provider fails or times out comes back empty and the provider is listed in `providerErrors` (same shape as search; with a `provider` filter only that provider's failures are listed). Suwayomi browse errors stay a **502**.
- `GET /api/discover/detail?contentType=&source=&id=&mdexId=&title=` - extended detail for a Discover result: **200** an object whose fields are all optional and best effort (a missing value is omitted, a provider failure yields what already resolved or `{}`): `description`, `totalVolumes`, `totalChapters`, `mangadexId`, `status` (`releasing|finished|hiatus|cancelled|not_yet_released`), `staff` (`[{ name, role }]`, roles normalised to `Story|Art|Story & Art|Author|Illustrator` where recognised, otherwise the source's role string), `narrators` (audiobooks), `genres` (deduped, at most 12; at most 6 for ebooks from Open Library subjects) and `totalIssues` (ComicVine volumes). `source` is one of `anilist`, `mal`, `mangadex`, `comicvine`, `openlibrary`, `googlebooks` (id `gb:<volumeId>`, synopsis), `audnex`, `itunes` (id `itunes:<id>`, synopsis, author and genre), `nyt`, `librivox`; NovelUpdates results have no detail source. **400** for an invalid query. Not in the OpenAPI spec (covered by the `/api/discover/**` allowlist entry).
- `GET /api/series/[id]/suwayomi/search?sourceId=&q=` (admin) - searches one source (`q` defaults to the series title): **200** `{ "results": [{ "mangaId", "title", "url", "thumbnailUrl" }] }`. **400** for the Local source (`"0"`), **409** when not configured, **502** when Suwayomi fails.
- `GET /api/series/[id]/suwayomi/link` - **200** `{ "link": {...} | null, "needsGranularityChoice": false }`.
- `PUT /api/series/[id]/suwayomi/link` (admin) - manual pick, confirmed at once (replaces any existing link, including a rejected one): `{ "sourceId", "sourceName", "mangaId", "mangaTitle", "mangaUrl", "thumbnailUrl"?, "chapterCount"?, "switchToChapters"?, "ownedThroughChapter"? }`. **200** `{ "link", "needsGranularityChoice", "pollJobId" }` (`pollJobId` as for confirm). This is also how a `broken` link is re-linked. Once linked, a series whose `coverUrl` is empty or an admin-only `/api/suwayomi/thumbnail` URL gets `/api/series/<id>/suwayomi-cover` as its cover (a real metadata cover is kept).
- `DELETE /api/series/[id]/suwayomi/link` (admin) - **200** `{ "ok": true, "deleted": true }` (`deleted: false` when there was no link).
- `GET /api/series/[id]/suwayomi-cover` (any signed-in user) - the thumbnail of the Suwayomi manga the series is linked to (confirmed or broken link), fetched with the stored Suwayomi credentials. The image comes only from the stored link; any query string is ignored. **200** is the image bytes with the upstream `image/*` `Content-Type` and `Cache-Control: private, max-age=86400`. **404** `{ "error" }` when the series has no such link, **503** when Suwayomi is not configured, **502** when it fails or does not return an image. A series linked (on create with `suwayomiLink`, or later with `PUT .../suwayomi/link`) whose cover is empty (or the admin-only `/api/suwayomi/thumbnail` URL) gets this path as its `coverUrl` once the link is made.

**Volume series with no volume mapping.** When a volume-granularity series has no chapter mapped to a volume, Suwayomi chapters can never be bundled into volumes, so confirm and the manual `PUT` both need `switchToChapters`. Without it they return **409** `{ "error": "needs-granularity-choice", "ownedVolumeFiles": 3 }` and change nothing. `ownedVolumeFiles` counts the series' volume files: when it is above 0, ask the user how far those volumes go and send the answer as `ownedThroughChapter`. `true` switches the series to chapter granularity, stores `ownedThroughChapter` (no floor when omitted) and confirms, all in one transaction, and records a `series.update` audit event; every known chapter numbered at or below the floor then counts as owned, so only later chapters are fetched. `ownedThroughChapter` without `switchToChapters: true` is **400**. `false` confirms, but the series gets no Suwayomi grabs (`needsGranularityChoice` stays `true` in responses so clients can say why). The floor can be changed or cleared later with `PATCH /api/series/[id]`.

### Naming templates - `GET|PUT /api/settings/naming`

**Query:** `contentType` (one of the five).

**Body (PUT):** `{ "templates": { "series_folder": "{author}/{series_title}", "volume": "{series_title} - {volume:00}.{ext}", "chapter": "...", "batch": "..." } }`

Template syntax: see [use.md → Naming templates](./use.md#naming-templates). Validation errors include the template position that failed.

**200 (PUT):** `{ "ok": true, "misplacedFiles": 12 }`. `misplacedFiles` counts tracked files of that content type that a rename would now move; nothing moves until a rename (or Rename all) runs.

**`{group_path}` token** (library groups, `series_folder` only): expands to the series' library-group ancestry joined with `/` - e.g. `"Engineering/Architecture"` - and collapses to `""` when the series is ungrouped (a trailing slash is dropped automatically, so `{group_path}/{series_title}` renders as just `{series_title}` at the library root). Each group-name segment is path-sanitized individually. The token is **forbidden** in `volume`, `chapter`, and `batch` templates (it contains path separators; `validateTemplate` returns an error when it appears outside a folder template). Note the spelling: **`{group_path}`** (library folder) is distinct from **`{group}`** (release group / scan group, used in folder-templates for some indexers and rejected outside folder templates by the same mechanism); the two tokens are independent and not interchangeable.

All five content-type `series_folder` defaults include a `{group_path}/` prefix, so grouped series land in the correct subfolder automatically on the next rename pass.

### ComicVine - `GET|PUT /api/settings/comicvine` (admin-only GET)

**Body (PUT):** `{ "apiKey": "..." }` (`""` keeps the stored key). `POST /api/comicvine/test-connection` (admin-only) validates the key against ComicVine's `/api/issues/?limit=1` endpoint (blank/absent falls back to the stored key; 400 when neither yields one).

### Metadata-provider keys - `GET|PUT /api/settings/{googlebooks,mal,nyt}` (admin-only GET)

Same shape as ComicVine: `{ "apiKey": "..." }` (MAL uses `{ "clientId": "..." }`). GET masks to `"****"`; `""` (or the literal `"****"`) on PUT keeps the stored value. MAL and NYT also have admin-only probes - `POST /api/settings/mal/test` / `POST /api/settings/nyt/test` with an optional `clientId`/`apiKey` (omit to test the stored one) → `{ "ok": true }` or 502 `{ "ok": false, "error": "..." }`.

### Prowlarr connection - `GET|PUT /api/settings/prowlarr`

**Body (PUT):** `{ "url": "...", "apiKey": "..." }` - `""`/`"****"` keeps the stored key; `url` is always applied. (The sync/test actions live under [Indexers](#indexers): `POST /api/indexers/prowlarr/{sync,test}`.)

### FlareSolverr - `GET|PUT /api/settings/flaresolverr` (admin-only GET)

**Body (PUT):** `{ "url": "http://flaresolverr:8191" }` - not a secret, round-trips unmasked; `""` disables. `POST /api/settings/flaresolverr/test` (optional `url`, omit to test the stored one) solves a Cloudflare-protected probe page → `{ "ok": true }` or 502 `{ "ok": false, "error": "..." }`.

### Discover - `GET|PUT /api/settings/discover` (admin-only GET)

`{ "trendingSource": "anilist" | "mal" }`.

### Search providers - `GET|PUT /api/settings/search-providers` (admin-only GET)

A flat boolean map of the discovery search providers (`anilist`, `mal`, `mangadex`, `comicvine`, `openlibrary`, `audnex`, `novelupdates`). PUT is a strict full replace - every key required. A provider switched off is never called: not by search, and not by the Discover browse rows or `GET /api/discover/category` (AniList off drops the manga Popular / New this week rows and the light-novel rows, and Trending switches to MyAnimeList when it is configured and enabled; Open Library off drops the ebook row; ComicVine off drops the comic row).

### Storage - `GET|PUT /api/settings/storage` (admin-only GET)

`{ "contentTypePaths": { "<contentType>": { "libraryRoot", "qbtCategory" } }, "torrentCleanup": { "mode", "ratio?", "seedMinutes?", "deleteFiles" }, "imageCache": { "enabled", "dir" } }`. `imageCache` is optional on PUT (older clients); schema failures and a non-empty `libraryRoot` that is not an absolute path return **422**.

### Notifications - `GET|PATCH /api/settings/notifications` (admin-only GET)

**Body (PATCH):** `{ "discordWebhookUrl": "...", "discordUsername": "bookkeeprr", "discordAvatarUrl": "...", "appriseUrl": "https://apprise.example/notify/...", "eventGrabSuccess": true, "eventImportSuccess": true, "eventFailure": true, "eventUpdateAvailable": true }`

GET masks the webhook URLs to `"••••••••"` (`null` when unset) and adds `discordWebhookConfigured` / `appriseConfigured` booleans. GET also returns `deliveryStatus: { discord, apprise }`, each `{ lastSuccessAt, lastErrorAt, lastError }` (ISO timestamps; sends are retried 3 times and `lastError` is the final error of the latest failed delivery). `eventUpdateAvailable` is stored for compatibility but not consulted: update announcements follow `notifyOnIntegrations` in the updates config.

`POST /api/settings/notifications/test` (admin-only; it sends a real message) fires a synthetic event through every configured transport and returns per-transport status: `{ "discord": "ok", "apprise": "ok" }` or `{ "discord": "not-configured", "apprise": { "error": "..." } }`.

### Audiobookshelf - `GET|PATCH /api/settings/library-sync/audiobookshelf`

Admin only, every route below included (401/403 use the `{ message }` envelope).

**Body (PATCH):** `{ "baseUrl": "https://abs.example", "apiToken": "...", "libraryId": "...", "contentTypes": ["audiobook"], "enabled": true }`

- `GET /api/settings/library-sync/audiobookshelf/libraries` → `{ "libraries": [{ "id": "...", "name": "...", "mediaType": "book" }] }` for populating the library-picker dropdown.
- `POST /api/settings/library-sync/audiobookshelf/test` → triggers a library scan and returns `{ "ok": true }` or 502. Works while the integration is turned off (off only means imports do not trigger it); **503** when no URL, token and library are saved.

### Calibre - `GET|PATCH /api/settings/library-sync/calibre`

Admin only, every route below included (401/403 use the `{ message }` envelope).

**Body (PATCH):** `{ "baseUrl": "https://calibre.example:8080", "username": "...", "password": "...", "libraryId": "...", "contentTypes": ["ebook"], "enabled": true }`

`POST /api/settings/library-sync/calibre/test` triggers a refresh, also while the integration is turned off (**503** when no server URL is saved). Returns 502 with a typed error code (e.g. `unsupported-version`) if Calibre's content-server is older than v6.

### API key - `GET|PATCH /api/settings/api-key`

Admin only (both verbs; 401 when not signed in, 403 for non-admins). Both need the admin's own sign-in (session cookie, forward-auth, mobile Bearer): a personal API key or an AI agent gets **403**, so a leaked key cannot read or replace the system key. `GET` → `{ "enabled", "key", "createdAt" }` - the key comes back in **plaintext** when enabled (the admin UI shows it for copy/paste), `""` when disabled. `PATCH { "action": "generate" }` rotates and returns the new key; `{ "action": "disable" }` clears it. `POST /api/settings/api-key/test` validates the `X-Api-Key` header you send (no body): `{ "ok": true }` on match, 401 `{ "ok": false, "error": "key mismatch" }` otherwise, and 401 `{ "ok": false, "error": "no API key is enabled" }` when no key is set (the gate then refuses every `X-Api-Key` request). See [Authentication](#authentication) for how the key gates `/api/*`.

### Auto-grab - `GET|PATCH /api/settings/auto-grab` (admin-only GET)

`GET` returns the config blob bare: `{ "dryRun": false, "stallTimeoutMinutes": 30 }`. `stallTimeoutMinutes` (integer 5-1440, default 30) is how long a torrent may make no progress before the watcher fails it and removes it from the torrent client (its data is kept; a release whose downloads stall twice is rejected). `PATCH` is a strict partial merge returning `{ "config": { ... } }` (422 on schema failure).

### Housekeeping - `GET /api/settings/housekeeping` + four PATCH subroutes (admin-only)

`GET` returns all four retention blobs: `{ "jobs": { "terminalDays", "errorDays" }, "backups": { "daily", "monthlyDay1" }, "visibility": { "auditRetentionDays", "logRetentionDays" }, "releases": { "keepPerSeries", "olderThanDays" } }`. Each blob is written via its own strict-partial PATCH - `/api/settings/housekeeping/{jobs,backups,releases,visibility}` → `{ "config": { ... } }` (422 on schema failure).

### Updates - `PATCH /api/settings/updates`

Strict partial merge of `{ "frequency": "hourly"|"daily"|"weekly"|"off", "behavior": "notify"|"auto-download"|"auto-install", "notifyOnIntegrations", "showChangelogOnFirstLaunch" }` → `{ "config": { ... } }`. (The combined read lives at `GET /api/updates`.)

### Public URL - `GET|PUT /api/settings/public-url`

The external origin bookkeeprr is reached at, used for OAuth issuer and metadata URLs and for client setup snippets. `GET` returns `{ "url": "https://books.example.com" | null, "effective": "https://books.example.com" }`; `effective` is the origin in use: the saved `url`, else `X-Forwarded-Proto` + `X-Forwarded-Host`, else the `Host` header (as `http`). `PUT` (admin) takes `{ "url": string | null }` - an `http(s)` origin with no path (a trailing `/` is dropped), or `null` to go back to auto-detection - and returns the same shape. **422** on a non-http(s) scheme or a path, query or fragment.

### Matcher - `GET /api/settings/matcher` + three PATCH subroutes (admin-only)

`GET` → `{ "weights": { scoring integers + minSeeders }, "adultFilter": { "enabled", "blockedCategories" }, "autoReplay": bool }`. The `weights` blob carries the scoring weights (`groupTopWeight`, `groupStepDown`, `batchBonus`, `seederMultiplier`, `trustedBonus`, `remakePenalty`) plus `minSeeders` - a hard pre-grab floor (default `1`): releases with fewer seeders are rejected with reason `insufficient-seeders` before grabbing, and `0` disables the filter. Strict-partial PATCHes at `/api/settings/matcher/{weights,adult-filter}` → `{ "config": { ... }, "autoReplayEnqueued?": { "runId" } | { "error" } }` (the extra field appears when "auto-replay on save" is on), and `/api/settings/matcher/auto-replay` `{ "enabled": bool }` → `{ "enabled": bool }`.

---

## Health & first-run

### `GET /api/health`

**200:** `{ "status": "healthy", "worker": { "heartbeatAgeMs": 12345 }, "timestamp": 1750000000000 }` while the worker heartbeat is fresh (≤ 3 minutes old). **503** with the **same body shape** (`status: "unhealthy"`, `heartbeatAgeMs: null` when no heartbeat was ever recorded) otherwise. `timestamp` is epoch ms.

### `GET /api/first-run/status`

**200:** `{ "complete": true|false }`. The Next.js middleware uses this to gate access to the wizard.

### `POST /api/first-run/complete`

Sets the first-run flag. Called by the wizard after the user finishes the setup steps. **200:** `{ "ok": true }`.

The wizard's write and probe routes (`POST /api/first-run/complete`, `POST /api/first-run/media-root`, `GET /api/first-run/check-paths`) are open only while no account exists. The wizard creates the admin first and then calls them with that admin's session cookie or mobile bearer token; once any account exists, other callers get **401** `{ "message": "Unauthorized" }` (not signed in) or **403** `{ "message": "Forbidden" }` (not an admin). `GET /api/first-run/status` stays open.

---

## Quirks & inconsistencies

These are real and intentional (or grandfathered) for now. Documented so integrators aren't surprised.

1. **Settings verbs split between PUT and PATCH.** qBT, naming, ComicVine, Google Books, MAL, NYT, Prowlarr, FlareSolverr, discover, search-providers, and storage use `PUT` (full replace). Notifications, library-sync, api-key, auto-grab, housekeeping, updates, and matcher use `PATCH` (merge). The empty-string-means-keep idiom makes them behave similarly in practice, but the verb is different.
2. **Success envelopes vary.** Resource endpoints (`GET/POST/PATCH /api/series`) return the full object. Most setting updates return `{ "ok": true }`, but the strict-partial-merge family (auto-grab, housekeeping, updates, matcher) returns `{ "config": { ... } }` and api-key returns the key blob. Scan confirm returns operation results `{ "seriesId, importedCount, skippedCount }`. Grab returns `{ "downloadId, qbtHash, status }`. No top-level `{ "data": ... }` wrapper.
3. **`GET /api/series/search`** uses `hits` for manga and `results` for comic/light_novel/ebook/audiobook. Will likely be unified to `results` in a future cleanup. The legacy `POST /api/series/search` returns `{ hits }` with no `contentType` discriminator.
4. **`GET /api/quality-profiles`** returns the array directly - not wrapped in `{ "profiles": [...] }`. This is the one read endpoint that doesn't follow the resource-family wrapping convention.
5. **Few batch operations.** The only bulk endpoints are `POST /api/downloads/retry-failed` (re-search every failed download) and `DELETE /api/downloads/history` (clear terminal download rows). There is no general bulk delete / bulk update; hit the per-item endpoints in a loop.
6. **No pagination on `/api/downloads` or `/api/series/[id]/releases`** - both are capped at 200 most-recent rows.
7. **No `DELETE` endpoints for settings** - on the PATCH family (notifications, library-sync), clearing a field means PATCHing it to `null`, not deleting the resource. The PUT family's secrets (qBT password, ComicVine/Google Books/NYT keys, MAL Client ID, Prowlarr key) reject `null` and cannot be cleared via the API once set - only replaced.
8. **Path exposure in scan.** `GET /api/scan/groups` returns absolute filesystem paths from the host. It is admin-only; if you proxy it to less-trusted users, scrub the response.
9. **`POST /api/series` response shape differs per branch.** The manga/comic/ebook/audiobook branches return the full created series row; the `light_novel` branch returns just `{ "id": 7 }`. Follow up with `GET /api/series/[id]` if you need the full row after an LN create.
10. **Admin download-control errors use `{ "message": ... }`.** The admin-gated download endpoints (`pause` / `resume` / `pause-all` / `retry` / `retry-failed` / `DELETE [hash]` / `DELETE history`) return their errors as `{ "message": "..." }`, not the shared `{ "error": ... }` envelope.

---

## Readarr-compatible surface (`/api/readarr/v1/*`)

Calibre-Web-targeted adapter that exposes a subset of Readarr's v1 API. The native `/api/*` surface stays unchanged. Both surfaces sit behind the same auth gate (see [Authentication](#authentication) above) - a session cookie or `X-Api-Key` both work; compat clients (Calibre-Web) send the `X-Api-Key` header. All five bookkeeprr content types are surfaced through this API. Errors use Readarr's `{ "message": "...", "description?": "..." }` envelope, not the native `{ "error": ... }` one.

### Quick reference

| Method | Path                              | Purpose                                                                                                                         |
| ------ | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/readarr/v1/system/status`   | Connection test.                                                                                                                |
| GET    | `/api/readarr/v1/qualityprofile`  | Quality profiles, Readarr-shaped.                                                                                               |
| GET    | `/api/readarr/v1/metadataprofile` | Five profiles: 1=ebook, 2=audiobook, 3=light_novel, 4=manga, 5=comic.                                                           |
| GET    | `/api/readarr/v1/rootfolder`      | Media roots, one per content type.                                                                                              |
| GET    | `/api/readarr/v1/author`          | Authors (= bookkeeprr series), all 5 content types.                                                                             |
| POST   | `/api/readarr/v1/author`          | Add a series to monitoring.                                                                                                     |
| GET    | `/api/readarr/v1/author/{id}`     | Single author detail.                                                                                                           |
| PUT    | `/api/readarr/v1/author/{id}`     | Update `rootPath`, `monitoring`, `qualityProfileId`.                                                                            |
| DELETE | `/api/readarr/v1/author/{id}`     | Delete the bookkeeprr series. Honors `deleteFiles=true` (also removes files on disk + torrents); otherwise files are untouched. |
| GET    | `/api/readarr/v1/author/lookup`   | Federated metadata search (`?term=…`), 5 providers.                                                                             |
| GET    | `/api/readarr/v1/book`            | Books (= volumes of all series).                                                                                                |
| POST   | `/api/readarr/v1/book`            | Add a single-volume series.                                                                                                     |
| GET    | `/api/readarr/v1/book/{id}`       | Single book detail.                                                                                                             |
| PUT    | `/api/readarr/v1/book/{id}`       | Update volume title.                                                                                                            |
| DELETE | `/api/readarr/v1/book/{id}`       | Delete the volume; series stays.                                                                                                |
| GET    | `/api/readarr/v1/book/lookup`     | Federated lookup, Book-shaped (`?term=…`).                                                                                      |
| GET    | `/api/readarr/v1/command`         | Recent jobs in Readarr command shape (last 50).                                                                                 |
| GET    | `/api/readarr/v1/command/{id}`    | Single command status - maps to bookkeeprr `jobId`.                                                                             |
| POST   | `/api/readarr/v1/command`         | Dispatches to bookkeeprr's job kinds (see below).                                                                               |
| GET    | `/api/readarr/v1/queue`           | Live downloads, paginated.                                                                                                      |
| GET    | `/api/readarr/v1/history`         | Grabbed + imported + failed events, paginated.                                                                                  |
| GET    | `/api/readarr/v1/health`          | Empty array (stub - Readarr clients only check the shape).                                                                      |

### Authentication

Single static `X-Api-Key`, generated under **Settings → API Access** - the intended mode for Readarr-compat clients (Calibre-Web's integration only knows how to send this header). The `/api/readarr/v1/*` routes pass through the same global auth gate as the native surface, so a session cookie works too; what does NOT work is a bare request - once any user exists, requests without a valid key or session get 401 (`/api/health` and `/api/first-run/status` stay exempt).

**Writes follow the native series rules.** Adding (`POST /author`, `POST /book`) is open to any authenticated caller, like native `POST /api/series`. Changing or removing (`PUT`/`DELETE /author/{id}`, `PUT`/`DELETE /book/{id}`) and `POST /command` are admin-only for user actors: a session cookie, mobile Bearer token, personal API key or forward-auth identity must belong to an admin, otherwise the route returns `403 { "message": "Forbidden" }` (members are not signed out). The system `X-Api-Key` is always allowed, so Readarr-compatible tools keep working. `GET` routes are open to any authenticated caller.

```bash
# Generate
curl -X PATCH http://localhost:3000/api/settings/api-key \
  -H 'Content-Type: application/json' \
  -d '{"action":"generate"}'

# Use
curl -H 'X-Api-Key: <key>' http://localhost:3000/api/readarr/v1/system/status
```

### Mapping rules

- **Readarr Author** = bookkeeprr `series`, one-to-one. Multiple series by the same human author surface as multiple Readarr authors.
- **Readarr Book** = bookkeeprr `volume`. Single-volume series have exactly one book.
- **`foreignAuthorId` / `foreignBookId`** = `openlibrary_id` (ebook), `asin` (audiobook), `anilist_id` (light_novel, manga), `mangadex_id` (manga fallback when no anilist_id), `comicvine_id` (comic). All emitted as strings.
- **Comic author name** falls back to `publisher` when present.
- **All 5 content types** appear in `/author` and `/book` responses.

### `POST /command` semantics

| Readarr command                                                     | bookkeeprr job                                                    |
| ------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `RefreshAuthor`, `RefreshBook`, `RefreshAuthors` (with `authorId`)  | `metadata_hydrate` (or `comicvine_hydrate` for comic series)      |
| `AuthorSearch`, `BookSearch`, `MissingBookSearch` (with `authorId`) | `series_release_search` for that series (a pending one is reused) |
| `RescanFolders`                                                     | `library_scan`                                                    |
| anything else                                                       | accepted, no-op (status `completed`)                              |

The response's `id` is the bookkeeprr `jobId`; poll `GET /command/{id}` for status.

### `/queue` notes

- Returns rows from `downloads` where `status != 'imported'`. Imported downloads move to `/history`.
- `sizeleft` is `0` and `timeleft` is `"00:00:00"` - bookkeeprr doesn't track byte-level progress at the queue level.
- Pagination via `?page=` and `?pageSize=` (max 200).
- `downloadId` is the download's `clientRef`. `downloadClient` is `qBittorrent`, `rTorrent` or `Suwayomi`; Suwayomi rows report `protocol: "unknown"`.

### `/history` notes

- Union of three event types: `grabbed` (every download), `bookFileImported` (every imported library file), `downloadFailed` (failed downloads with errors).
- Capped at the most recent 1000 events to bound the in-memory merge.
- Events for cascade-deleted series disappear. A permanent audit log is available via the audit endpoints.

### Configuring Calibre-Web

Point Calibre-Web's Readarr integration at `http://<host>:<port>/api/readarr/v1`, paste the X-Api-Key, click Test. Calibre-Web will probe `system/status`, `qualityprofile`, `metadataprofile`, and `rootfolder` - all four must return 200.

---

## Versioning & future work

There is **no API version prefix on the native surface.** Every native endpoint is at `/api/*`. The Readarr-compatible adapter lives at `/api/readarr/v1/*`. If we ever break the native API, we'll either version it (`/api/v2/*`) or - more likely - add a `/api/native/v1/*` alias for stability and let `/api/*` drift forward.

**The jobs list is a recent-tasks view, not a queue API.** `GET /api/jobs` (admin) returns the 50 most recent user-facing jobs with scheduler housekeeping left out; there is no filtering, paging, cancel or re-run. Job rows are an internal queue, pruned by housekeeping; endpoints that enqueue work always hand you the `jobId` to poll with `GET /api/jobs/[id]`. (The Readarr-compat surface also exposes `GET /api/readarr/v1/command` - the 50 most recent jobs in Readarr's command shape.)
