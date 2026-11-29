import { z } from 'zod';
import type { ApiClient } from '@/api/client';

/**
 * Audiobook tiles from Apple Books, NYT and LibriVox carry no Audible ASIN,
 * and bookkeeprr keys audiobooks by ASIN (Audnex metadata, narrator, runtime).
 * Mirrors web `audiobook-resolve.ts`: look the title up on Audible first.
 */
export function needsAudiobookResolve(r: { contentType: string; sourceId: string }): boolean {
  return r.contentType === 'audio' && /^(itunes|nyt|librivox):/.test(r.sourceId);
}

const ResolveAudiobookResponse = z.object({
  result: z
    .object({
      asin: z.string(),
      title: z.string(),
      author: z.string().nullable().optional(),
      coverUrl: z.string().nullable().optional(),
    })
    .nullable(),
});
export type ResolvedAudiobook = NonNullable<z.infer<typeof ResolveAudiobookResponse>['result']>;

/**
 * `GET /api/discover/resolve-audiobook?title=&author=`: the Audible match for
 * a tile, or null when there is none or the lookup fails (best-effort: the add
 * then goes ahead title-keyed, as on web).
 */
export async function resolveAudiobook(
  client: ApiClient,
  r: { title: string; author?: string | null | undefined },
): Promise<ResolvedAudiobook | null> {
  try {
    const qs = new URLSearchParams({ title: r.title, author: r.author ?? '' });
    const raw = await client.get(`/api/discover/resolve-audiobook?${qs.toString()}`);
    return ResolveAudiobookResponse.parse(raw).result;
  } catch {
    return null;
  }
}
