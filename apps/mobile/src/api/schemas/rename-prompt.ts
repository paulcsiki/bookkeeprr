import { z } from 'zod';

/**
 * `misplacedFiles` on the responses of changes that alter where files belong
 * (series PATCH on a group change, group PATCH, naming PUT). Optional and
 * lenient: an older server omits it, and a bad value reads as "nothing".
 */
export const MisplacedFilesResponse = z.object({
  misplacedFiles: z.number().int().min(0).optional().catch(undefined),
});

/** The misplaced-file count of a mutation response (0 when absent or malformed). */
export function misplacedFilesOf(raw: unknown): number {
  const r = MisplacedFilesResponse.safeParse(raw);
  return r.success ? (r.data.misplacedFiles ?? 0) : 0;
}
