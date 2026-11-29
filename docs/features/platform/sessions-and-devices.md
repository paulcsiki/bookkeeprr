# Sessions, devices and mobile pairing

## What it is

Once signed in, a browser holds a session cookie and a phone holds a Bearer token. This page covers how those credentials are issued, listed, refreshed and revoked: web sessions, the mobile sign-in hand-off and QR pairing, "sign out everywhere", and what a password change or admin reset revokes.

## User flow (web)

- **Account > Devices** (`/account/devices`, `components/SessionsSection.tsx`): every signed-in browser with its user agent, IP and last activity; sign out one device, sign out all other devices, **Sign out everywhere** (confirm dialog), and **Connect the mobile app** which opens a QR code (`components/shell/MobileAppDialog.tsx`).
- The account menu's **Sign out** calls `POST /api/auth/logout`.
- `/account/sessions` redirects to `/account/devices`.

## How it works

### Web sessions

- `server/db/sessions.ts:createSession`: a 32-byte random token (`server/auth/session-token.ts`) goes into the cookie; the `sessions` primary key stores only its SHA-256 (`hashSessionToken`), so the database and its backups hold no usable session. `expires_at` = creation + 30 days, plus user agent, client IP and the `remember` choice. Lookups hash the presented cookie; a value that already looks like a stored hash is never accepted as a cookie. Rows from releases that stored the raw token are hashed in place: all at once when the worker starts (`hashLegacySessionTokens`) and on first use otherwise, so nobody is signed out.
- Cookie (`server/auth/session-cookie.ts:setSessionCookie`): `bookkeeprr_session`, `HttpOnly; SameSite=Lax; Path=/`, `Secure` when the request is HTTPS (or `X-Forwarded-Proto: https`). "Keep me signed in" on sets `Max-Age` of 30 days; off sets a browser-session cookie. OIDC and forward-auth sessions use the same builder (`buildSessionCookie`), so they get `Secure` on HTTPS too. The sign-in page passes "Keep me signed in" to `GET|POST /api/auth/oidc/start` as `remember=0` when it is off; it travels in the signed pending cookie and the callback sets a browser-session cookie. The mobile hand-off and forward-auth always remember.
- Sessions are rolling. Each authenticated request calls `refreshSession`, which updates `last_seen_at` at most once a minute and, at most once a day, moves `expires_at` to 30 days from now. When the expiry moves on a "Keep me signed in" session, the proxy re-issues the cookie with a fresh 30-day `Max-Age` (`server/auth/session-cookie.ts:buildRenewedSessionCookie`); a browser-session cookie is left as is. A session therefore ends after 30 days without activity. Sessions of OIDC and forward-auth accounts are capped at 7 days from creation and are never rolled past that, so those users sign in through the provider again at least weekly. Mobile Bearer tokens are separate and keep their own fixed expiry.
- `GET /api/auth/sessions` lists the caller's sessions; the id shown is the first 12 characters of the stored token hash; `current` marks the cookie's own session. `DELETE /api/auth/sessions/{prefix}` revokes one (409 for an ambiguous prefix, 400 for the current session; personal API keys get 403).
- Expired rows are pruned by housekeeping (`pruneExpiredSessions`).

### Mobile tokens

