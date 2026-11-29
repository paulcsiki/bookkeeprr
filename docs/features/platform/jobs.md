# Background jobs (runner and scheduler)

## What it is

All slow or periodic work (metadata hydrates, indexer polls, download watching, imports, scans, housekeeping, update checks) runs as rows in a `jobs` table, drained by a separate worker process on cron schedules. Admins see recent jobs in the mobile Activity "Tasks" view and can trigger a few kinds by hand.

## User flow (web)

There is no dedicated jobs page on the web. Jobs surface indirectly: series-page activity indicators ("Fetching details...", importing), Suwayomi job progress (`components/suwayomi/api.ts`, polls `GET /api/jobs/{id}`), Settings > Housekeeping "run now" buttons (`POST /api/jobs/run`) and health.

## How it works

### Processes

- `apps/web/src/worker.ts:main`: runs migrations, encrypts any plaintext two-factor secrets and hashes session tokens stored by older releases, seeds defaults, writes a heartbeat every 60 s (`server/health.ts`, read by `GET /api/health`: 503 when older than 3 minutes), then recovers jobs left `running` by a previous process (see Runner) and calls `startScheduler` with every schedule entry.
- The web process can also run jobs: `server/importer/series-helpers.ts:kickHydrate` drains hydrate kinds right after an add, `POST /api/suwayomi/links/{id}/propose` runs its job by id, and `POST /api/jobs/run` (admin) starts a background drain of `qbt_watch`, `import`, `library_scan` or `housekeeping` (enqueuing a fresh `qbt_watch` / `housekeeping` first) and answers at once with `ran` = the number of due jobs it started on.

### Runner

- `server/db/jobs.ts:enqueueJob(kind, payload, scheduledFor)` inserts a `pending` row.
- `claimNextJob(kind)` atomically (immediate transaction under the write lock) takes the oldest due `pending` row of a kind and marks it `running`, incrementing `attempt`. `claimJobById` does the same for one row.
- `server/jobs/runner.ts:runClaimed` parses the payload and runs the handler under `withTimeout(descriptor.timeoutMs)` (default 60 s; import 5 min). Success: `recordJobResult` (`completed`, result JSON). Error or timeout: `recordJobError`: back to `pending` with backoff `min(30 s * 2^(attempt-1), 1 h)`, or `failed` once `attempt >= maxAttempts` (default 3). A timeout rejects the wait; it does not stop the handler. A job that timed out with attempts left stays `running` until its handler settles, and then records what the handler really did (`completed` on success, its own error on failure), so work that merely ran long is never repeated. A handler still unsettled after three times the kind's timeout is given up on: the job goes back to `pending` with backoff (or `failed` when out of attempts) like any other error, but the old call is still running and cannot be cancelled, so a retry claimed meanwhile is handed straight back instead of running a second copy (each hand-back costs an attempt, so a handler that never settles ends as `failed`); if the old call does finish later, its real outcome replaces the recorded one, unless the job has been claimed again or finished since (every claim increments `attempt`, and a result or error is only recorded for the claim that produced it, so a late outcome of a stale claim, even from another process, is discarded; a handler that hangs and then recovers can still run twice, but only the current claim's outcome is kept). A failed write of a late outcome is retried a few times so the row is not left `running`. A job that used its last attempt is marked `failed` at the timeout, and is corrected to `completed` if the handler finishes afterwards. `runUntilIdle` allows one drain per kind per process: a second call returns 0 and makes the running drain take another pass, and a scheduler tick is skipped while the previous tick of the same entry is still running. Different processes (worker and web) may drain the same kind side by side; jobs are claimed atomically, so none runs twice. Kinds that must never overlap guard themselves in-process: `indexer_poll` (one poll per indexer, `lastRssAt` stamped at start), `missing_search` (one run at a time), `series_release_search` (one run per series), `import` (one per download), and auto-grab (serialized per series).
- `runOnce` runs one job; `runUntilIdle` drains a kind.
- Startup recovery: before starting the scheduler the worker calls `server/jobs/scheduler.ts:recoverInterruptedJobsAtStartup`, which finds rows still `running` that were claimed before this worker booted (left behind by a restart, crash or OOM kill). Each goes back to `pending` (due now, `started_at` cleared) so the import, hydrate or scan resumes; a row whose `attempt` already reached its kind's `maxAttempts` becomes `interrupted` instead. Jobs the web process claimed after the worker booted are left alone.

