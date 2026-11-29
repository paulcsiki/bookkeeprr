# Cloud connection

## What it is

An optional, opt-in link to a hosted bookkeeprr cloud service, needed only for mobile push notifications. The web surfaces are switched off at build time (`apps/web/src/lib/features.ts:CLOUD_FEATURES_ENABLED = false`) until the service ships: the settings entry is hidden and the pages redirect to `/settings`.

## User flow (web)

When enabled: **Settings > Cloud connection** (`/settings/cloud`, admin only) shows the status (tenant id, accepted terms, last registration error) or an off-state panel; `/settings/cloud/connect` shows the terms and privacy versions to accept and connects; a disconnect dialog removes the link and the cloud-held data.

## How it works

- `POST /api/settings/cloud/connect` (admin): registers the install (`server/cloud/client.ts:CloudClient.register` with the install UUID, `BOOKKEEPRR_PUBLIC_FQDN` and the accepted terms versions), stores the tenant id; 409 when already connected; 502 with the error stored as `lastRegisterError` on failure.
- `POST /api/settings/cloud/disconnect`, `GET /api/settings/cloud`, `GET /api/settings/cloud/terms` (admin). While the build flag `CLOUD_FEATURES_ENABLED` is off, all four cloud routes (including `connect`) answer 404 (`server/cloud/feature-gate.ts:cloudFeatureOff`), so nothing can register with the cloud service before it is deployed.
- `server/cloud/access-token.ts:ensureAccessToken` exchanges a JWT signed with the install key (`server/cloud/key.ts`, `jwt.ts`) for a short-lived access token, cached in settings.
- `cloud_key_rotation` job (monthly) rotates the signing key; no-op when disconnected (`server/cloud/rotation.ts`).
- Push delivery: see [notifications.md](notifications.md).

## Data

Settings `cloud` (enabled, base URL, tenant id, install UUID, accepted versions and time, cached access token, last error) and key material under the config directory.

## Content-type differences

None.

## Edge cases and invariants

- Never return the cached access token to the client (the settings page strips it).
- Push is best effort: every cloud failure is logged and swallowed.

## Related

- [notifications.md](notifications.md), [jobs.md](jobs.md)
