import { z } from 'zod';
import { SeriesRowWithGroupPath } from './series';
import { LibraryGroupRow } from './library';

/**
 * Responses of changes that alter where a series' files should live (title,
 * library group, naming templates). `misplacedFiles` counts tracked files the
 * existing rename would move; clients offer a "Rename files" prompt when it is
 * above zero. Nothing is moved by the change itself.
 */
const misplacedFiles = z
  .number()
  .int()
  .min(0)
  .describe(
    'Tracked files whose path no longer matches the naming templates (a rename would move them).',
  );

/** PATCH /api/series/{id} 200. `misplacedFiles` only when a title or the group changed. */
export const SeriesPatchResponse = SeriesRowWithGroupPath.extend({
  misplacedFiles: misplacedFiles.optional(),
});

/** PATCH /api/library/groups/{id} 200: counted over every series in the group's subtree. */
export const LibraryGroupPatchResponse = LibraryGroupRow.extend({ misplacedFiles });

/** PUT /api/settings/naming 200: counted over every series of the content type. */
export const NamingPutResponse = z.object({ ok: z.literal(true), misplacedFiles });
