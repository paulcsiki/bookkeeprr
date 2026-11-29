import { z } from 'zod';
import { ContentTypeEnum, MonitoringEnum } from './series';

// ─────────────────────────────────────────────────────────────────────────────
// Calendar family — the release-calendar feed. The query schema is the single
// source of truth, used BOTH for runtime validation in the route handler
// (app/api/calendar/route.ts) and for the generated OpenAPI spec.
// ─────────────────────────────────────────────────────────────────────────────

/** GET /api/calendar query — a [from, to) date window, `to` exclusive. */
export const CalendarQuery = z.object({
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'from must be YYYY-MM-DD')
    .describe('Window start (inclusive), YYYY-MM-DD, interpreted as UTC midnight.'),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'to must be YYYY-MM-DD')
    .describe('Window end (EXCLUSIVE), YYYY-MM-DD. Must be after `from`.'),
  units: z
    .enum(['volumes', 'all'])
    .optional()
    .describe(
      '`volumes` (default, what older clients get): dated volume rows only. `all`: also dated chapter / issue rows (`kind: "chapter"`, whose `volumeId` may be null and `volumeNumber` is null) of series tracked by chapter (comics, chapter-granularity series) or with no dated volumes.',
    ),
});

// ─────────────────────────────────────────────────────────────────────────────
// Response schemas — authored from the handler's actual NextResponse.json
// payload (listCalendarEntries in src/server/db/calendar.ts).
// ─────────────────────────────────────────────────────────────────────────────

/** One calendar entry: a volume (or, with `units=all`, a chapter / issue) with a known release date inside the window. */
export const CalendarEntry = z.object({
  date: z.string().describe('Release date, YYYY-MM-DD (UTC).'),
  kind: z.enum(['volume', 'chapter']).describe('`chapter` entries only appear with `units=all`.'),
  key: z.string().describe('Unique across kinds: `v<volumeId>` or `c<chapterId>`.'),
  volumeId: z
    .number()
    .int()
    .nullable()
    .describe('Always set for `kind: "volume"`; for a chapter, its volume when linked.'),
  volumeNumber: z.number().nullable().describe('Null for `kind: "chapter"`.'),
  volumeTitle: z.string().nullable().describe('Volume title, or the chapter / issue title.'),
  chapterId: z.number().int().nullable(),
  chapterNumber: z.string().nullable().describe('Chapter / issue number as shown, e.g. "12.5".'),
  seriesId: z.number().int(),
  seriesTitle: z
    .string()
    .describe('First non-null of english/romaji/native; falls back to `Series #<id>`.'),
  contentType: ContentTypeEnum,
  coverUrl: z.string().nullable().describe('Series cover (not per-volume).'),
  author: z.string().nullable(),
  publisher: z.string().nullable(),
  monitoring: MonitoringEnum,
  futureFloor: z
    .number()
    .nullable()
    .describe(
      "The series' Future only start (units numbered above it are grab targets) when `monitoring` is `future`; null otherwise or when no floor is set.",
    ),
  preFloor: z
    .boolean()
    .nullable()
    .describe(
      "True when `monitoring` is `future` and this unit is at or below the floor (or no floor is set), so it is never an automatic grab target. False when it is above the floor or monitoring is not `future`. Null when the unit is not of the series' tracked granularity (a chapter entry on a volume-tracked series, or the reverse).",
    ),
  onDisk: z.boolean().describe('A library file is linked to this volume (or chapter).'),
  download: z
    .object({
      status: z.enum(['queued', 'downloading', 'completed', 'importing']),
      progress: z
        .number()
        .min(0)
        .max(1)
        .nullable()
        .describe("0..1: the client's own progress, else bytes downloaded over release size."),
    })
    .nullable()
    .describe(
      'An active download whose release covers this volume (a volume or batch release of the same series whose target range includes the volume number; a batch with no range covers the whole series).',
    ),
});

/** GET /api/calendar 200 — entries sorted by date, then series title, then
 *  volume number. */
export const CalendarResponse = z.object({
  entries: z.array(CalendarEntry),
});

// ─────────────────────────────────────────────────────────────────────────────
// iCal feed: a per-user read-only token that calendar apps put in the feed
// URL (they cannot send a Bearer header).
// ─────────────────────────────────────────────────────────────────────────────

/** GET / POST /api/calendar/feed 200: the caller's feed link. */
export const CalendarFeedResponse = z.object({
  token: z.string().describe('Read-only feed token. Only unlocks the .ics feed.'),
  url: z.string().describe('http(s) feed URL, using the public URL setting when configured.'),
  webcalUrl: z.string().describe('The same URL with the webcal:// scheme, for calendar apps.'),
});

/** GET /api/calendar/feed.ics query. */
export const CalendarFeedIcsQuery = z.object({
  token: z.string().min(1).describe('The feed token from GET /api/calendar/feed.'),
});
