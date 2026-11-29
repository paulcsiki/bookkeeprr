import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';
import { z } from 'zod';

// Ids: anilist, mal, mangadex, comicvine, openlibrary, audnex, novelupdates.
// Kept as a string so a provider a newer server adds does not fail the parse.
const DiscoverSource = z.object({
  id: z.string(),
  label: z.string(),
  configured: z.boolean(),
  /** The Search providers setting (older servers omit it: treat as on). */
  enabled: z.boolean().optional(),
  /** API long-form content types the provider serves. */
  contentTypes: z.array(z.string()).optional(),
});

/** One installed Suwayomi source as Discover lists it (Local excluded). */
export const SuwayomiDiscoverSource = z.object({
  id: z.string(),
  displayName: z.string(),
  lang: z.string(),
  isNsfw: z.boolean(),
  supportsLatest: z.boolean(),
  /** Index in the saved preferred list; null when not preferred. */
  preferredRank: z.number().int().nullable(),
});
export type SuwayomiDiscoverSource = z.infer<typeof SuwayomiDiscoverSource>;

/**
 * Only an admin on a server with Suwayomi configured gets this block; `error`
 * (with no sources) when Suwayomi could not be reached. Optional so older
 * servers still parse.
 */
export const SuwayomiDiscoverBlock = z.object({
  sources: z.array(SuwayomiDiscoverSource),
  error: z.string().optional(),
});
export type SuwayomiDiscoverBlock = z.infer<typeof SuwayomiDiscoverBlock>;

export const DiscoverSourcesResponse = z.object({
  sources: z.array(DiscoverSource),
  suwayomi: SuwayomiDiscoverBlock.optional(),
});

export type DiscoverSource = z.infer<typeof DiscoverSource>;

export function useDiscoverSources() {
  const { state, signOut } = useAuth();
  return useQuery({
    enabled: state.status === 'authenticated',
    queryKey: ['discover-sources'],
    queryFn: async () => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      const raw = await client.get('/api/discover/sources');
      return DiscoverSourcesResponse.parse(raw);
    },
    staleTime: 5 * 60_000,
  });
}
