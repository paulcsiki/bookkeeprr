# Account pages

## What it is

Every user's own settings: identity and avatar, password and two-factor, signed-in devices, personal API keys, AI agents and appearance. Reached from the account menu in the top bar.

## User flow (web)

`app/(app)/account/layout.tsx` loads the signed-in user once (`account-me.tsx`) and renders a left rail (`components/AccountRail.tsx`, items in `components/shell/account-nav.ts`); below `lg` a select replaces the rail. `/account` redirects to `/account/profile`.

| Page                     | Component                                                                               | What it does                                                                                                                                                                                                                                                                                                                              |
| ------------------------ | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/account/profile`       | `ProfileSection`                                                                        | Display name and email (`PATCH /api/auth/me/profile`), avatar upload / remove (`POST`/`DELETE /api/auth/me/avatar`), and the **Delete account** card (`DELETE /api/auth/me` with the current password). External accounts see where their identity comes from and that an admin removes them; the only admin sees why they cannot delete. |
| `/account/security`      | `SecuritySection`                                                                       | Change password (`POST /api/auth/change-password`) and two-factor setup / disable / new recovery codes (`TotpSetupDialog`). External accounts see a note instead of both cards.                                                                                                                                                           |
| `/account/devices`       | `SessionsSection`                                                                       | Signed-in browsers, sign out one / others / everywhere, connect the mobile app by QR. See [sessions-and-devices.md](sessions-and-devices.md).                                                                                                                                                                                             |
| `/account/notifications` | `NotificationsSection`                                                                  | Which events push to the mobile app on your paired phones (grab, import, failure, update). Your own choice; the server's Discord / Apprise messages stay in Settings. While the cloud connection is unavailable the page says so and the choices are saved for later. See [notifications.md](notifications.md).                           |
| `/account/api-keys`      | `ApiKeysSection`                                                                        | Personal API keys. See [api-keys.md](api-keys.md).                                                                                                                                                                                                                                                                                        |
| `/account/ai-agents`     | `AiAgentsSection`, `ConnectAgentPanel`, `ConnectedAgentsList`, `CreateAgentTokenDialog` | MCP URL and per-client setup steps, connected agents with Revoke, and a headless agent token. See [mcp-and-oauth.md](mcp-and-oauth.md).                                                                                                                                                                                                   |
| `/account/appearance`    | `AppearanceSection`                                                                     | Mode and accent theme. See [appearance.md](appearance.md).                                                                                                                                                                                                                                                                                |

Legacy paths redirect: `/account/sessions` to Devices, `/account/two-factor` to Security, `/account/danger` to Profile's delete card.

## User flow (mobile)

Settings > Account (`screens/settings/MobAccount.tsx`) has the same details, password, two-factor and delete cards. Under the photo, **Upload photo** (or **Change photo**) opens the system photo picker, which scales the pick to 512 px and hands HEIC over as JPEG, then posts it to `POST /api/auth/me/avatar`; **Remove photo** calls `DELETE`. A photo over 1 MiB or not PNG / JPEG / WebP is refused with a plain message. The cached greeting avatar is re-downloaded under a new file name so the new photo shows at once.

## How it works

- `GET /api/auth/me` returns the user (id, username, email, display name, role, `mustChangePassword`, avatar URL, `authSource`, `totpEnabledAt`, `soleAdmin`) for any user credential, or `{ user: null }`. For a plain session cookie it also issues a known-device cookie if the browser has none.
- `DELETE /api/auth/me`: local accounts only; the current password is checked on the signed-in budget (403 when wrong, 429 when locked); the last enabled admin gets 409; deletion cascades to sessions and other per-user rows and clears the cookie.
- Avatars are served by `GET /api/auth/me/avatar/{userId}` to any signed-in user, with a long cache lifetime. Every `avatarUrl` the server returns (`/api/auth/me`, `/api/mobile/me`, `/api/users`, `/api/dashboard`, the avatar upload response, the leaderboard and profile data) is `/api/auth/me/avatar/{userId}?v=<avatar_updated_at epoch ms>` (`lib/avatar-url.ts:avatarUrlFor`), so an upload changes the URL and clients refetch. The stamp belongs to the avatar alone (`users.avatar_updated_at`), so signing in or editing the account neither changes the URL nor tells other members when someone last signed in. The unversioned URL keeps working; `avatarUrl` is `null` when no avatar is set.
- `GET|PATCH /api/auth/me/notifications` (any user credential) reads and saves the push toggles; its older `event*` flags are kept for older app builds and have no effect.

## Data

- `users` (display name, email, avatar path, password hash, TOTP columns).
- Avatar files under the config directory.

## Content-type differences

None.

## Edge cases and invariants

- Every `/api/auth/me*` route accepts the mobile Bearer token as well as the cookie; the mobile app signs out on 401, so these routes must keep answering 401 only for a missing or invalid credential and 403 for "not allowed".
- Password, two-factor and delete-account actions are only for local accounts (400 otherwise). For a password change by an OIDC or forward-auth account the message is "Password change is not available for single sign-on accounts."

## Related

- [authentication.md](authentication.md), [sessions-and-devices.md](sessions-and-devices.md), [api-keys.md](api-keys.md), [mcp-and-oauth.md](mcp-and-oauth.md), [appearance.md](appearance.md)
- [docs/api.md - Auth endpoints](../../api.md#auth-endpoints)
