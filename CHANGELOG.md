# Changelog

## v1.2.1 - 2026-12-02

### Added
- Context-aware 404 page inside the web app shell, so a missing page keeps the navigation around it.
- Custom shelf-themed 404 page on the website.
- Stalled download timeout setting in Automatic grabbing.
- Android system color scheme and navigation bar now follow the app's light/dark mode.

### Changed
- Website SEO metadata, canonical domain, structured data, sitemap and social preview are now aligned.
- Download progress now shows on collapsed Downloads title rows in the mobile app.
- Audiobook activity now says "listened" and uses a headphones icon.
- The Upcoming chips on the calendar now count the Upcoming list.
- README refreshed with current features, environment variables, Node version and docs links.

### Fixed
- EPUB pages were blank or misaligned in the paged reader; web EPUB pages are now placed correctly and relative sub-resources load.
- EPUB text now clears the floating reader bars on tablets and phones.
- iOS floating save bar and sheets now lift above the keyboard (VoiceOver).
- iOS tall sheets and the reader's blurred cover no longer overlap side insets.
- Toolbars and goal tiles no longer truncate on 7-inch and 10-inch tablets; Home and Calendar toolbars wrap on compact screens.
- Stat tile labels no longer truncate next to their delta.
- Tablet Home hero backdrop no longer bleeds over the "Also in progress" rail.
- Calendar no longer repeats placeholder volume titles (e.g. "Vol. 112 · Volume 112").
- Audiobook player fills the leading column in the portrait two-pane tablet layout.
- Foldable inner landscape screens with a mis-rotated sensor-strip inset are now handled correctly.
- Android MainActivity edge-to-edge setup fixed.

## v1.2.0 - 2026-11-29

### Security

- **This release includes a security fix. Please update.**
- Running bookkeeprr behind a reverse proxy? See the [reverse proxy guide](https://github.com/paulcsiki/bookkeeprr/blob/main/docs/deploy.md#reverse-proxy) after updating

### Added

- Built-in MCP server with OAuth: connect AI agents such as Claude Code or claude.ai to your library, with read-only or full access, and manage them under Account, AI agents
- rTorrent support alongside qBittorrent, with remote path mapping and guarded switching
- Suwayomi: link series to a source, browse it in Discover and review matches
- Collections: group books, convert standalone books into one, match or delete a collection
- Move a misfiled file to another title from the series page
- One library import flow for every content type, with folders mirrored as groups
- Rename prompts after a title, group or template change
- Subscribe to the release calendar from any calendar app
- The calendar covers chapters, comic issues and single books
- Admins can create, edit and delete quality profiles
- Live download state on volumes and chapters, plus a per-series Activity filter
- Choose monitoring when adding a series; future monitoring explains itself and offers Monitor all
- Dyslexic font and fit-to-screen for PDFs in the readers
- Failed webhook deliveries retry and show their last error
- Optional first-run setup token (`BOOKKEEPRR_SETUP_TOKEN`) guards a fresh install
- Admins can unlock a user's sign-in or reset their two-factor
- Right-click row actions on volumes and users
- Release search names the indexers it searched and which failed
- Configurable download stall timeout
- The reader names the browser tab after the open title and volume

### Changed

- Settings are regrouped and restyled, with merged pages for metadata sources, sign-in and API access
- Accounts are email and password; screens say Email, not username
- Background searches cover every known title, rotating through them
- Matching is smarter for light novels, single books and comic issue numbers
- Media servers are asked to rescan after every library change
- Integration settings are readable by admins only

### Fixed

- Signed-in browser sessions no longer act as the system API key, which caused a login redirect loop ([#2](https://github.com/paulcsiki/bookkeeprr/pull/2) by [@mannixteam](https://github.com/mannixteam))
- The audiobook reader has its scrubber back and comic readers show chapter ticks
- Reopening an EPUB keeps your place, and the reading streak counts your whole history
- Files in per-type library folders outside the media root open in the reader
- Library health scan no longer blacklists missing files or scans unavailable folders
- Re-routing a file keeps sibling files apart and fails fast when a file is missing
- A stalled download is retried once, then the release is rejected
- Torrent client credentials no longer appear in grab and import errors
- Discover names failed providers and respects the content type
- Library folder cards show their covers again
- Reader controls fade and slide again, and the comics page resizes smoothly when they show and hide
- The profile breadcrumb shows your name instead of a number
- Many layout, keyboard and copy fixes across Activity, Calendar and Settings

## v1.1.1 - 2026-07-05

### Fixed

- The published OpenAPI spec now reports the correct release version; the release process regenerates it alongside each version bump, so image builds no longer fail their spec-freshness check
- GitHub CI no longer runs duplicate workflows for every release (the push-triggered runs merely repeated the release-triggered ones)

### Changed

- Test-suite reliability overhaul: the web end-to-end suite was restored to fully running order (it had been silently skipped by CI since the monorepo restructure) and its fixtures brought up to date; mobile test runs are now robust on cold CI runners; iOS device-test jobs gained watchdogs so a wedged simulator driver retries instead of hanging

## v1.1.0 - 2026-07-04

### Added

- Deleting a series can now also remove its files from disk: the delete dialog has an "also delete files" checkbox (on by default), and the API supports `deleteFiles=true`, which removes disk files and any associated qBittorrent torrents
- Readarr-compatible author deletion honors `deleteFiles=true`
- Audiobook reader now extracts embedded m4b chapters (QuickTime chapter tracks and Nero chpl)
- Import screen shows the full folder path as a tooltip on truncated paths
- Audit log viewer shows the request IP as metadata
- Website: new privacy policy page, linked from the footer
- Website: the Google Play badge links to the Play Store listing

### Changed

- Website now shows the latest release version automatically, refreshed hourly

### Fixed

- The app now reports the actual release version in Settings and the version pill (previously always 1.0.0)
- Audiobooks resume playback at the saved position instead of restarting from the beginning
- Audiobook search and library scan matching now use iTunes instead of the broken Audnex title search
- Import matching improvements: untracked files match against existing library series (with duplicate scan rows removed), multi-segment folder names rank correctly, no junk "best match" is suggested when nothing title-matches, and volume-suffix stripping no longer fires inside tokens like [EC-3]
- Import UI: the match dropdown stays within the viewport, search is scoped to the content type, and the "Apply to checked" bar stays pinned to the bottom of the screen
- Library scan is content-type-aware, links volumes reliably, and scan group summaries show the proposal title for all content types
- Title settings show the actual series folder
- Series deletion errors now surface details in the toast
- Mobile: account routes (2FA, sessions, notification preferences) accept bearer tokens, fixing unexpected sign-outs
- Mobile: PDFs render correctly on Android and show the real page count
- Mobile: the reader covers the tablet sidebar on Android
- Mobile: the What's-new sheet renders in a native modal, plus assorted settings and downloads UX fixes and forced update checks

## v1.0.3 - 2026-06-28

This release contains only internal CI/build changes with no user-facing impact.

_No user-facing changes in this release; it contains internal build and release-pipeline maintenance only._

## v1.0.2 - 2026-06-28

### Added
- Multi-architecture container images: the web app image now runs natively on both `amd64` and `arm64` hosts.

## v1.0.1 - 2026-06-28

### Changed
- Release tooling: `--init`/`--clean-runs` now also purges GHCR packages.

### Fixed
- Publishing the public mirror now authenticates GitHub pushes correctly (the source repo's SSH command is propagated to the mirror clone).

## v1.0.0 - 2026-06-28

### Added

- Initial public release.
