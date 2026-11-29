import { z } from 'zod';
import { ContentType } from './series';

// Mirrors GET /api/calendar?from=YYYY-MM-DD&to=YYYY-MM-DD (to exclusive) —
// apps/web/src/server/db/calendar.ts `CalendarEntry`. The server speaks the
// web vocabulary (light_novel / audiobook); the shared `ContentType`
// preprocess maps that onto the mobile short forms at parse time.
export const CalendarEntry = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  volumeId: z.number().int(),
  volumeNumber: z.number(),
  volumeTitle: z.string().nullable(),
  seriesId: z.number().int(),
  seriesTitle: z.string(),
  contentType: ContentType,
  coverUrl: z.string().nullable(),
  author: z.string().nullable(),
  publisher: z.string().nullable(),
  monitoring: z.enum(['none', 'all', 'future', 'missing']),
  // "Future only" floor (newer servers): under `future`, only units numbered
  // above `futureFloor` are grab targets. `preFloor` is the server's verdict
  // for this entry: true at or below the floor (or no floor yet), false above
  // it or under another mode, null when it can't tell. Absent on older servers.
  futureFloor: z.number().nullable().optional(),
  preFloor: z.boolean().nullable().optional(),
  // Per-release state (newer servers). Defaulted so older servers still parse.
  onDisk: z.boolean().optional().default(false),
  download: z
    .object({
      status: z.enum(['queued', 'downloading', 'completed', 'importing']),
      progress: z.number().nullable(),
    })
    .nullable()
    .optional()
    .default(null),
});
export type CalendarEntry = z.infer<typeof CalendarEntry>;

export const CalendarResponse = z.object({
  entries: z.array(CalendarEntry),
});
export type CalendarResponse = z.infer<typeof CalendarResponse>;

// GET / POST /api/calendar/feed: the caller's read-only iCal feed link.
export const CalendarFeed = z.object({
  token: z.string(),
  url: z.string(),
  webcalUrl: z.string(),
});
export type CalendarFeed = z.infer<typeof CalendarFeed>;