- `server/mobile/tokens.ts:issueMobileToken`: opaque token + refresh token, stored only as SHA-256 hashes in `mobile_tokens`, 90-day expiry, a label and an install id. The label is the app's own `device_name` when it sends one (native sign-in, its two-factor step, first-admin setup and the QR / browser hand-off exchange), else the User-Agent (a coarse platform guess for the exchange). A refresh with a `device_name` fills a missing label but never replaces one. `resolveBearerToken` updates `last_used_at`; expired tokens are deleted when presented.
- Refresh: `POST /api/mobile/auth/refresh` `{ refreshToken }` (anonymous; the refresh token is the credential) trades the pair for a new one valid 90 days from now for the same install (`rotateRefreshToken`, done in place on the install's row under the write lock, so concurrent refreshes never leave two live rows); the old bearer token stops working at once. The previous refresh token is still accepted for 60 seconds after a rotation, and after that for as long as the new pair has not been used (a bearer request with it, or its refresh token presented), so an app that never received the response, or crashed before saving it, can retry and gets a fresh pair, and every token handed out in that window keeps working; presenting the previous token once the new pair was used (and 60 seconds passed), or one from an earlier rotation, is reuse and signs that install out (the row is deleted, 401). A disabled account gets 401. An app that refreshes stays signed in while it is used; builds that never refresh keep their 90-day token. Unknown refresh tokens and exchange codes are turned away without taking the write lock, and bad ones are counted per address against a budget of their own, far larger than sign-in's (300 per 15 minutes, no escalating lockout, so phones behind one proxy address are not locked out together; the same bad token repeated is cut off after 10): past it the route answers a bad token with 429 and `Retry-After`. The budget is only checked when a token or code is not found, so a valid one always gets through, even while another client on the same address is over it.
- Phones of OIDC and forward-auth accounts follow the same absolute lifetime as their web sessions: the token lives at most 7 days from the install and a refresh never extends it past that, so the user pairs again through the provider at least weekly (an older install is signed out on its next request or refresh; the refresh answers 401 with `code: sso-lifetime` so the app can say to scan a new code). Removing someone at the identity provider therefore ends their phone access within 7 days, without disabling the account here.
- Sign-out from the app: `POST /api/mobile/auth/logout` (Bearer) deletes the calling token only.
- **Account > Devices** lists paired phones under **Paired phones** (`GET /api/auth/devices`: label, paired, last used, `current` for a Bearer caller) with a per-phone **Sign out** (`DELETE /api/auth/devices/{id}`, audited as `mobile_device.revoke`; a personal API key gets 403). Other devices and browsers are untouched.
- Issued by the native sign-in routes, by `POST /api/mobile/exchange` and by the mobile change-password route.

### Sign-in hand-off and QR pairing

- **Hand-off:** the app opens the web sign-in (or OIDC start) with `return_to=bookkeeprr://...` (`server/mobile/return-to.ts:validateReturnTo` accepts only that scheme). On success the server creates a 60-second single-use exchange code (`server/mobile/exchange-codes.ts:createExchangeCode`, stored hashed) and redirects (302 for a plain form post, `{ redirect_to }` JSON for fetch callers) to the deep link with `?exchange=`. A temporary-password user gets no code until the password is changed.
- **QR pairing:** a signed-in user (own sign-in only; API keys and agents get 403) calls `POST /api/mobile/pair-code`, which mints a 5-minute exchange code shown as a QR code. `POST /api/mobile/pair-code/status` lets the dialog follow it (pending, scanned, done, failed with a reason; `server/mobile/pair-status.ts`). "Regenerate" revokes the previous code, and `POST /api/mobile/pair-code/revoke` `{ code }` revokes a still-unredeemed code (always 200, audited as `mobile.pair_code_revoke` only when a code was deleted). The web dialog calls it when it is closed, unmounted or the page is hidden while still waiting for a phone, so a code that was shown stops working once nobody is showing it.
- **Exchange:** `POST /api/mobile/exchange` (public, gated by the code) consumes the code (deleted on first use, valid or not), refuses disabled users and users who must change a password (403 with a reason), then issues a token pair.

### Sign out, sign out everywhere, password changes

- `POST /api/auth/logout`: deletes the cookie's session and clears the cookie (204). The mobile app signs out with `POST /api/mobile/auth/logout`, which deletes its token and, with `{device_token}`, its push registration; see [sign-out-and-device-data.md](../mobile/sign-out-and-device-data.md).
- `server/auth/sign-out-everywhere.ts:signOutEverywhere` revokes web sessions, mobile tokens, unredeemed exchange / pair codes, AI agent grants and the mobile app's push registrations (a phone that stays signed in registers again on its next launch), and bumps the credential epoch (killing pending two-factor challenges and known-device tokens). Optionally it rotates the iCal feed token. Personal API keys are not touched.
- `POST /api/auth/logout/all` (cookie or mobile Bearer; API keys and agents get 403): everything above including the feed link; the caller is signed out too but keeps a known-device token.
- `POST /api/auth/change-password` (cookie or mobile Bearer): checks the current password (skipped for a forced change), then revokes every other credential (feed link kept); a browser gets a fresh session cookie, a phone keeps its token.
- `POST /api/users/{id}/reset-password` (admin): sets a temporary password and revokes the same set for the target, rotating the feed link; an admin resetting their own password keeps the credential the request came with.

## Data

- `sessions` (SHA-256 of the cookie token, user, created, expires, last seen, user agent, IP, remember).
- `mobile_tokens` (hashes, expiry, label, install id, last used), `mobile_exchange_codes` (hash, user, expiry), `mobile_push_devices`.
- `users.credential_epoch`.

## Content-type differences

None.

## Edge cases and invariants

- A request with a session cookie is always authenticated by the cookie path for personal-key and mobile Bearer checks: a stale `Authorization` header on a browser request is ignored.
- Exchange and pair codes are single-use and deleted even when expired.
- `remember` is preserved when a password change re-issues the cookie.
- Signing out everywhere must also kill exchange codes and the credential epoch, or a pending code or challenge could mint a fresh credential afterwards.

## Related

- [authentication.md](authentication.md), [api-keys.md](api-keys.md), [mcp-and-oauth.md](mcp-and-oauth.md), [account.md](account.md)
- [docs/api.md - Auth endpoints](../../api.md#auth-endpoints), [docs/api.md - Mobile pairing](../../api.md#mobile-pairing), [docs/api.md - Mobile native sign-in](../../api.md#mobile-native-sign-in)
