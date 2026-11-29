# Using bookkeeprr

End-to-end user guide. Assumes the app is already running - for getting there see [deploy.md](./deploy.md).

## The mental model

bookkeeprr is a **series-level monitor**. You tell it about a series once (via metadata search); it then watches indexers for matching releases, grabs the good ones through qBittorrent, and imports the resulting files into a content-type-aware library layout.

| Content type | Subdir         | Metadata provider                   | Indexer matching        |
| ------------ | -------------- | ----------------------------------- | ----------------------- |
| Manga        | `/comics/`     | AniList                             | Nyaa.si (cat 3_1 / 3_3) |
| Comic        | `/comics/`     | ComicVine                           | Nyaa.si                 |
| Light novel  | `/comics/`     | AniList (LN format)                 | Nyaa.si                 |
| Ebook        | `/books/`      | OpenLibrary + Google Books fallback | configured indexers     |
| Audiobook    | `/audiobooks/` | Audnex (Audible scrape)             | configured indexers     |

Files land under `${BOOKKEEPRR_MEDIA_ROOT}/{subdir}/{naming-template-output}`. The naming template is per-content-type and per-key (series_folder, volume, chapter, batch) - see Settings → Naming Templates.

## First-run wizard

The first time you load `/` after a fresh install, you'll be redirected to `/first-run`. Four steps to complete:

1. **Create the admin account** - username + password. This account can create other users from Settings → Users. The first admin cannot be deleted while it's the only admin.
2. **Default quality profile** - used when adding new series. Specifies preferred languages, preferred release groups, size bounds and whether complete batches are preferred. You can edit it, and add more profiles, later under Settings → Quality profiles.
3. **Media root sanity check** - bookkeeprr verifies the configured `BOOKKEEPRR_MEDIA_ROOT` is writable and has the expected subdirs. It auto-creates `comics/`, `books/`, `audiobooks/` if missing.
4. **qBittorrent connection** (optional during wizard, can be filled later).

After the wizard completes, you're logged in and redirected to the library.

## User accounts

bookkeeprr supports multiple user accounts sharing a single library. The first-run wizard creates the first **admin** account; admins can create additional accounts (admin or user role) from **Settings → Users**.

**Roles:**

- **Admin** - full access including user management.
- **User** - can browse, read and add series. A user can change, refresh and delete the series they added themselves; other series' settings are admin only. No user-management permissions.

There is no `/signup` page. New accounts are admin-created. When an admin creates a user, they set an initial password and (by default) require the user to change it on first login.

**Forgot your password?** Ask an admin to reset it from **Settings → Users → Reset password**. The admin sets a temporary password; you change it on next login. A reset signs the user out everywhere: browser sessions, the mobile app and connected AI agents. Changing your own password signs out your other devices but keeps the one you changed it on.

**Lost your authenticator and recovery codes?** Ask an admin to use **Settings → Users → Reset two-factor**. It turns two-factor off for your account; sign in with your password and set it up again under **Account → Security**.

**Too many attempts.** After 5 wrong passwords for an account (or 20 from one network address), sign-in is paused for 30 seconds, then longer with each further miss, up to an hour. After a pause, the misses are remembered for a day (a correct sign-in clears them), so each further miss pauses sign-in again. Signing in from a device you used before, or an admin's **Unlock sign-in**, gets you in during a pause. The sign-in page and the mobile app say how long to wait. Two-factor sign-in allows 5 wrong codes before you have to enter your password again. A server admin can tune these limits with the `BOOKKEEPRR_SIGNIN_*` environment variables ([deploy.md → Sign-in rate limits](./deploy.md#sign-in-rate-limits)).

