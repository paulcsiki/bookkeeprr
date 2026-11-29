# Authentication (sign-in)

## What it is

How a person proves who they are: local email + password (with optional two-factor codes), single sign-on through one OpenID Connect provider, or forward-auth headers from a reverse proxy that already signed the user in. Machine credentials (personal API keys, the instance `X-Api-Key`, mobile tokens, AI agent tokens) are covered in [api-keys.md](api-keys.md), [sessions-and-devices.md](sessions-and-devices.md) and [mcp-and-oauth.md](mcp-and-oauth.md).

## User flow (web)

- `/login` (`app/login/page.tsx`, `LoginForm.tsx`): email + password, "Keep me signed in", and a "Sign in with ..." button when OIDC is configured. When password sign-in is turned off (SSO only) only the SSO button is shown. A `?next=` deep link survives the redirect.
- After a correct password on an account with two-factor on, the form asks for a 6-digit code or a recovery code (`xxxx-xxxx-xxxx`).
- A temporary password (set by an admin or the reset script) lands on `/change-password` before anything else.
- Wrong credentials say "Invalid username or password"; a disabled account says "Account disabled" only after the correct password; a lockout says "Too many attempts. Try again in ...".
- Admins configure SSO and forward-auth under **Settings > Sign-in** (`/settings/auth`: `OidcForm`, `ForwardAuthForm`, `PublicUrlForm`).

## How it works

### Local password sign-in

`app/api/auth/login/route.ts:POST`:

1. Validates `return_to` (mobile hand-off; must be `bookkeeprr://...`, see [sessions-and-devices.md](sessions-and-devices.md)).
2. Refuses with 403 when password sign-in is off (`server/db/settings/oidc.ts:isLocalLoginDisabled`), before looking at the credentials.
3. Reserves a rate-limit slot (`server/auth/sign-in-guard.ts:beginSignInAttempt`) so parallel guesses count before argon2 finishes.
4. `server/auth/local-login.ts:checkLocalCredentials`: unknown users and external (OIDC / forward-auth) users still pay an argon2 verify against a dummy hash, so timing does not reveal which emails exist.
5. Two-factor on: returns `{ requiresTotp: true, challengeToken }` (a short-lived signed token, `server/auth/totp-challenge.ts`); rate-limit counters are not cleared yet.
6. Otherwise creates a session (`server/db/sessions.ts:createSession`), sets the `bookkeeprr_session` cookie and a known-device cookie, and records a login event.

The mobile app has its own native routes (`/api/mobile/auth/login`, `/login/totp`, `/change-password`) that return a Bearer token instead of a cookie and never turn a temporary password into a token.

### Two-factor (TOTP)

- Enrol on **Account > Sign-in & security**: `POST /api/auth/me/totp/setup` returns a secret + otpauth URI, `POST /api/auth/me/totp/enable` confirms with a code and the current password and returns recovery codes. Disable (`DELETE /api/auth/me/totp`) and regenerate recovery codes need the current password. Only local accounts can enrol. Only the user's own sign-in (session, forward-auth, mobile Bearer) may change these; API keys and agents get 403.
- `app/api/auth/login/totp/route.ts:POST` verifies a code: each TOTP time step is recorded (`totpLastStep`) under the write lock so a code cannot be replayed; a recovery code is spent atomically. A valid but already-used code gets a distinct "already used" message and is not counted as a guess. Five wrong codes kill the challenge (`BOOKKEEPRR_TOTP_MAX_ATTEMPTS`).
- Challenge tokens are bound to the user's credential epoch and password fingerprint, so a password change or "sign out everywhere" invalidates pending challenges.
- Secrets are stored in `users.totp_secret_encrypted`, AES-256-GCM encrypted (`server/auth/totp.ts`). The key is `BOOKKEEPRR_TOTP_ENC_KEY` (32 bytes, base64) when set, otherwise the key file `<config dir>/totp-secret.key`, generated on first use (mode 0600). At startup the worker encrypts any secret still stored in plaintext (`server/auth/totp-migrate.ts:encryptPlaintextTotpSecrets`). Only when no key is available at all (no env key and no config dir) are secrets stored as given. A secret that cannot be decrypted (key file lost or key changed) logs a warning and fails as a wrong code, never a server error.
- Recovery: an admin can turn another user's two-factor off with **Settings > Users > Reset two-factor** (`POST /api/users/{id}/reset-two-factor`, `app/api/users/[id]/reset-two-factor/route.ts`). It clears the secret, recovery codes and last accepted step and bumps the credential epoch (pending two-factor steps and remembered devices stop working); the user signs in with the password and can enroll again. It needs the admin's own sign-in (a personal API key or AI agent gets 403), answers 409 when two-factor is off or the target is the admin's own account (that is turned off from Account, which asks for the password), and is audited as `totp.reset`. A sole admin with no other admin to ask runs `reset-user-password --reset-2fa <username>` inside the container (`server/auth/cli-reset-password.ts:cliResetTwoFactor`, same clearing via `server/auth/two-factor-reset.ts`); the password is untouched.
- OIDC and forward-auth sign-ins do not ask for a bookkeeprr second factor; the identity provider is responsible.

