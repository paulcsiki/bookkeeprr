# Audit log and server logs

## What it is

Two admin views of what the server did: the **audit log**, a database table of security-relevant and administrative actions (who, what, target, IP, user agent), and **logs**, the daily-rotated server log files.

## User flow (web)

- **Settings > Audit log** (`/settings/audit`, `AuditEventsTable.tsx`, admin only): newest first, filter by action, open a row for metadata, IPs and user agent.
- **Settings > Logs** (`/settings/logs`, `LogFilesViewer.tsx`, admin only): pick a log file, read the newest lines, load older pages.

## How it works

### Audit

- `server/audit/record.ts:recordAuditEvent` inserts into `audit_events` and never throws (a failed write is logged). Inside an MCP agent call the metadata is tagged with the agent's client name and grant id.
- Actors: `user` (id + username), `system`, `anonymous`. Admin routes build the actor from `requireAdmin`'s user. Routes open to members use `server/audit/request.ts:auditActor`, which authenticates the request the way the proxy does (without minting a session): the MCP agent context, a session cookie, forward-auth, a mobile Bearer token or a personal API key give the user; the instance `X-Api-Key` gives `system`; no valid credential gives `anonymous`.
- `server/audit/request.ts:auditContext` records peer IP, client IP (see [authentication.md](authentication.md#client-ip)) and user agent.
- Auth events (`server/auth/events.ts`) log and audit login success / failure, logout, password change, OIDC and forward-auth role recomputes.
- Typical actions: `user.create|update|delete`, `settings.update` (with `changedFields` from `server/audit/diff.ts:shallowDiff`, secret values never stored), `session.revoke`, `session.revoke_all`, `apikey.create`, `totp.disable`, `release.grab`, `job.run`, `first_run.complete`, series and library actions.
- `GET /api/audit/events` (admin) and `GET /api/mobile/audit/events` (admin, mobile shape). Its `filter` (writes, logins, errors) and optional exact `action` are applied in the database, so `total` and paging describe the filtered events: errors are actions containing `failure` or `.failed`, writes exclude login and logout.

### Logs

- `server/logger.ts:createLogger`: pino to stdout and, through `pino-roll`, to `<config>/logs/bookkeeprr.<yyyy-MM-dd>.<n>.log` (daily). Level from `BOOKKEEPRR_LOG_LEVEL`; `BOOKKEEPRR_DISABLE_LOG_FILE=1` turns the file off.
- `server/audit/log-files.ts`: `listLogFiles`, `readLogFilePaged` (lines before a byte offset, up to 2000 per page), `pruneLogFiles`. File names must match the pino-roll pattern, so no other file can be read. Routes: `GET /api/audit/logs/files`, `GET /api/audit/logs/files/{name}?before=&limit=` (admin).

### Retention

The housekeeping job prunes audit events (30 days by default) and log files (7 days) using the `visibility-retention` settings (Settings > Housekeeping).

## Data

- `audit_events` (actor kind / id / username, action, target kind / id, metadata JSON, peer IP, client IP, user agent, timestamp).
- Log files under the config directory.

## Content-type differences

None.

## Edge cases and invariants

- Audit writes are best effort and must not fail the action they describe.
- Never put secret values in audit metadata: record field names that changed, not values.
- Only file names matching the log pattern are readable through the API.

## Related

- [users-and-roles.md](users-and-roles.md), [jobs.md](jobs.md)
- [docs/use.md - Audit log + operational logs](../../use.md#audit-log--operational-logs), [docs/maintain.md - Reading the logs](../../maintain.md#reading-the-logs), [docs/api.md - Audit endpoints](../../api.md#audit-endpoints)
