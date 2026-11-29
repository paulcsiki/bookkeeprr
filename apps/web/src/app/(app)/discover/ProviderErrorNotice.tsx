'use client';

import { AlertTriangle } from 'lucide-react';
import type { DiscoverProviderError } from '@/app/api/discover/search/route';
import { DLABEL, type DType } from './fixtures';

const PROVIDER_LABEL: Record<string, string> = {
  anilist: 'AniList',
  mal: 'MyAnimeList',
  mangadex: 'MangaDex',
  comicvine: 'ComicVine',
  openlibrary: 'Open Library',
  googlebooks: 'Google Books',
  audnex: 'Audnex',
  itunes: 'Apple Books',
  novelupdates: 'NovelUpdates',
  nyt: 'NYT',
  librivox: 'LibriVox',
  suwayomi: 'Suwayomi',
};

export function providerLabel(id: string): string {
  return PROVIDER_LABEL[id] ?? id;
}

function describe(e: DiscoverProviderError, showType: boolean): string {
  const name = providerLabel(e.provider);
  return showType && e.contentType ? `${name} (${DLABEL[e.contentType as DType]})` : name;
}

/**
 * Non-blocking notice naming the Discover providers that failed for this
 * request. Results from the other providers stay on screen below it.
 */
export function ProviderErrorNotice({
  errors,
  onRetry,
  retrying,
}: {
  errors: DiscoverProviderError[] | undefined;
  onRetry?: () => void;
  retrying?: boolean;
}): React.JSX.Element | null {
  if (!errors || errors.length === 0) return null;
  // Name the content type only when one provider failed for several types.
  const multiType = new Set(errors.map((e) => e.provider)).size < errors.length;
  const names = errors.map((e) => describe(e, multiType));
  const list =
    names.length === 1
      ? names[0]!
      : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]!}`;
  return (
    <div
      role="status"
      data-testid="discover-provider-errors"
      className="mb-4 flex items-start gap-3 rounded-lg border border-border bg-card px-4 py-3 text-[13px]"
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
      <div className="min-w-0 flex-1">
        <p className="text-foreground">
          Couldn&apos;t reach {list}. Showing results from the other sources.
        </p>
        <details className="mt-1 text-muted-foreground">
          <summary className="cursor-pointer text-[12px]">Details</summary>
          <ul className="mt-1 space-y-0.5 font-mono text-[11.5px]">
            {errors.map((e) => (
              <li key={`${e.provider}-${e.contentType ?? ''}`}>
                {describe(e, true)}: {e.message}
              </li>
            ))}
          </ul>
        </details>
      </div>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          disabled={retrying}
          className="shrink-0 text-[12px] font-medium text-primary hover:underline disabled:opacity-50"
        >
          Retry
        </button>
      ) : null}
    </div>
  );
}
