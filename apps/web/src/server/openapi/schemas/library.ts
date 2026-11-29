import { z } from 'zod';
import { ContentTypeEnum, ErrorResponse } from './common';

// ─────────────────────────────────────────────────────────────────────────────
// Library family (incl. library-files) — request schemas are the single source
// of truth, used BOTH for runtime validation in the route handlers
// (app/api/library/**, app/api/library-files/**) and for the generated
// OpenAPI spec.
// ─────────────────────────────────────────────────────────────────────────────

/** POST /api/library-files/{id}/reroute request body. Exactly one of
 *  `volumeNumber` / `chapterNumber` must be present — sending both or
 *  neither returns 400 (the schema alone cannot express the XOR; the route
 *  enforces it). */
export const LibraryFileRerouteBody = z.object({
  seriesId: z.number().int().positive(),
  volumeNumber: z.number().int().min(1).optional(),
  chapterNumber: z.string().optional(),
});

// ─────────────────────────────────────────────────────────────────────────────
// Response schemas — authored from the handlers' actual NextResponse.json
// payloads. Plain z.object (unknown keys stripped) so additive fields are
// tolerated by the test assertions.
// ─────────────────────────────────────────────────────────────────────────────

/** GET /api/library/summary 200 — aggregate series counts. */
export const LibrarySummaryResponse = z.object({
  total: z.number().int().describe('Count of all series.'),
  monitored: z.number().int().describe("Count of series where monitoring != 'none'."),
  missing: z
    .number()
    .int()
    .describe(
      'Monitored series whose totalVolumes is set and whose imported ' +
        'volume-level file count is below it. Approximation: ' +
        'chapter-granularity series and series without totalVolumes are ' +
        'counted as not missing.',
    ),
});

/** One series entry of GET /api/library/rename-all — its pending folder
 *  rename plus the file renames (only entries where the path would change). */
export const LibraryRenamePreviewSeries = z.object({
  seriesId: z.number().int(),
  title: z.string(),
  folder: z.object({
    current: z.string(),
    proposed: z.string(),
    changed: z.boolean(),
  }),
  files: z.array(
    z.object({
      libraryFileId: z.number().int(),
      currentPath: z.string(),
      proposedPath: z.string(),
    }),
  ),
});

/** GET /api/library/rename-all 200 — dry-run preview. Only series with
 *  pending changes are included; nothing is written to disk. */
export const LibraryRenamePreviewResponse = z.object({
  series: z.array(LibraryRenamePreviewSeries),
  seriesChanged: z.number().int(),
  totalChanges: z.number().int().describe('Folder renames + file renames across all series.'),
});

/** POST /api/library-files/{id}/reroute 200. */
export const LibraryFileRerouteResponse = z.object({
  oldPath: z.string(),
  newPath: z.string(),
  libraryFileId: z.number().int(),
});

/** POST /api/library-files/{id}/reroute 400/403/404/409 when the refusal has a
 *  stable `code` (`unit-not-allowed` 400; `forbidden` 403 (with `message`);
 *  `source-missing`, `file-not-found` and `series-not-found` 404;
 *  `same-destination` and `destination-exists` 409). Other 400 errors carry
 *  only `error`. */
export const LibraryFileRerouteError = ErrorResponse.extend({
  code: z
    .enum([
      'same-destination',
      'destination-exists',
      'unit-not-allowed',
      'source-missing',
      'file-not-found',
      'series-not-found',
      'forbidden',
    ])
    .optional(),
});

// ─────────────────────────────────────────────────────────────────────────────
// Library groups — user-defined nested folders for organising series.
// ─────────────────────────────────────────────────────────────────────────────

/** POST /api/library/groups request body. Omit `parentId` for a root group. */
export const LibraryGroupCreateBody = z.object({
  name: z.string().trim().min(1).max(40),
  parentId: z.number().int().positive().optional(),
});

/** PATCH /api/library/groups/{id} request body — rename and/or reparent.
 *  `parentId: null` moves the group to the root. At least one field must be
 *  present. */
