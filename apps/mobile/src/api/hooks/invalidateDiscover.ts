import type { QueryClient } from '@tanstack/react-query';

/**
 * Discover's queries depend on the metadata-source settings (keys, provider
 * toggles, FlareSolverr, Discover settings) and keep a long staleTime, so a
 * settings save must refetch them or Discover keeps saying a source is
 * missing.
 */
export function invalidateDiscover(qc: QueryClient): void {
  for (const key of [
    'discover-sources',
    'discover-browse',
    'discover-category',
    'discover-search',
  ]) {
    void qc.invalidateQueries({ queryKey: [key] });
  }
}
