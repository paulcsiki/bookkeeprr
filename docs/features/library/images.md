# Images (cover proxy and cache)

## What it is

Cover art comes from metadata providers' CDNs. bookkeeprr serves it through its own image proxy so it can send the headers some CDNs need, solve Cloudflare challenges for gated hosts, serve covers to the mobile app, and optionally cache covers on disk.

## User flow (web)

Invisible: cover `<img>` sources point at `/api/img?u=<encoded cover URL>` when caching is enabled (web) or always (mobile payloads). Settings > Storage has the image cache toggle and folder.

## How it works

- Route: `GET /api/img?u=` (`apps/web/src/app/api/img/route.ts`), signed-in users only (global auth gate).
  - The URL must be `https:` and its host on the allowlist (`apps/web/src/server/images/allowlist.ts:ALLOWED_IMAGE_HOSTS`: MangaDex uploads, AniList, OpenLibrary covers, ComicVine, Amazon images, archive.org, Google storage, NovelUpdates CDN, Google Books); otherwise 403.
  - Cache hit (when enabled): served from `<cacheDir>/<sha256(url)>.<ext>`.
  - Fetch: MangaDex gets a `mangadex.org` referer; Cloudflare-gated hosts (NovelUpdates CDN) are fetched with a clearance cookie and user agent from FlareSolverr (`apps/web/src/server/images/cf-clearance.ts`), re-solved once on 403; 502 without clearance.
  - Redirects are followed by hand (at most 5 hops); each hop must be `https:` and land on an allowlisted host or a subdomain of one (for example archive.org cover redirects to its item servers), else 502.
  - The upstream must answer OK with a raster image type (JPEG, PNG, WebP, AVIF or GIF), else 502; SVG and other types are refused. Bodies larger than 20 MB are refused with 502.
  - Response: `cache-control: public, max-age=604800, immutable`, `x-content-type-options: nosniff` and `content-security-policy: default-src 'none'; sandbox`, so an image opened directly can never run anything. With caching on, bytes are written atomically (temp + rename); a write failure still serves the image.
- Helpers: `libraryCoverSrc(url, cacheEnabled)` (web: proxy only when caching is on), `proxiedCoverUrl(url)` (always proxy allowlisted hosts; used in API payloads for mobile). Non-allowlisted URLs pass through unchanged.
- Purge: `apps/web/src/server/images/cache.ts:purgeCachedImage(s)` removes every candidate extension for a URL (used when a series is deleted).

## Data

- Setting `library.imageCache` `{enabled, dir}`; default dir `<BOOKKEEPRR_CONFIG_DIR or /config>/cache/images`.

## Content-type differences

None in the proxy; the hosts reflect which provider supplies covers per type (AniList/MangaDex for manga, ComicVine for comics, OpenLibrary/Google Books for books, Amazon/iTunes-style hosts for audiobooks).

## Edge cases and invariants

- The allowlist, re-checked on every redirect hop, keeps the proxy from fetching arbitrary hosts.
- Suwayomi thumbnails use their own routes (see [Suwayomi](suwayomi.md)).

## Related

- [Storage and housekeeping](storage-and-housekeeping.md), [Library view and groups](library-view-and-groups.md)
