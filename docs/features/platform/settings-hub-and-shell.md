# App shell and settings hub

## What it is

The frame around every signed-in page: the left sidebar, the top bar (breadcrumbs, search, account menu), the settings hub with its grouped rail, and the standalone API reference page.

## User flow (web)

- **Sidebar** (`components/shell/Sidebar.tsx`): Dashboard, Library, Discover, Calendar, Activity (with a live download-count badge from `/api/downloads/counts`), Settings; a week / reading-goal card; a link to the API reference (`/docs/api`, opens in a new tab).
- **Top bar** (`components/shell/TopBar.tsx`): breadcrumbs (`Breadcrumbs.tsx`; pages can register a friendly label for an id segment via `BreadcrumbLabels.tsx`), the search trigger (global search palette, documented with discover-and-add), and the account menu (`AccountMenu.tsx`: name, role pill, links to account pages, Appearance dialog, Connect mobile app, Sign out).
- **Settings** (`app/(app)/settings/layout.tsx`): a sticky left rail of groups (`components/shell/settings-nav.ts:SETTINGS_NAV`) with a "Find a setting" filter matching labels and keywords; below `lg` a grouped page picker. `/settings` itself redirects to the first page the viewer may see (`SETTINGS_HOME` for admins, `NON_ADMIN_SETTINGS_HOME` for members).

Settings groups and pages (admin-only unless noted):

| Group     | Pages                                                                                                                                  |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Library   | Storage, Naming (members: read-only), Import from disk, Library sync (members: read-only)                                              |
| Downloads | Indexers, Download clients (members: read-only), Suwayomi links (only when Suwayomi is configured), Release matching, Quality profiles |
| Metadata  | Metadata sources                                                                                                                       |
| Alerts    | Notifications                                                                                                                          |
| Access    | Users, Sign-in, API access                                                                                                             |
| System    | Updates (badge when an update is available), Housekeeping, Audit log, Logs, Cloud connection (hidden by build flag)                    |

- **API reference** `/docs/api` (`app/docs/api/ApiReference.tsx`): a chrome-less page rendering the generated OpenAPI document (`GET /api/openapi.json`, built in `server/openapi/`), signed-in users only.

## How it works

- `app/(app)/layout.tsx`: QueryProvider, add-dialog provider, breadcrumb labels, sidebar, top bar and the "what's new" dialog.
- `settings-nav.ts:visibleSettingsNav(isAdmin)` removes admin-only and build-flag-hidden items; the settings layout decides `isAdmin` from the session cookie. Each admin-only settings page also checks the role on the server (`server/auth/get-actor.ts:getActor`) and redirects members to `NON_ADMIN_SETTINGS_HOME`; the APIs behind them enforce admin independently.
- Legacy and merged settings paths are kept working through `alsoMatches` (for example `/settings/qbittorrent` and `/settings/suwayomi` under Download clients; the metadata provider pages under Metadata sources).

## Data

None of its own. Nav badges read live counts (downloads, Suwayomi links needing review, update available).

## Mobile secret fields

On the mobile app's settings screens (`components/kit/SettingsControls.tsx:SecretField`), a stored secret shows "Stored encrypted" with a Replace button, and a blank save keeps it. API keys, tokens, webhook URLs and client secrets are plain inputs that mask themselves: bullets while idle, the real text while focused or revealed with the eye button, with the system autofill, "Save Password?" prompt and password suggestions switched off, so they are never offered to the password manager. A real account password for a third-party service (a torrent client, library sync) uses the platform password field instead.

## Content-type differences

None.

## Edge cases and invariants

- Hiding a nav item is never the access control: every admin page and API checks the role on the server.
- An admin-only page must send members to `NON_ADMIN_SETTINGS_HOME`, never to `/settings` (that would loop).

## Related

- [users-and-roles.md](users-and-roles.md), [account.md](account.md), [appearance.md](appearance.md)
- [docs/api.md](../../api.md)