**Locked out as the only admin?** See [maintain.md → Resetting a forgotten admin password](./maintain.md#resetting-a-forgotten-admin-password).

**Sessions** are valid for 30 days (rolling - activity resets the clock). Log out from the user menu or via `POST /api/auth/logout`.

## AI agents

You can hand bookkeeprr to an AI agent (Claude Code, claude.ai, Codex, OpenClaw, Hermes or any other MCP client) by giving it `https://<your-server>/api/mcp`. The agent signs in through your browser, and you choose how long it may act for you (7, 30 or 90 days) and whether it gets Full or Read-only access. It acts as you, with your permissions. Changing your password or logging out everywhere disconnects every agent. **Account, AI agents** shows the setup steps for each client with your MCP URL filled in, lists the agents you have connected (with a Revoke button for each) and lets you create a token for an agent that runs without a browser; the token is shown only once. Full setup notes for each client, headless tokens and reverse-proxy notes are in [mcp.md](./mcp.md).

## Discover

Discover (`/discover`) searches and browses every metadata provider at once and lets you add a title straight to your library. The **Provider** picker next to the search box narrows both the browse rows and the search results to one provider; **All providers** is the default, and your choice is remembered.

When an admin has set up [Suwayomi](#configuring-suwayomi-optional), **Suwayomi** appears last in the Provider picker (admins only). Picking it adds a **Suwayomi source** picker: choose one installed source to browse its Popular and Latest lists (Latest only when the source supports it) and to search just that source, with a Load more button for further pages, or leave it on **All sources** to search your preferred sources together, grouped by source. Results show the source's own cover, author and status; opening one loads its details and chapter count from the source, which can take a moment.

To add a Suwayomi title, open it and press **Add**. The next step asks which metadata match the new series should be built from (AniList, MAL and MangaDex for manga, ComicVine for comics). Pick a match, or for manga choose **No match - use the source's details** to build the series from what the source itself provides. A title that is already in your library offers to link that series instead of adding a duplicate. The configure sheet that follows is the same as for any other add; once you confirm, the series is created and linked to that Suwayomi manga, and you can review or change the link from the Suwayomi card on the series page.

## Adding a series

Find the title on **Discover** (or open the **Add** dialog from anywhere in the app, which searches every content type at once and has type chips to narrow the list). Each result has two ways in:

- **Add** - one click. Uses your default quality profile. A finished or cancelled series starts on "All" monitoring (everything is grabbed); a series that is still releasing, or whose status is unknown, starts on "Future only" (new volumes from now on). If a "Future only" series later turns out to be finished or a single book, bookkeeprr switches it to "None" and says so in the series settings. Audiobook tiles from the bestseller and free rows are matched to Audible first when the same book exists there.
- **Add & configure** - opens a sheet shaped to the content type, where you pick the monitoring mode (All / None for ebooks and audiobooks), the quality profile and, for manga, volume or chapter granularity. The sheet shows where the files will go (the content type's library folder, set under Settings -> Library); it is not chosen per series.

If the title is already in your library you get "already in your library" with a **View series** link instead of a duplicate. After an add, metadata, covers and volume/chapter/issue rows fill in within a minute, and a release search starts right away for monitored series.

### Manga

Searches AniList, MyAnimeList and MangaDex (whichever are enabled under Settings -> Metadata sources). Series fields come from AniList or MyAnimeList; MangaDex supplies chapters and per-volume covers and dates. A manga found only on MangaDex gets its volumes, chapters and covers from MangaDex. Pick volume or chapter granularity on the configure sheet.

### Comic (ComicVine)

Searches ComicVine. Requires a ComicVine API key under Settings -> Metadata sources - bookkeeprr cannot ship a key (terms of use forbid sharing). Each ComicVine issue becomes an issue row on the series.

Comics use the issue-numbered naming convention by default (`{series_title} #{chapter:000}`). Configure under Settings -> Naming -> comic.

### Light novel

Searches AniList (light-novel format) and NovelUpdates. A novel that only NovelUpdates knows is added from its NovelUpdates page; linked novels also get their chapter list from NovelUpdates. Google Books fills in per-volume details. NovelUpdates sits behind Cloudflare, so configure FlareSolverr for reliable results.

### Ebook

Searches Open Library and Google Books. An ebook is added as a single book. Open Library is the primary source (free, no key, ISBN-rich); when a field is missing (cover art, description, page count), Google Books fills it in keyed by ISBN. Ebooks that belong to a known book series are grouped into a collection automatically.

### Audiobook

Searches Audible through Audnex (the community Audible metadata API) and Apple Books; the Discover page also shows bestseller (NYT) and free (LibriVox) rows. ASIN is the canonical id; an audiobook Audible does not carry is added by its title. Narrator metadata is shown separately from the author. Each audiobook is its own series; books of one series are grouped into a collection automatically.

## Configuring indexers

Settings → Indexers. Two indexer kinds ship:

### Nyaa.si

Seeded enabled by default for manga + comic. No credentials needed. Polls Nyaa's RSS for the configured categories every 15 minutes.

Per-content-type category map. Defaults:

- manga → `3_1` (English-translated literature)
- comic → `3_1`

You can extend the content-type allowlist (e.g., enable Nyaa for ebooks if you have a niche source there). Untoggled types are simply not polled by this indexer.

### Private trackers and additional indexers

Additional indexers can be added under Settings - Indexers. Supported kinds include Torznab (for Prowlarr-synced sources), MAM (MyAnonaMouse), and others. Each kind has its own credential fields (API key, passkey, session cookie) configured in the edit sheet. Per-indexer content-type allowlists narrow which types each indexer is searched for.

## Configuring qBittorrent

Settings → qBittorrent. The qBT web UI must be running and reachable from the bookkeeprr container.

1. **Host / port / username / password / use HTTPS** - standard qBT WebUI connection.
2. **Test connection** - bookkeeprr fires a login + an API ping, shows ✅ if both succeed.

bookkeeprr never installs qBT for you. It expects a running instance with a category-aware download client. After the connection works, each grab will:

- Set qBT category to `bookkeeprr-{contentType}` (e.g., `bookkeeprr-manga`).
- Save into the optional **Download directory** when one is set; when it is blank (the default for new installs), qBittorrent's own default save path and category rules decide. Installs upgraded from older versions keep `{BOOKKEEPRR_MEDIA_ROOT}/downloads/incomplete/`.
- Hand the finished files to the importer. bookkeeprr must be able to read them: share the download folder with the bookkeeprr container at the same path, or add a path mapping (client path -> bookkeeprr path).

## Configuring Suwayomi (optional)

Suwayomi-Server is a second download client for manga and comics, useful when a series has few or no torrent seeders. It downloads chapters from the sources installed in your Suwayomi instance. Suwayomi is an addition to qBittorrent, not a replacement; a Suwayomi-only install (no qBittorrent) also works.

- **Version.** Suwayomi `v2.4.2366` or newer is required. The connection test fails on older servers.
- **Authentication.** No auth, HTTP Basic auth, and Suwayomi's UI login are supported. The "simple login" page mode is not.
- **Sources live in Suwayomi.** Install sources and extensions in Suwayomi itself; bookkeeprr only picks from what is installed there. Turn on Suwayomi's "download as CBZ" setting if the connection test warns about it.
- **Preferred sources.** You choose an ordered list of installed sources; earlier ones are tried first.
- **Links.** Each manga or comic series links to one Suwayomi manga. bookkeeprr proposes a link by searching your preferred sources with the series titles and keeping the closest match by chapter count. A proposal does nothing until you confirm it; you can also reject it or pick a manga by hand.
- **Torrents first.** A Suwayomi chapter is only grabbed when no eligible torrent release covers the same target. Grabs are rate limited per cycle and run a few at a time. A chapter whose download fails is retried later, with a growing wait between attempts.
- **Checking for new chapters.** Each linked series is checked for new chapters every few hours (each check loads the series from its source), and right after a link is confirmed or changed. Chapters already known are fetched on every poll cycle, a few at a time, so a backlog keeps moving between checks. Releases from a manga the series was linked to before are never downloaded.
- **Volume series.** Chapters downloaded through Suwayomi that belong to a volume are bundled into a single volume CBZ once every chapter of that volume is on disk, and your reading position moves to the matching page of the volume. Chapter files you added yourself, or that came from torrents, are never repacked or deleted. If a series has no chapter-to-volume mapping, it must be switched to chapter granularity before it can use Suwayomi; you can say up to which chapter your existing volumes cover so those are not fetched again.
- **Configuration.** Admins set everything up under Settings → Sources → Suwayomi: the server URL, authentication, the ordered list of preferred sources, and the download limits, with a Test connection button. The first-run wizard's Download clients step can set it up too. Settings → Sources → Suwayomi → Review series links lists proposed and broken links to confirm, reject or fix. Each manga or comic series also has a Suwayomi card on its page showing the current link and letting you search for a manga by hand, relink or unlink. Suwayomi releases appear in the series Releases tab and in Activity. The same settings are available through the API (`/api/settings/suwayomi`, see the API reference).

## Naming templates

Settings → Naming Templates. Per-content-type per-key templates use a small token DSL:

| Token                         | Meaning                                                             |
| ----------------------------- | ------------------------------------------------------------------- |
| `{series_title}`              | Series title (English first, then Romaji, then Native)              |
| `{series_year}`               | Year of first publication                                           |
| `{author}`                    | Primary author                                                      |
| `{narrator}`                  | Primary narrator (audiobooks only)                                  |
| `{publisher}`                 | Publisher (comics; uses `(?<!Annual ...)` lookbehind on parse side) |
| `{volume}` / `{volume:00}`    | Volume number, optionally zero-padded                               |
| `{chapter}` / `{chapter:000}` | Chapter number; preserves `42.5` and `42a`                          |
| `{chapter_range}`             | E.g., `001-012` for batches                                         |
| `{group}`                     | Scanlation/release group name                                       |
| `{ext}`                       | File extension                                                      |

Default templates by content type:

| Type        | series_folder                                | volume / file                                   |
| ----------- | -------------------------------------------- | ----------------------------------------------- |
| manga       | `{series_title}`                             | `{series_title} - v{volume:00} [{group}].{ext}` |
| comic       | `{publisher}/{series_title} ({series_year})` | `{series_title} #{chapter:000} [{group}].{ext}` |
| light_novel | `{author}/{series_title} Light Novel`        | `{series_title} - v{volume:00} [{group}].{ext}` |
| ebook       | `{author}/{series_title}`                    | `{series_title} - v{volume:00} [{group}].{ext}` |
| audiobook   | `{author}/{series_title}`                    | `{series_title}.{ext}`                          |

The `:sane` formatter is auto-applied per token (strips path separators inside values; literal `/` between tokens survives). Editing a template doesn't rewrite existing files - only new imports.

## Notifications

Settings → Notifications. Per-event toggles for grab-success, import-success, failure. Two transports:

### Discord

Webhook URL from a Discord channel ("Edit Channel → Integrations → Webhooks → New Webhook → Copy Webhook URL"). Embeds use the design system's color palette per event.

### Apprise

Apprise's REST API endpoint (`http://your-apprise:8000/notify/<token>` if self-hosted, or any consumer that accepts `{ title, body, type: 'info'|'success'|'failure' }` JSON over POST). Apprise covers 80+ providers - Pushover, Telegram, ntfy, Slack, Gotify, mailto:, etc.

Click **Send test** at the bottom of the form to fire a sample notification on every configured transport.

Notification failures are logged but **never block a grab or import**.

## Library sync (player notifications)

Settings → Library Sync. Same shape as notifications: per-player config + per-content-type allowlist + test button.

### Audiobookshelf

1. Get your AB API token (Audiobookshelf admin UI → `/config/users` → your user → API token).
2. Paste base URL + token. Save.
3. Click the library picker - it fetches your AB library list. Pick the audiobook library.
4. Default content-type allowlist is `['audiobook']`. Extend to `ebook` if your AB server hosts ebooks too (AB ≥ v2.4).
5. Click **Send test scan** - AB shows a scan-in-progress banner if it worked.

### Calibre Content Server

1. Paste your Calibre URL (default `http://calibre:8080`).
2. Optional: username + password if your Calibre is auth-protected.
3. Library ID - default `0` for single-library installs.
4. Default content-type allowlist is `['ebook']`.
5. **Send test refresh** fires `POST /cdb/cmd/refresh-library/0?library_id=...`.

After an import lands, bookkeeprr fires `POST /api/libraries/{id}/scan` (AB) and/or `POST /cdb/cmd/refresh-library` (Calibre) - fire-and-forget, errors logged but never escalate.

## Day-to-day

### Watching a series for new releases

- **Monitoring: all** - every release matching the series is fair game for auto-grab.
- **Monitoring: future** - only releases dated after the series add time are eligible (avoids backfilling).
- **Monitoring: missing** - only fills gaps in `totalVolumes`/`totalChapters` (Sonarr's "monitored episodes" idiom).
- **Monitoring: none** - series is tracked but auto-grab is off (you can still grab manually from the release list).

### Quality profile

Admins manage profiles at Settings → Quality profiles: create one with **New profile**, edit it in place, **Make default** (new series get the default), or delete it (the default profile, and a profile series still use, cannot be deleted). Each series uses one profile, picked when it is added. The levers:

- **Preferred release groups** - in preference order; releases from preferred groups score higher.
- **Languages** - English and/or Japanese (raw); releases in another language are rejected.
- **Min/max size** - in MiB; releases outside the bounds are rejected entirely. Empty means no limit.
- **Prefer complete batches** - a batch covering every missing volume gets the batch bonus.

### Interactive search

On any series detail page, the **Releases** tab shows what indexers have seen. Click **Interactive search** to run a one-shot query (with optional query override - useful when AniList's title doesn't match the scene name).

Manually grab any release row regardless of auto-grab logic. The download appears in qBT under the right category.

### Re-routing a misrouted file

On the series detail page, each owned file shows a **Re-route** button. Opens a sheet:

1. Pick destination series (typeahead).
2. Volume or chapter radio.
3. Number input.
4. Confirm → bookkeeprr moves the file to the new naming-engine path, updates the `library_files` row.

Useful when the parser routed a file to the wrong series, or when you renamed a series and want files to follow.

### Library view

`/library` shows every series at once (no pages). Pick grid or list, sort by Recently added (default), Oldest, Title A-Z, Title Z-A or Media type, filter by content type (`/library?type=manga` preselects one), narrow with the reading, monitoring and health facets, or search. Your view and sort choice are remembered in this browser. See [Library view and groups](features/library/library-view-and-groups.md).

### Appearance: mode and themes

Open your account menu (top right) and pick **Appearance**.

- **Mode:** Light, Dark or System (follows your device). Saved in this browser as `bookkeeprr-mode`.
- **Theme:** 8 accent themes retint the app's primary color: Tsundoku (violet, the default), Kohaku (amber), Sakura (rose), Asagi (teal), Sora (sky), Moegi (lime), Shiro (white) and Sumi (ink). Saved in this browser as `bookkeeprr-theme`. Shiro is for dark mode only and Sumi for light mode only; when the mode changes (including a System switch) and the chosen theme does not fit it, the app falls back to Tsundoku. The names follow a Japanese vocabulary (Tsundoku = the practice of accumulating unread books; Kohaku = amber stone; Sakura = cherry blossom; Asagi = pale teal; Sora = sky; Moegi = fresh green; Shiro = white; Sumi = black ink).

Content-type colors and status colors are fixed across themes - learning a content type's color works regardless of which accent the user picks.

## Backups + restore

Daily backups run automatically as part of the housekeeping job (3 AM UTC). They land under `${BOOKKEEPRR_CONFIG_DIR}/backups/bookkeeprr-YYYY-MM-DD.db`. Retention defaults: keep the last 7 daily files + the first-of-month for the last 12 months. Override via the env-var-equivalent settings page (Settings → Housekeeping).

To **restore**:

1. Stop the container.
2. Replace `${BOOKKEEPRR_CONFIG_DIR}/bookkeeprr.db` with the backup file.
3. Restart.

The file is a regular SQLite DB - `sqlite3 bookkeeprr.db` works for inspection.

See [maintain.md](./maintain.md) for more on backup verification and integrity checks.

## OpenID Connect (OIDC) sign-in

bookkeeprr supports a single OIDC provider alongside local username/password auth. Configure under **Settings → Authentication**.

**Required from your IdP:**

- **Issuer URL** - your provider's OIDC discovery base (no trailing path beyond what `.well-known/openid-configuration` is relative to).
- **Client ID** and **Client Secret** for a registered "confidential" client.
- **Redirect URI** registered on the IdP side: `https://<your-bookkeeprr-host>/api/auth/oidc/callback`.
- **Claims** in the ID token: `sub` (required), `preferred_username` (or override the claim name), `email`, `groups`.

**Group-driven authorization:**

- **Allowed groups** - a user must be a member of at least one to sign in. Leave empty to accept any successful OIDC token (trusted-IdP mode).
- **Admin groups** - members are made admin; non-members are made regular users. Computed on every login. bookkeeprr will refuse to demote the only remaining admin.

**Tested provider patterns:**

- **Authentik** - bind your `bookkeeprr-users` and `bookkeeprr-admins` groups via a Group property mapping that emits a `groups` claim.
- **Authelia** - set `groups` and `email` claims; map your `bookkeeprr_users` LDAP group.
- **Keycloak** - enable the "groups" client scope; map `preferred_username`, `email`, and `groups`.

**Local + OIDC coexistence.** Both login paths work simultaneously. Local users keep their password; OIDC users have `password_hash = NULL`. A local user cannot be auto-converted to an OIDC user - if you want them to authenticate via OIDC, the admin must delete the local row first, then the user can sign in via OIDC (which provisions a fresh row).

**SSO only.** Once OIDC works, you can turn password sign-in off in **Settings → Authentication** so everyone signs in through your identity provider. The sign-in page then shows only the single sign-on button, and the server refuses username/password sign-ins. Already signed-in sessions, phones paired by QR code, mobile app tokens, API keys and forward-auth keep working. The switch can only be turned on while OIDC is fully configured, and disabling OIDC turns it back off.

If your identity provider breaks and you are locked out, set `BOOKKEEPRR_ALLOW_LOCAL_LOGIN=1` on the container and restart: password sign-in works again regardless of the setting. Remove the variable once SSO is fixed.

**What OIDC does not do:**

- No RP-initiated logout - logging out clears the bookkeeprr session cookie but leaves the IdP session intact.
- No multi-provider support - exactly one OIDC IdP at a time.
- No account linking - if an OIDC `preferred_username` collides with an existing local username, login is rejected with HTTP 409.
- No refresh-token handling - bookkeeprr never calls the IdP again after the initial token exchange.

## Forward-auth (reverse-proxy SSO)

If you already run a reverse-proxy SSO solution (Authelia, Authentik, oauth2-proxy, Caddy `forward_auth`, Traefik forward-auth), bookkeeprr can use the identity headers your proxy injects instead of requiring users to log in twice. Configure under **Settings → Authentication → Forward-auth (reverse-proxy SSO)**.

**Required from your reverse proxy:**

- Identity headers on every request: `Remote-User` (required), `Remote-Email`, `Remote-Groups` (optional but recommended). Other conventions like `X-Forwarded-User` are supported - just change the header names in the settings.
- The **Trusted proxies** list must contain your reverse proxy's own address: the address it connects to bookkeeprr from (for example its container IP on the Docker network, or `127.0.0.1` when it runs on the same host). bookkeeprr checks the address of the TCP connection itself, never `X-Forwarded-For`, so a client cannot claim to be the proxy. Do not add your clients' ranges (your LAN, `0.0.0.0/0`): anyone who can reach bookkeeprr from a trusted address can sign in as any user by sending the headers.
- The proxy must overwrite (or strip) the identity headers on every request, so a client cannot pass its own `Remote-User` through it.
- **Shared secret (recommended when clients can reach bookkeeprr's port directly or share a network with the proxy).** Under the header names, set a secret header name (for example `X-Proxy-Secret`) and a long random value, and have the proxy add that header to every request it forwards. Identity headers are then accepted only when the request comes from a trusted proxy address AND carries the secret. The value is stored on the server and never shown again; leave the field blank to keep it, or clear it to stop requiring it.

**Group-driven authorization:**

- **Allowed groups** - leave empty to accept any user the proxy authenticates; populate to restrict to a specific group. Empty is the trusted-IdP mode.
- **Admin groups** - members are made admin on every login. Recomputed each request. Last-admin guard prevents demoting the only remaining admin.

**Enabling forward-auth safely.** The settings UI requires you to click "Validate connection" first - bookkeeprr inspects the request you're currently making and shows the **peer address** it came from. Open the settings page through your proxy: the peer address must be the proxy's own address and fall inside a trusted range, the configured user header must be present, and the shared secret must match when you set one. Only after validation passes can you flip the enable toggle. This prevents you from accidentally locking yourself out by enabling forward-auth when you're not actually behind the proxy. If the peer address shown is your own device's address, you are not going through the proxy (or the proxy is on the same network as you): do not add that address; fix the route or set a shared secret.

**Local + forward-auth coexistence.** Forms login at `/login` always works. If a forward-auth request is missing (proxy down, direct LAN access, header stripped), the middleware falls through to the session-cookie path. Local accounts and OIDC accounts remain usable.

## Audit log + operational logs

Admins have two new pages under **Settings**:

- **Audit log** (`/settings/audit`) - chronological record of who did what. Auth events (login/logout/role recomputes for OIDC + forward-auth) and admin operations (settings changes, user create/delete/role-update/password-reset) all leave an immutable trail. Filter by action; click a row to see metadata + IP + user-agent.
- **Logs** (`/settings/logs`) - daily-rotated bookkeeprr log files written by the server. Same content as `docker logs bookkeeprr` shows; useful when you don't have shell access to the container.

**Retention.** Audit events are kept 30 days; log files are kept 7 days. Both are pruned by the housekeeping job at 3 AM UTC daily. Retention values are in the `housekeeping.visibility_retention` settings blob - adjust via the housekeeping settings page or by editing the row directly in the database.

**Privacy.** Settings audit events record CHANGED FIELD NAMES only, never the new field values. No clientSecrets / passwords / API keys ever land in the audit log.
