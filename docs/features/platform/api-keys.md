# API keys

## What it is

Two kinds of static key exist:

- **Personal API keys** (`bkr_...`): created by any user under **Account > API keys**, sent as `Authorization: Bearer bkr_...`, and act as that user with that user's role.
- **The instance key** (`X-Api-Key`): one per server, managed by admins under **Settings > API access**, used by Readarr-compatible tools. It authenticates as the `system` actor, which is not a user.

## User flow (web)

- `/account/api-keys` (`components/ApiKeysSection.tsx`): list keys (name, 8-character prefix, created, last used), create a key (name, 1 to 100 characters; the plaintext is shown once), revoke a key.
- `/settings/api` (`ApiKeyCard.tsx`, admin only): shows whether the instance key is on, reveals it for copying, regenerates or disables it, and tests it.

## How it works

### Personal keys

- `server/db/api-keys.ts:generateApiKey`: `bkr_` + 32 random bytes (base64url). Only the SHA-256 hash and an 8-character display prefix are stored (`personal_api_keys`).
- `server/auth/session-middleware.ts:authenticateRequest` checks a `Bearer bkr_` header (only when no session cookie is present), looks up the hash, skips disabled users and records `last_used_at` (fire and forget).
- Creation (`POST /api/auth/me/api-keys`) needs the user's own sign-in: another API key or an AI agent gets 403, so a leaked key cannot mint siblings. Listing and revoking accept any user credential; `DELETE /api/auth/me/api-keys/{id}` only finds the caller's own keys.
- A key can do whatever its user can, except the routes that refuse delegated credentials (two-factor changes, password change, sign out everywhere, session revoke, pair codes, the instance key, promoting / demoting / disabling / deleting admins). See [users-and-roles.md](users-and-roles.md).
- Keys are not revoked by a password change, an admin reset or "sign out everywhere". Disabling the user stops them.

### Instance key

- `server/db/settings/api-key.ts` stores `{ enabled, key, createdAt }`. `GET /api/settings/api-key` returns the key in plaintext to an admin using their own sign-in; `PATCH { action: "generate" | "disable" }` rotates or clears it.
- `server/readarr/auth.ts:validateApiKey` compares SHA-256 digests in constant time. With no key enabled, `X-Api-Key` authenticates nothing.
- The `system` actor passes the global gate, so it can call every route that has no own gate (the Readarr surface, Discover, downloads list, grabbing a known release, ...). `requireAdmin` and user-scoped routes answer it with 401.
- `POST /api/settings/api-key/test` checks the `X-Api-Key` header of the request against the stored key: `{ ok: true }` on a match, 401 `{ ok: false, error }` on a mismatch or when no instance key is enabled.

## Data

- `personal_api_keys` (user, name, key hash, prefix, created, last used).
- Settings row for the instance key.
- Audit events: `apikey.create`, `apikey.revoke`, settings changes.

## Content-type differences

None.

## Edge cases and invariants

- Plaintext personal keys are shown exactly once; never store or log them.
- A browser request that carries a session cookie is authenticated by the cookie even if it also sends a `bkr_` header.
- The instance key is never a user: routes that act as or audit a specific user must refuse it.

## Related

- [users-and-roles.md](users-and-roles.md), [readarr-compat.md](readarr-compat.md), [account.md](account.md)
- [docs/api.md - Conventions](../../api.md#conventions)