export const LibraryGroupPatchBody = z
  .object({
    name: z.string().trim().min(1).max(40).optional(),
    parentId: z.number().int().positive().nullable().optional(),
  })
  .refine((b) => b.name !== undefined || b.parentId !== undefined, {
    message: 'name or parentId required',
  });

/** One library group as returned by the groups CRUD endpoints. */
export const LibraryGroupRow = z.object({
  id: z.number().int(),
  name: z.string(),
  parentId: z.number().int().nullable(),
  path: z.string().describe("Display path, e.g. 'Engineering / Architecture'."),
  seriesCount: z.number().int().describe('RECURSIVE — includes subgroups.'),
  subgroupCount: z.number().int().describe('Direct children only.'),
});

/** GET /api/library/groups 200. */
export const LibraryGroupsResponse = z.object({ groups: z.array(LibraryGroupRow) });

/** DELETE /api/library/groups/{id} 200 — recursive cascade counts. */
export const LibraryGroupDeleteResponse = z.object({
  deletedGroups: z.number().int(),
  deletedSeries: z.number().int(),
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/library/search - the global search palette's library lookup.
// ─────────────────────────────────────────────────────────────────────────────

/** GET /api/library/search query string. */
export const LibrarySearchQuery = z.object({
  q: z.string().trim().min(1).max(100).describe('Text to find (case-insensitive substring).'),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(50)
    .default(20)
    .describe('Maximum hits per section (series, collections, groups).'),
});

/** Which field of a hit matched the query. */
export const LibrarySearchMatchedField = z.enum(['title', 'altTitle', 'author']);

/** One series hit. */
export const LibrarySearchSeriesHit = z.object({
  id: z.number().int(),
  title: z.string().describe('Display title (English, else romaji, else native).'),
  contentType: ContentTypeEnum,
  coverUrl: z.string().nullable().describe('Proxied through /api/img when the host needs it.'),
  author: z.string().nullable(),
  matchedField: LibrarySearchMatchedField,
  matchedText: z
    .string()
    .describe('The value that matched: the title, the alternate title, or the author.'),
  owned: z.number().int().describe('Volumes with at least one library file.'),
  total: z.number().int().describe('series.totalVolumes when set, else the known volume count.'),
  groupId: z.number().int().nullable(),
  groupName: z.string().nullable().describe('Direct library group name; null at the root.'),
  progressPercent: z
    .number()
    .int()
    .nullable()
    .describe('Whole percent of the in-progress readable; null when nothing is mid-read.'),
  resume: z
    .object({ readableKey: z.string(), position: z.number() })
    .nullable()
    .describe('Most recently touched in-progress readable for the caller; null otherwise.'),
});

/** One collection (book series) hit. */
export const LibrarySearchCollectionHit = z.object({
  id: z.number().int(),
  name: z.string(),
  contentType: ContentTypeEnum,
  coverUrl: z.string().nullable(),
  author: z.string().nullable().describe('Author of the first member series, when known.'),
  matchedField: z.enum(['title', 'author']),
  matchedText: z.string(),
  memberCount: z.number().int().describe('Library series linked to this collection.'),
  totalBooks: z.number().int().nullable(),
});

/** One library group hit. */
export const LibrarySearchGroupHit = z.object({
  id: z.number().int(),
  name: z.string(),
  path: z.string().describe("Display path, e.g. 'Engineering / Architecture'."),
  seriesCount: z.number().int().describe('RECURSIVE - includes subgroups.'),
  subgroupCount: z.number().int().describe('Direct children only.'),
});

/** GET /api/library/search 200. */
export const LibrarySearchResponse = z.object({
  query: z.string().describe('The trimmed query that was run.'),
  series: z.array(LibrarySearchSeriesHit),
  collections: z.array(LibrarySearchCollectionHit),
  groups: z.array(LibrarySearchGroupHit),
});
export type LibrarySearchResult = z.infer<typeof LibrarySearchResponse>;

/** GET /api/library/destination query. */
export const LibraryDestinationQuery = z.object({ contentType: ContentTypeEnum });

/** Where imported files of a content type are placed (the effective library dir). */
export const LibraryDestinationResponse = z.object({
  contentType: ContentTypeEnum,
  dir: z.string(),
});
