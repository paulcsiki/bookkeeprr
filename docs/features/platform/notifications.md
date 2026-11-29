# Notifications

## What it is

Server-wide outgoing messages about grabs, imports, failures and available updates, sent to a Discord webhook and / or an Apprise endpoint, plus (when the optional cloud connection is on) mobile push. Configured by admins; there are no per-user notification preferences.

## User flow (web)

**Settings > Notifications** (`/settings/notifications`, `NotificationsForm.tsx`, admin only): Discord webhook URL, bot name and avatar URL, Apprise URL, toggles for grab success, import success and failure, and **Send test**. Stored secrets come back masked; an empty field keeps the stored value. The "announce updates" toggle lives on **Settings > Updates** ([updates.md](updates.md)).

## How it works

- `server/notifications/index.ts:notify(event)`: loads the settings, returns early unless the event's toggle is on (`eventGrabSuccess`, `eventImportSuccess`, `eventFailure`; `test` always passes; `update-available` follows Settings > Updates "Announce updates on Discord and Apprise"), formats it once (`server/notifications/format.ts:formatEvent`) and sends to each configured transport through `server/notifications/delivery.ts:deliverWithRetry`: a failed send is retried up to 3 times (1 s, 2 s, 4 s), except after a 4xx other than 408 / 429 (a deleted webhook or wrong URL), and no retry starts once 8 seconds have passed since the first attempt, so a dead target holds the grab or import for about ten seconds at most. Discord and Apprise are sent side by side. Each outcome is stored per target in the `notifications.delivery_status` setting (`lastSuccessAt`, `lastErrorAt`, `lastError`); the final failure is logged at warn level and written to the audit log as `notification.failed`. `GET /api/settings/notifications` returns it as `deliveryStatus`, and the Discord and Apprise cards on Settings > Notifications show "Last delivered ..." or "Last delivery failed ...: <error>". Delivery never throws into the grab or import that sent the event.
- `server/notifications/discord.ts:sendDiscord`: one embed (title, event label, overview, inline fields, release title block, cover as thumbnail and image), at most one message per 2 seconds per process, 5-second timeout.
- `server/notifications/apprise.ts:sendApprise`: `POST { title, body, type }` JSON, 5-second timeout.
- `server/notifications/push.ts:sendPush`: only when the cloud connection is registered; looks up registered device tokens of every enabled user and calls the cloud push endpoint with a deep link (`bookkeeprr://library/series/{id}` or `bookkeeprr://activity`). Push recipients are chosen per user (`server/notifications/index.ts:pushRecipients`): every enabled user (admins only for `update-available`) whose own push toggle for the event is on (`user_notification_preferences.push_grab_success`, `push_import_success`, `push_failure`, `push_update_available`, all on by default), edited on **Account > Notifications** (`GET|PATCH /api/auth/me/notifications`). The Discord / Apprise event toggles do not affect push, and push toggles do not affect Discord / Apprise. The server-wide `push*` flags in the stored settings are no longer consulted; an upgrade copies a server-wide "off" onto every existing user once. An `update-available` event goes to Discord / Apprise only when Settings > Updates "Announce updates" is on, but is pushed to every admin who kept that push toggle on.
- Callers: the grabber (grab success / failure), the import job (`safeNotifyImportSummary`: one message per import run with the file count; `safeNotifyFailure`), the update check (`update-available`).
- `POST /api/settings/notifications/test` sends a test to each configured transport directly and returns `{ discord, apprise }` as `ok`, `not-configured` or `{ error }`.

## Data

- Settings row `notifications` (`server/db/settings/notifications.ts`): webhook / Apprise URLs, Discord name and avatar, four event toggles, four push toggles.
- `mobile_push_devices` (device tokens registered by the app via `/api/mobile/push/register`).

## Content-type differences

The formatted embed uses the series' content type for labels and metadata fields; delivery is the same for every type.

## Edge cases and invariants

- A notification failure must never fail a grab or an import (every send is wrapped).
- Import notifications are one per run, not one per file.
- Admins only: test sends a real message to the server's channels.

## Related

- [updates.md](updates.md), [cloud.md](cloud.md), [audit-and-logs.md](audit-and-logs.md)
- [docs/use.md - Notifications](../../use.md#notifications), [docs/maintain.md - Notifications aren't firing](../../maintain.md#notifications-arent-firing)
