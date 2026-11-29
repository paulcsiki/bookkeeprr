# First-run setup

## What it is

The wizard a fresh install shows before anything else: create the first admin, confirm the library folder, optionally connect a download client, then launch. Until an account exists the whole app redirects here.

## User flow (web)

`/first-run` (`app/first-run/page.tsx`, `OnboardingStage.tsx`, steps in `app/first-run/steps/`):

1. **Welcome.**
2. **Account** (`AccountStep`): email, password and confirmation with a strength meter. Creates the admin through `POST /api/auth/register-first-admin` and signs this browser in.
3. **Storage** (`StorageStep`): shows the config directory and the media root with their status (`writable`, `not-writable`, `missing`). When `BOOKKEEPRR_MEDIA_ROOT` is not set, the user can type a folder, check it (`GET /api/first-run/check-paths`) and save it (`POST /api/first-run/media-root`).
4. **Downloads** (`DownloadsStep`, `QbtStep`, `SuwayomiCard`): optional qBittorrent connection (saved with `PUT /api/settings/qbt`, tested with `POST /api/qbt/test-connection`) and optional Suwayomi.
5. **Launch** (`LaunchStep`): saves an unsaved library folder, then `POST /api/first-run/complete`; then **All set** links into the app.

Reloading mid-wizard keeps the progress that is on the server (the admin exists, settings saved) and names the signed-in admin. Once `first-run.complete` is true, `/first-run` redirects to `/library`.

## How it works

- `proxy.ts`: while `countUsers() == 0`, every path except `/first-run`, `/api/first-run/*`, `/api/health`, `/api/auth/*`, the anonymous mobile routes and the OAuth public endpoints redirects to `/first-run`. After the first account exists the normal sign-in gate applies (only `/api/first-run/status` stays anonymous).
- `server/first-run/gate.ts:requireSetupAccess`: `check-paths`, `media-root` and `complete` are open while no account exists and admin-only afterwards.
- `app/api/auth/register-first-admin/route.ts:POST`: validates the email and password policy, applies the per-IP sign-in budget, refuses with 409 when a user exists, and inserts with `server/db/users.ts:insertFirstUser`, which re-checks "no users" under the write lock, so two racing registrations cannot both create an admin. Returns 201 with a session cookie and a known-device cookie.
- `POST /api/mobile/auth/register-first-admin` is the same for the mobile app (returns a Bearer token).
- `server/first-run/paths.ts:resolveFirstRunPaths` reports the paths and whether they came from environment variables.

## Data

- `users` (the first admin, `must_change_password = false`).
- Settings: `first-run` complete flag, media root (when not set by environment), qBittorrent / Suwayomi connection.
- Audit: `first_run.complete`, media-root changes.

## Content-type differences

None in the wizard. The media root holds one folder per content type, created later by the library code.

## Edge cases and invariants

- Exactly one first admin: the "no users" check and the insert happen under one lock.
- Before the first account exists, the wizard routes are anonymous unless the operator sets `BOOKKEEPRR_SETUP_TOKEN` (`server/first-run/setup-token.ts`). With it set, `register-first-admin` (web and mobile) needs `setupToken` in the body or the `X-Bookkeeprr-Setup-Token` header (403 `{ message }` otherwise, counted against the sign-in IP budget), `requireSetupAccess` refuses the first-run routes without the header, the account step shows a **Setup token** field, and `GET /api/mobile/handshake` reports `setup_token_required: true`. Without it, the account step recommends setting one for internet-exposed installs.
- Skipping the wizard after the account step is possible (the app works without `complete`); the flag only stops `/first-run` from showing again.

## Related

- [authentication.md](authentication.md), [users-and-roles.md](users-and-roles.md)
- [docs/use.md - First-run wizard](../../use.md#first-run-wizard), [docs/deploy.md - First-run wizard](../../deploy.md#first-run-wizard)
