# Suwayomi

## What it is

Suwayomi-Server can act as an extra source and download client for manga and comics. Each series is linked to one manga on one Suwayomi source; bookkeeprr polls linked manga for chapters, turns them into chapter releases (ranked below any torrent release), and lets auto-grab download them through Suwayomi. Completed chapter downloads import like any other download, and volume-granularity series get them bundled into volumes.

## User flow (web)

- **Settings > Suwayomi** (`/settings/suwayomi`, admin): enable, server URL, auth mode (none or basic) with username/password, preferred sources (picked from the sources installed in Suwayomi), per-series enqueue cap per cycle, and max concurrent downloads. **Test** checks the connection.
- **Settings > Suwayomi > Links** (`/settings/suwayomi/links`, admin): pending links (proposed and broken) with the matched manga, a match reason, and Confirm / Reject. Series that need a granularity choice are flagged.
- **Series page** (manga/comic): a Suwayomi link card to search a source and link manually, change or remove the link.
- Adding a series from a Suwayomi result in Discover can link it at creation; such a series without a metadata cover uses `/api/series/{id}/suwayomi-cover`.

## How it works

- Settings: `apps/web/src/server/db/settings/suwayomi.ts` (`isSuwayomiConfigured` = enabled + URL). `GET|PUT /api/settings/suwayomi` (admin, both verbs; the password is returned masked), `POST /api/settings/suwayomi/test`, `GET /api/settings/suwayomi/sources`.
- Links (`apps/web/src/server/db/suwayomi-links.ts`): one per series, status `proposed`, `confirmed`, `rejected` or `broken`. Confirmed and rejected links are never overwritten by proposals.
- Proposals: `suwayomi_link_propose` job (`apps/web/src/server/jobs/kinds/suwayomi-link-propose.ts`) for one series or all monitored manga/comic series; `apps/web/src/server/suwayomi/propose.ts` searches the preferred sources, keeps title matches and scores them by chapter-count closeness (proposed only at 0.2 or above, at most 3 chapter lookups per series). Routes: `POST /api/suwayomi/links/{seriesId}/propose|confirm|reject`, `GET /api/suwayomi/links?status=` (admin), `GET /api/suwayomi/unlinked`, `GET /api/suwayomi/match`, `GET /api/suwayomi/manga/{mangaId}`, `GET|PUT|DELETE /api/series/{id}/suwayomi/link`, `GET /api/series/{id}/suwayomi/search`.
- Polling (`apps/web/src/server/suwayomi/poll.ts:runSuwayomiPoll`, run on the Suwayomi indexer's poll interval): links of monitored series are re-scraped at most every 6 hours (immediately after a confirm), oldest first, within a 40 second budget. Each chapter becomes a `chapters` row (when missing) and a chapter release `suwayomi:<mangaId>:<chapterId>` scored `-1000 + <files already owned from that scanlator>`. A manga Suwayomi no longer has marks the link `broken`; unreachable/auth errors abort the run. Then auto-grab runs for scraped series and, from stored releases, for the other linked series. Volume-granularity series with no chapters mapped to volumes are skipped.
- Thumbnails: `GET /api/suwayomi/thumbnail` (admin) and `/api/series/{id}/suwayomi-cover` (any user, only from the series' own confirmed or broken link) proxy `/api/v1/manga/<id>/thumbnail` on the configured origin only, image types only, with `nosniff` and a sandbox CSP.

## Data

- `suwayomi_links`, settings `suwayomi.connection`, `chapters`, `releases`, `indexers` (kind `suwayomi`), `downloads` (client `suwayomi`).

## Content-type differences

Only manga and comic series can be linked.

## Edge cases and invariants

- Suwayomi releases always rank below torrent releases.
- Polls never change chapter-to-volume mapping.
- Only chapter files downloaded via Suwayomi are ever repacked or deleted by bundling.

## Related

- [Volume bundling](volume-bundling.md), [Download import](download-import.md)
- Operator guide: [docs/use.md - Configuring Suwayomi](../../use.md#configuring-suwayomi-optional)
