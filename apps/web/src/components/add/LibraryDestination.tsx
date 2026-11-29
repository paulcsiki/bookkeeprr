'use client';

import { useQuery } from '@tanstack/react-query';
import type { ContentType } from '@bookkeeprr/types';
import { apiFetch } from '@/lib/api-fetch';

/**
 * Read-only "Files go to" preview for the add sheets. The server decides where
 * imported files land (the content type's library directory, then a series
 * folder from the naming template), so the form shows it instead of asking.
 */
export function LibraryDestination({
  contentType,
}: {
  contentType: ContentType;
}): React.JSX.Element {
  const q = useQuery<{ dir: string }>({
    queryKey: ['library-destination', contentType],
    queryFn: async () => {
      const r = await apiFetch(`/api/library/destination?contentType=${contentType}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return (await r.json()) as { dir: string };
    },
    staleTime: 5 * 60_000,
  });
  return (
    <div className="space-y-1" data-testid="library-destination">
      <p className="text-sm font-medium text-foreground">Files go to</p>
      <code className="block break-all rounded bg-muted p-2 font-mono text-xs text-foreground">
        {q.data ? `${q.data.dir.replace(/\/+$/, '')}/` : q.isError ? 'Unavailable' : '...'}
      </code>
      <p className="text-xs text-muted-foreground">
        Each series gets its own folder here, named by your naming template.
      </p>
    </div>
  );
}
