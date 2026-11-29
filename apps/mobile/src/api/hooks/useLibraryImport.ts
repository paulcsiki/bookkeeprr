import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';
import {
  ImportAdoptResponse,
  ImportCandidate,
  ImportScanResponse,
  type ImportAdoptRow,
  type ImportContentType,
} from '@/api/schemas/library-import';

/** The scan walks the disk and queries metadata providers: allow minutes, not 30 s. */
export const IMPORT_SCAN_TIMEOUT_MS = 300_000;

/**
 * Scan for untracked files (`POST /api/library/import/scan`, admin). `path`
 * scans that absolute folder; without it the library folders are scanned.
 * A mutation: a scan is something the admin starts, not a cached read.
 */
export function useImportScan() {
  const { state, signOut } = useAuth();
  return useMutation({
    mutationFn: async (path: string | null) => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      const raw = await client.post('/api/library/import/scan', path !== null ? { path } : {}, {
        timeoutMs: IMPORT_SCAN_TIMEOUT_MS,
      });
      return ImportScanResponse.parse(raw);
    },
  });
}

/** Adopt the confirmed rows (`POST /api/library/import`, admin). */
export function useImportAdopt() {
  const { state, signOut } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (rows: ImportAdoptRow[]) => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      return ImportAdoptResponse.parse(await client.post('/api/library/import', { rows }));
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['library'] });
      void qc.invalidateQueries({ queryKey: ['library-summary'] });
      void qc.invalidateQueries({ queryKey: ['library-groups'] });
      void qc.invalidateQueries({ queryKey: ['series'] });
    },
  });
}

/** Discover sources the import accepts as a match (the API's Candidate sources). */
export const IMPORT_MATCH_SOURCES = new Set([
  'openlibrary',
  'googlebooks',
  'itunes',
  'anilist',
  'comicvine',
]);

const SearchResponse = z.object({
  results: z.array(
    z.object({
      sourceId: z.string(),
      title: z.string(),
      author: z.string().nullable().optional(),
      year: z.number().int().nullable().optional(),
      isbn: z.string().nullable().optional(),
      coverUrl: z.string().nullable().optional(),
      source: z.string(),
    }),
  ),
});

/**
 * Per-row match search: `GET /api/discover/search?q=&contentType=` scoped to
 * the row's type, keeping only the sources the import accepts. The raw cover
 * URL is kept (the server stores it), unlike the discover screens' resolved one.
 */
export function useImportMatchSearch(query: string, contentType: ImportContentType) {
  const { state, signOut } = useAuth();
  const q = query.trim();
  return useQuery({
    enabled: state.status === 'authenticated' && q.length >= 3,
    queryKey: ['import-match-search', q, contentType],
    staleTime: 30_000,
    queryFn: async (): Promise<ImportCandidate[]> => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      const qs = new URLSearchParams({ q, contentType });
      const parsed = SearchResponse.parse(await client.get(`/api/discover/search?${qs}`));
      return parsed.results
        .filter((r) => IMPORT_MATCH_SOURCES.has(r.source))
        .map((r) => ({
          sourceId: r.sourceId,
          title: r.title,
          author: r.author ?? null,
          year: r.year ?? null,
          isbn: r.isbn ?? null,
          coverUrl: r.coverUrl ?? null,
          source: r.source,
        }));
    },
  });
}
