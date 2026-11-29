import { z } from 'zod';

/**
 * MUST stay in sync with CONTENT_TYPES in `@bookkeeprr/types` — duplicated
 * here because this module is import-pure (zod + relative siblings only).
 * A sync assertion lives in tests/integration/api/series-search-comic.test.ts.
 */
export const ContentTypeEnum = z.enum(['manga', 'comic', 'light_novel', 'ebook', 'audiobook']);

/** The shared error envelope (docs/api.md → "Error envelope"). */
export const ErrorResponse = z.object({
  error: z.string(),
  detail: z.string().optional(),
  hint: z.string().optional(),
});

/** Admin-gate error envelope emitted by requireAdmin (401/403 paths across
 *  all admin-only families). Distinct from ErrorResponse's `{ error }` shape. */
export const MessageResponse = z.object({ message: z.string() });
