# Indexers

## What it is

Indexers are the release sources bookkeeprr searches for torrents. Each indexer row has a kind, a base URL, an enabled flag and a per-kind config (content types it serves, the category to search per content type, a query template, a poll interval and any credential). Background jobs poll the automated indexers for every monitored series; interactive search asks every enabled searchable indexer on demand. Prowlarr can be connected so its indexers are mirrored as Torznab rows automatically.

## User flow (web)

- **Settings - Indexers** (`/settings/indexers`, admin): the list of indexers with enable toggles, plus a Prowlarr card (URL, API key, Test, Sync now). `/settings/indexers/new` and `/settings/indexers/[id]` hold the edit form (`IndexerForm`): name, base URL, content-type allowlist, category per content type, query template, poll interval and the kind's credential. Torznab rows can fetch the remote category list (`POST /api/indexers/torznab/caps`) to fill the category pickers.
- Secrets are never sent to the browser: `GET /api/indexers` masks the credential to `""` and reports `secretStored`; saving with a blank credential keeps the stored one.
- **FlareSolverr** (`/settings/flaresolverr` redirects to `/settings/metadata#flaresolverr`) is not used by indexers. It proxies NovelUpdates requests and Cloudflare-protected image fetches. Torznab indexers behind Cloudflare rely on Prowlarr's own FlareSolverr.

## How it works

Indexer kinds (`server/integrations/indexers/types.ts:IndexerKind`):

| Kind                  | Searched by                                        | Notes                                                                                                                                                                                                                   |
| --------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `nyaa`                | background jobs + interactive                      | Public tracker. Categories `3_1` (English-translated literature) or `3_3` (raw). Default content types manga + comic. The row's `baseUrl` is honoured, so a mirror works.                                               |
| `torznab`             | background jobs + interactive                      | Any Torznab endpoint; Prowlarr-synced rows carry `prowlarrIndexerId`.                                                                                                                                                   |
| private-tracker kinds | background jobs + interactive, or interactive only | Credentialed trackers. One kind is interactive-search only (`server/db/indexers.ts:isManualOnlyIndexer`): never polled, never auto-grabbed, and the grabber fetches its torrent bytes itself through an optional proxy. |
| `manual`              | never                                              | Singleton sentinel (`getOrCreateManualIndexer`), disabled and hidden from the list. Holds releases for hand-supplied magnets/torrents and adopted torrents.                                                             |
| `suwayomi`            | never by query                                     | Singleton row managed by the Suwayomi settings (`ensureSuwayomiIndexer`). Its releases are chapters of linked series; it can't be deleted or toggled through the indexers API (409).                                    |

Key modules:

- `server/db/indexers.ts:parseIndexerConfig` - tolerant config parser per kind; applies defaults (query template `{title} {extra}`, poll interval 900 s; values outside 60..86400 s fall back to 900) and migrates the legacy Nyaa `defaultCategory`.
- `server/db/indexers.ts:listAutomatedIndexers` - enabled rows that background jobs may search (excludes the interactive-only kind, `manual` and `suwayomi`).
- `server/db/indexers.ts:isSearchExcludedIndexer` - `manual` and `suwayomi` are never searched by query by anything.
- `server/integrations/indexers/index.ts:searchIndexer` - dispatches one query to the kind's client; `buildIndexerInfoUrl` builds the details-page link shown in interactive search.
- `server/db/indexers.ts:seedDefaultIndexers` - seeds an enabled Nyaa row and a disabled private-tracker row once (tracked in the `seeded-indexers` setting so a deleted seed is not recreated).
- **Polling**: `server/jobs/kinds/indexer-poll-fanout.ts` runs every minute, enqueues an `indexer_poll` job for each automated indexer whose `lastRssAt` is older than its poll interval (plus the Suwayomi row while Suwayomi is configured), then drains them. See [search-and-grab.md](search-and-grab.md).
- **Prowlarr sync**: `server/indexers/prowlarr-sync.ts:syncProwlarr`, run daily at 04:30 by `prowlarr_sync` and on demand by `POST /api/indexers/prowlarr/sync`. Each Prowlarr indexer becomes a Torznab row at `<prowlarr>/<id>/api` with Prowlarr's API key. Newznab categories map to content types: `7020` -> ebook + light novel, `7030` -> comic + manga, `3030` -> audiobook (`deriveContentTypeCategories`). Existing managed rows keep their poll interval; name and URL are refreshed. Content types, categories and the query template follow Prowlarr only while they still hold what the last sync wrote; once the admin edits one, sync leaves it alone. Rows whose Prowlarr indexer disappeared or was disabled there are disabled; only a row the sync itself disabled (or added disabled) is re-enabled when Prowlarr enables it again. A row the admin disables, or any explicit enable/disable through `PATCH /api/indexers/[id]`, stays as the admin set it. The per-row sync state lives in the `prowlarr.sync_state` setting.

## Data

- `indexers` table: `kind`, `name`, `base_url`, `config_json`, `enabled`, `last_rss_at` (stamped by polls and by per-series searches).
- Settings: `prowlarr` connection (URL + API key), `flaresolverr` (URL), `seeded-indexers`.
- Deleting an indexer cascades to its `releases` rows and their `downloads` rows (foreign keys `ON DELETE CASCADE`). Torrents of settled downloads (`imported`, `failed`, `superseded`) are added to the adopt ignore list first, so they are not re-imported; in-flight torrents stay adoptable and come back as Manual releases.

## Content-type differences

- Each indexer opts into content types; a series is only searched on indexers whose allowlist includes its content type **and** that have a category for it. With no such indexer, background jobs skip the series silently and interactive search returns nothing.
- Nyaa defaults to manga + comic only; ebooks, light novels and audiobooks normally come from Torznab or private-tracker rows.
- Suwayomi serves manga and comic only.

## Edge cases and invariants

- The interactive-only kind must never be reached by background jobs or auto-grab: it is filtered at three levels (`listAutomatedIndexers`, the `isManualOnlyIndexer` check in `indexer_poll`, and the candidate filter in `server/auto-grab/run.ts`).
- `manual` and `suwayomi` rows are never searched by query (`isSearchExcludedIndexer`); `searchIndexer` returns `[]` for them as a last guard.
- Credentials are masked on every read (`indexerSecretView`); a PATCH with an empty credential keeps the stored value.
- A PATCH whose `configJson.kind` differs from the row kind is refused (400).

## Related

- [search-and-grab.md](search-and-grab.md), [release-parsing-and-matching.md](release-parsing-and-matching.md)
- `docs/use.md` - "Configuring indexers"; `docs/api.md` - "Indexers"