### Rate limiting and known devices

`server/auth/sign-in-limiter.ts` (in-process, reset on restart): per-account (5 failures) and per-IP (20) budgets, a 30-second first lockout doubling up to an hour, failures remembered for a day after a lockout. A private-network IP over its budget still admits attempts for accounts under their own budget (a missing trusted-proxy entry must not lock everyone out). All values are tunable with `BOOKKEEPRR_SIGNIN_*` (see [deploy.md - Sign-in rate limits](../../deploy.md#sign-in-rate-limits)).

A **known-device token** (`server/auth/known-device.ts`; cookie `bookkeeprr_device` scoped to `/api/auth`, or the `X-Bookkeeprr-Device` header from the app; a one-year signed JWT) proves the device completed a full sign-in before. It lifts the account and IP lockouts for that account and gives the device its own small budget; it never replaces the password. It is bound to the password hash and the credential epoch. "Opportunistic" tokens handed to clients that were merely signed in already share one per-user budget.

Signed-in routes that ask for the current password (`server/auth/sign-in-guard.ts:confirmCurrentPassword`) use a separate per-user budget and answer 403 (not 401) for a wrong password.

Admins can clear a lockout with **Settings > Users > Unlock sign-in** (`POST /api/users/{id}/unlock-sign-in`).

### OpenID Connect

- `GET|POST /api/auth/oidc/start` (`app/api/auth/oidc/start/route.ts`): discovery (`server/auth/oidc/discovery.ts`), PKCE S256 verifier, `state` and `nonce`, kept with the "Keep me signed in" choice (`remember=0` when off) in a signed, HttpOnly, 10-minute cookie `bookkeeprr_oidc_pending` scoped to `/api/auth/oidc` (`server/auth/oidc/state-cookie.ts`). The redirect URI is built from the request's host (`X-Forwarded-Proto` / `X-Forwarded-Host` / `Host`); the provider must have it registered.
- `GET /api/auth/oidc/callback`: checks the cookie signature and `state`, then runs `authorizationCodeGrant` with the PKCE verifier, expected state and nonce. Reads `sub`, `iss` and the configured username / email / groups claims. Username = username claim, else the email's local part, else `oidc-<sub prefix>`. Failures render a small HTML error page with a link back to `/login`.
- Provisioning (`server/auth/external-provision.ts:provisionExternalUser`): an existing account is matched by `(issuer, subject)`. A disabled account is refused before provisioning (403 page "This account is disabled. Ask an admin.", `oidc_login_failure` with reason `user_disabled`, no session). Every sign-in, new or existing, needs an allowed group when the list is non-empty (403 page otherwise), so removing a user from the allowed groups at the provider stops their next sign-in and, at that attempt, ends every session, mobile token and agent grant the account already holds (a disabled account's attempt does the same). Sessions of OIDC and forward-auth accounts also have an absolute lifetime of 7 days (never rolled past it), so an active user goes back through the provider at least weekly and is checked again; a new account also needs auto-create on; a username already owned by another account is refused (409 page). Admin groups decide the role on every sign-in, except that the only remaining admin is never demoted.
- Success creates a session (browser-session cookie when "Keep me signed in" was off, see [sessions-and-devices.md](sessions-and-devices.md)) and redirects to the sanitized `next` (or, for the mobile app, to `return_to` with a one-time exchange code).
- **SSO only** (`localLoginDisabled`): password sign-in routes answer 403. It can only be on while OIDC is configured. `BOOKKEEPRR_ALLOW_LOCAL_LOGIN=1` is the break-glass override. Existing sessions, mobile tokens, API keys and forward-auth keep working.
- Admin routes: `GET|PATCH /api/auth/oidc/config`, `POST /api/auth/oidc/test` (admin, own sign-in only); `GET /api/auth/oidc/info` is public (whether SSO is offered and its label).

### Forward-auth

`server/auth/forward-auth/middleware.ts:tryForwardAuth` runs on every request:

1. Only when enabled with at least one trusted proxy and a user header.
2. The TCP peer (`server/auth/forward-auth/peer.ts:extractPeerIp`) must be inside a trusted CIDR. The peer is stamped by the production server wrapper (`apps/web/server-wrapper.mjs`, header `x-bookkeeprr-peer`, honoured only when `BOOKKEEPRR_PEER_STAMPED=1`); `X-Forwarded-For` never decides trust.
3. When a shared-secret header is configured it must match (constant-time compare over SHA-256 digests).
4. `server/auth/forward-auth/provision.ts:findOrProvisionForwardAuthUser` maps the user header to a `forward_auth` account (same provisioning rules as OIDC, with the role recomputed on each request and the last-admin guard). A disabled account, an account (new or existing) without an allowed group, auto-create off, or a username owned by a local / OIDC account fail with 401 and a `forward_auth_login_failure` log. A failure also ignores any session cookie on that request. A role change is written at once; otherwise `last_login_at` (and the audit event for a held last-admin guard) is written at most once a minute per user, not on every request.
5. On success the proxy keeps a valid `bookkeeprr_session` cookie of the same user (refreshing it), and mints one only for a browser page load (a non-`/api/` path with `Sec-Fetch-Mode: navigate`, or without that header an `Accept` that includes `text/html`). API calls and non-browser clients without a cookie are authenticated from the headers on every request and leave no session rows.

Enabling requires a successful **Validate connection** (`POST /api/auth/forward-auth/validate`) from a browser that goes through the proxy. Requests that do not come from a trusted peer fall through to the normal credentials, so `/login` keeps working on direct access.

### Client IP

`server/auth/forward-auth/peer.ts:extractClientIp` gives the address used for rate limits, audit events and session records: the peer, or, when the peer is a trusted proxy (forward-auth list plus `BOOKKEEPRR_TRUSTED_PROXIES`), the rightmost `X-Forwarded-For` hop that is not itself trusted. Entries in the settings list must be CIDRs (validated on save). In `BOOKKEEPRR_TRUSTED_PROXIES` a bare address counts as a single host (`/32` or `/128`); an entry that is neither an address nor a CIDR is ignored with a warning in the log. An untrusted private peer that sends `X-Forwarded-For` is noted and shown to admins as a proxy warning.

### Signing secret

`server/auth/signing-secret.ts`: every server-signed token (TOTP challenge, mobile password-change token, known device, OIDC state, reader links) uses a key derived with HKDF from one secret: `BOOKKEEPRR_SESSION_SECRET` (32+ characters) or a random per-install secret stored in `settings` (`app-signing-secret`).

## Data

- `users` (see [users-and-roles.md](users-and-roles.md)); `sessions`.
- Settings rows: `oidc-config` (issuer, client id/secret, scopes, claim names, groups, auto-create, `localLoginDisabled`), `forward-auth-config` (enabled, trusted proxies, header names, shared secret, groups, auto-create), `app-signing-secret`.
- Audit / log events: login success / failure, logout, OIDC and forward-auth role recomputes, password changes.

## Content-type differences

None.

## Edge cases and invariants

- Never reveal whether an account exists: same message and timing for unknown user and wrong password; "disabled" only after the right password.
- Password routes check SSO-only before reading credentials.
- A correct password on a two-factor account settles no rate-limit counters; only the second factor does.
- Identity headers are trusted only from the stamped TCP peer; never add client ranges to the trusted list.
- External accounts have `password_hash = NULL`; password, delete-account and 2FA routes answer 400 for them.

## Related

- [sessions-and-devices.md](sessions-and-devices.md), [users-and-roles.md](users-and-roles.md), [account.md](account.md), [first-run.md](first-run.md)
- [docs/use.md - OIDC](../../use.md#openid-connect-oidc-sign-in), [docs/use.md - Forward-auth](../../use.md#forward-auth-reverse-proxy-sso), [docs/deploy.md - Reverse proxy](../../deploy.md#reverse-proxy), [docs/api.md - Auth endpoints](../../api.md#auth-endpoints)