### Scheduler

`server/jobs/scheduler.ts:startScheduler` creates one `node-cron` task per entry. On each tick it optionally enqueues a payload (`enqueuePayload`) and then runs `runOnce` or, for `drain: true`, `runUntilIdle`. Ticks of the same entry are not prevented from overlapping. Schedules:

| Cron                                    | Kinds                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| every minute (drain only, event-driven) | `metadata_hydrate`, `mal_hydrate`, `mangadex_chapter_sync`, `mangadex_volume_hydrate`, `library_scan`, `library_health_scan` drain, `import`, `comicvine_hydrate`, `novel_updates_hydrate`, `googlebooks_hydrate`, `ebook_hydrate`, `audiobook_hydrate`, `novel_updates_chapter_sync`, `release_match_replay`, `library_rename_all`, `series_release_search`, `book_series_detect`, `suwayomi_link_propose`, `volume_bundle` |
| every minute (enqueue + run)            | `tick` (heartbeat log), `indexer_poll_fanout`                                                                                                                                                                                                                                                                                                                                                                                |
| every 2 minutes                         | `qbt_watch`, `qbt_adopt`                                                                                                                                                                                                                                                                                                                                                                                                     |
| every 6 hours                           | `missing_search`, `novel_updates_chapter_sync_fanout`                                                                                                                                                                                                                                                                                                                                                                        |
| 03:00 daily                             | `housekeeping`                                                                                                                                                                                                                                                                                                                                                                                                               |
| hourly at :17                           | `updates_check` (the configured frequency decides whether a tick fetches; see [updates.md](updates.md))                                                                                                                                                                                                                                                                                                                      |
| 04:30 daily                             | `prowlarr_sync`                                                                                                                                                                                                                                                                                                                                                                                                              |
| 05:00 Sunday                            | `library_health_scan` enqueue                                                                                                                                                                                                                                                                                                                                                                                                |
| 04:00 on the 1st                        | `cloud_key_rotation`                                                                                                                                                                                                                                                                                                                                                                                                         |

### Idempotency helpers

- `hasPendingImportFor(downloadId)`: `qbt_watch` skips enqueuing an import while one is pending or running for the download.
- `hasPendingJobForSeries(kind, seriesId)`: dedups event-driven per-series jobs such as `volume_bundle`.
- `activeJobKindsForSeries` / `hasActiveHydrateJob`: drive the series-page activity indicator.
- The import handler keeps an in-process set of downloads being imported so a retry cannot import the same download concurrently in the same process.

### API

- `GET /api/jobs` (admin): 50 newest user-facing jobs (background kinds such as `qbt_watch`, `indexer_poll`, `updates_check` excluded), without payload or result.
- `GET /api/jobs/{id}`: one full row. Admin only (403 for members, which does not sign the mobile app out); every route that hands out a job id to poll is admin-only as well.
- `POST /api/jobs/run` (admin, audited as `job.run`).

## Data

`jobs`: `id`, `kind`, `status` (`pending`, `running`, `completed`, `failed`, `interrupted`, `cancelled`), `scheduled_for`, `started_at`, `finished_at`, `payload_json`, `result_json`, `error`, `attempt`. Housekeeping deletes terminal rows after the configured retention (`server/db/housekeeping.ts:purgeTerminalJobs`). Settings `worker.last_heartbeat`.

## Content-type differences

The runner is generic. Content-type differences live in the job kinds (for example which hydrate kind an add enqueues); see the discover-and-add, acquisition and library pages.

## Edge cases and invariants

- Claims must stay atomic: two processes (web and worker) drain the same table.
- Handlers must be safe to run again after a failure (retries re-run the whole handler).
- Background housekeeping kinds stay out of the user-facing task list (`BACKGROUND_JOB_KINDS`).

## Related

- [updates.md](updates.md), [cloud.md](cloud.md), [notifications.md](notifications.md)
- [docs/maintain.md - What bookkeeprr does without supervision](../../maintain.md#what-bookkeeprr-does-without-supervision), [docs/maintain.md - Health endpoint returns 503](../../maintain.md#health-endpoint-returns-503)
