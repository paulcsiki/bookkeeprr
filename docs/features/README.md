# Feature knowledge base

This folder describes how each feature of the bookkeeprr web app and server behaves: what the user sees, which modules and jobs do the work, what data they read and write, where content types diverge, and the invariants a change must keep. It is a reference for contributors and coding agents who need to change a feature without reading all of its code first.

It is not an operator guide or a route reference:

- How to install, configure and use bookkeeprr: [docs/use.md](../use.md), [docs/deploy.md](../deploy.md), [docs/maintain.md](../maintain.md).
- Every HTTP route with its request and response shapes: [docs/api.md](../api.md). AI agent setup: [docs/mcp.md](../mcp.md).

The feature pages cover the web app and the server. The mobile app talks to the same API and shares that feature behavior; what differs on mobile is the layout, described in the Mobile layouts pages below (not the individual mobile screens).

## Reading order

1. [platform/users-and-roles.md](platform/users-and-roles.md) - the credential kinds, the global auth gate and the 401 / 403 rules every route follows.
2. [platform/jobs.md](platform/jobs.md) - the job runner and scheduler that most background work goes through.
3. The acquisition path end to end: [discover-and-add/discover.md](discover-and-add/discover.md) -> [discover-and-add/adding-series.md](discover-and-add/adding-series.md) -> [discover-and-add/metadata-providers.md](discover-and-add/metadata-providers.md) -> [acquisition/search-and-grab.md](acquisition/search-and-grab.md) -> [acquisition/release-parsing-and-matching.md](acquisition/release-parsing-and-matching.md) -> [acquisition/auto-grab.md](acquisition/auto-grab.md) -> [acquisition/download-clients.md](acquisition/download-clients.md) -> [library/download-import.md](library/download-import.md) -> [library/naming-and-rename.md](library/naming-and-rename.md).
4. Then any page for the feature you are changing.

## Index

### Discover and add

- [discover.md](discover-and-add/discover.md) - browse rows, multi-provider search and the detail dialog.
- [adding-series.md](discover-and-add/adding-series.md) - quick add and the per-type configure sheets, and what an add creates and enqueues.
- [metadata-providers.md](discover-and-add/metadata-providers.md) - the external providers, the hydrate jobs and Refresh metadata.
- [series-detail-and-monitoring.md](discover-and-add/series-detail-and-monitoring.md) - the series page, its routes and the monitoring modes with the future floor.
- [book-series.md](discover-and-add/book-series.md) - collections of separate ebook or audiobook titles.
- [calendar.md](discover-and-add/calendar.md) - the release calendar and the per-user iCalendar feed.
- [dashboard.md](discover-and-add/dashboard.md) - the per-user home page and its widgets.
- [global-search.md](discover-and-add/global-search.md) - the command palette.

### Acquisition

- [indexers.md](acquisition/indexers.md) - indexer kinds, configuration, Prowlarr sync and the interactive-only kind.
- [search-and-grab.md](acquisition/search-and-grab.md) - the background and interactive searches and the grabber.
- [release-parsing-and-matching.md](acquisition/release-parsing-and-matching.md) - title parsing, matching gates, scoring and quality profiles.
- [auto-grab.md](acquisition/auto-grab.md) - which stored releases get sent to the download client, per series.
- [download-clients.md](acquisition/download-clients.md) - qBittorrent, rTorrent and Suwayomi, the watcher, adoption and the import handoff.
- [activity.md](acquisition/activity.md) - the download feed, failures, retries and per-unit acquisition state.

### Library

- [library-view-and-groups.md](library/library-view-and-groups.md) - the Library page and library groups.
- [download-import.md](library/download-import.md) - routing, health gate and placement of finished downloads.
- [importing-existing-files.md](library/importing-existing-files.md) - Library import of files already on disk.
- [naming-and-rename.md](library/naming-and-rename.md) - naming templates, rename, Rename all and re-route.
- [library-health.md](library/library-health.md) - the import health gate and the library health scan.
- [library-sync.md](library/library-sync.md) - rescans of Audiobookshelf and Calibre after library changes.
- [storage-and-housekeeping.md](library/storage-and-housekeeping.md) - library folders, categories, torrent cleanup and housekeeping.
- [images.md](library/images.md) - the cover proxy and image cache.
- [reader.md](library/reader.md) - the image, text and audio readers and reading progress.
- [reading-stats-and-profile.md](library/reading-stats-and-profile.md) - reading time, stats, goals and the profile page.
- [suwayomi.md](library/suwayomi.md) - Suwayomi links, polling and chapter downloads.
- [volume-bundling.md](library/volume-bundling.md) - packing Suwayomi chapters into volume files.

### Platform

- [users-and-roles.md](platform/users-and-roles.md) - roles, credential kinds and the permission model.
- [authentication.md](platform/authentication.md) - password sign-in, two-factor, OIDC and forward-auth.
- [sessions-and-devices.md](platform/sessions-and-devices.md) - browser sessions, mobile tokens and pairing.
- [api-keys.md](platform/api-keys.md) - personal API keys and the instance key.
- [mcp-and-oauth.md](platform/mcp-and-oauth.md) - the MCP server and its OAuth authorization server.
- [account.md](platform/account.md) - each user's own account pages.
- [appearance.md](platform/appearance.md) - mode and accent theme.
- [first-run.md](platform/first-run.md) - the first-run wizard.
- [settings-hub-and-shell.md](platform/settings-hub-and-shell.md) - the sidebar, top bar and settings hub.
- [jobs.md](platform/jobs.md) - the job runner, scheduler and job kinds.
- [notifications.md](platform/notifications.md) - Discord, Apprise and push notifications.
- [updates.md](platform/updates.md) - update checks and the "what's new" dialog.
- [audit-and-logs.md](platform/audit-and-logs.md) - the audit log and server logs.
- [readarr-compat.md](platform/readarr-compat.md) - the Readarr-compatible API.
- [cloud.md](platform/cloud.md) - the optional cloud connection used for push.

### Mobile layouts

- [tablet-mode.md](mobile/tablet-mode.md) - how the app chooses tablet or phone layout, the tablet shell, two-pane screens, sheets, popovers and menus, and iPad vs Android differences.
- [phone-landscape.md](mobile/phone-landscape.md) - a rotated phone keeps the phone layout; side insets, sheets and keyboard.
- [sign-out-and-device-data.md](mobile/sign-out-and-device-data.md) - what the mobile app keeps on a device and what sign-in, sign-out, an expired sign-in and an offline sign-out clear or send.
- [foldable.md](mobile/foldable.md) - book-style Android foldables: phone layout folded, tablet layout split at the fold unfolded, what carries across a fold, and the tabletop QR scanner.

## Page template

Every page uses the same sections:

- **What it is** - one paragraph, user-level.
- **User flow (web)** - the pages and routes involved and what the user sees.
- **How it works** - pipeline, key modules as `path:symbol` (no line numbers), jobs and state transitions.
- **Data** - tables, columns and settings it reads and writes.
- **Content-type differences** - where manga, comics, light novels, ebooks and audiobooks diverge.
- **Edge cases and invariants** - rules a future change must preserve.
- **Related** - links to other pages here and to sections of `docs/use.md` and `docs/api.md`.

Module paths are relative to `apps/web/src` unless they start with `apps/` or `packages/`.

## Keeping it current

Update the page in the same change as the behavior. A change that alters what a page says (a flow, a rule, a route's permissions, a renamed module or symbol) edits that page in the same commit. Pages describe current behavior only: no history, no bug notes, no "known issues".
