# Updates and "what's new"

## What it is

bookkeeprr checks the public releases for a newer version, shows it to admins with its changelog and upgrade instructions for the way the server is deployed, can announce it on Discord / Apprise, and shows every user a "what's new" dialog once after an upgrade.

## User flow (web)

- **Settings > Updates** (`/settings/updates`, `UpdatesForm.tsx`, admin only; the rail shows a badge when an update is available): current and latest version, release notes, **Check now**, check frequency (Hourly / Daily / Weekly / Off), behaviour (Notify; Auto-download and Auto-install are shown as not supported and fall back to notify), "Show what's new after updating", "Announce updates on Discord and Apprise", and "How bookkeeprr is running" (detected Docker / Kubernetes / standalone, overridable) which picks the upgrade instructions.
- `ChangelogDialog` (in the app layout) opens once per new version for each user when "Show what's new" is on, and records the version as seen.

## How it works

- `server/jobs/kinds/updates-check.ts:updatesCheckDescriptor` (scheduled hourly at minute 17; one attempt): skips when frequency is `off` or the last check is newer than the frequency's interval (hourly, daily or weekly, less a 5-minute tolerance so a tick that lands just short of the interval still runs), unless forced; fetches the latest 10 GitHub releases (`server/integrations/github/client.ts:fetchReleases`), ignores prereleases, stores the newest stable release in `updates.state`, and stores `fetchError` on failure.
- When the newest tag is newer than the running version (`server/util/semver.ts:compareSemver`, `server/build-info.ts`) and differs from the previously stored one, it calls `notify({ kind: 'update-available' })`. `notify` sends it to Discord / Apprise only when the Updates "Announce updates on Discord and Apprise" toggle is on (the notifications `eventUpdateAvailable` flag is not consulted), and pushes it to every admin whose own update push toggle is on (see [notifications.md](notifications.md)).
- Routes: `GET /api/updates` (admin: config, state, running version), `POST /api/updates/check` (admin, forced check, rate-limited), `GET /api/updates/releases` (admin), `PATCH /api/settings/updates` (admin), `PATCH /api/settings/deployment-mode` (admin; `server/deployment/mode.ts` detects Kubernetes by `KUBERNETES_SERVICE_HOST`, Docker by `/.dockerenv`).
- Mobile app updates are separate from the server version: `GET /api/mobile/version` (anonymous) reports `app_latest`, the newest app build live in both stores, with `app_store_url` and `play_store_url`. It comes from a constant bumped after both stores approve a build, so a server never advertises a build that is not yet installable; `BOOKKEEPRR_MOBILE_LATEST_VERSION` overrides it. The app prompts only when it is older than `app_latest`.
- "What's new": `GET|POST /api/updates/changelog-seen` (any user credential: browser session, forward-auth, mobile Bearer, personal API key or AI agent; the X-Api-Key system actor gets 401) and `/api/mobile/changelog-seen` (mobile) read and write `users.last_seen_changelog_version`.

## Data

- Settings `updates.config` (`frequency`, `behavior`, `notifyOnIntegrations`, `showChangelogOnFirstLaunch`; an older `{ enabled }` shape is migrated on read), `updates.state` (latest version, URL, body, published, `fetchedAt`, `fetchError`), deployment-mode override.
- `users.last_seen_changelog_version`.

## Content-type differences

None.

## Edge cases and invariants

- A manual check always fetches (bypasses frequency and `off`), so a stale `fetchError` can be cleared by hand.
- Prereleases are never offered.
- The announcement fires once per new tag, not on every check.

## Related

- [notifications.md](notifications.md), [jobs.md](jobs.md)
- [docs/deploy.md - Updating](../../deploy.md#updating), [docs/maintain.md - Updating bookkeeprr](../../maintain.md#updating-bookkeeprr)
