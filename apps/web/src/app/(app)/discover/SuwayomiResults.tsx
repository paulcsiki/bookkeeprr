'use client';

import { Check, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SuwayomiThumb } from '@/components/suwayomi/SuwayomiThumb';
import type { SuwayomiDiscoverSource } from '@/components/discover/api';
import type { DiscoverResult } from '@/app/api/discover/search/route';
import { RetryErrorLine } from './RetryErrorLine';

/** Same column grid as the rest of Discover (5 columns on tablet via discover.css). */
const GRID_STYLE = {
  display: 'grid' as const,
  gap: '20px',
  gridTemplateColumns: 'repeat(var(--discover-cols, 6), minmax(0, 1fr))',
};

export const SUWAYOMI_STATUS_LABEL: Record<string, string> = {
  ONGOING: 'Ongoing',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  ON_HIATUS: 'On hiatus',
  PUBLISHING_FINISHED: 'Finished',
  LICENSED: 'Licensed',
};

/** Card for a Suwayomi result: proxied cover, title, `Source · LANG`, author / status. */
export function SuwayomiTile({
  result,
  onOpen,
}: {
  result: DiscoverResult;
  onOpen: (r: DiscoverResult) => void;
}): React.JSX.Element {
  const s = result.suwayomi;
  const status = s?.status ? (SUWAYOMI_STATUS_LABEL[s.status] ?? null) : null;
  const byline = [result.author, status].filter(Boolean).join(' · ');
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onOpen(result)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen(result);
        }
      }}
      className="group flex cursor-pointer flex-col gap-2.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="relative aspect-[2/3] overflow-hidden rounded-lg border border-border transition-transform duration-200 group-hover:scale-[1.02]">
        <SuwayomiThumb
          className="absolute inset-0"
          url={result.coverUrl ?? null}
          title={result.title}
          contentType={result.contentType}
        />
        {result.inLib ? (
          <span className="absolute right-2 top-2 z-10 grid h-5 w-5 place-items-center rounded-full border border-border bg-card">
            <Check className="h-3 w-3 text-ok" strokeWidth={2.4} />
          </span>
        ) : (
          <span
            className="absolute bottom-2 right-2 z-10 grid h-7 w-7 place-items-center rounded-md bg-primary text-primary-foreground opacity-0 transition-opacity group-hover:opacity-100"
            aria-label="Add to library"
          >
            <Plus className="h-4 w-4" strokeWidth={2.4} />
          </span>
        )}
      </div>
      <div className="min-w-0">
        <div className="truncate text-[13px] font-medium text-foreground">{result.title}</div>
        {s ? (
          <div className="mt-0.5 truncate font-mono text-[9.5px] uppercase tracking-[0.06em] text-muted-foreground">
            {s.sourceName} · {s.lang.toUpperCase()}
          </div>
        ) : null}
        {byline ? (
          <div className="mt-0.5 truncate font-mono text-[9px] uppercase tracking-[0.06em] text-muted-foreground/70">
            {byline}
          </div>
        ) : null}
      </div>
    </div>
  );
}

type Group = { id: string; name: string; lang: string | null; results: DiscoverResult[] };

/** Groups results by Suwayomi source: preferred sources first (by rank), then the rest. */
export function groupBySource(
  results: DiscoverResult[],
  errors: Record<string, string>,
  sources: SuwayomiDiscoverSource[],
): (Group & { error?: string })[] {
  const groups = new Map<string, Group>();
  const known = new Map(sources.map((s) => [s.id, s]));
  const ensure = (id: string, name?: string, lang?: string): Group => {
    let g = groups.get(id);
    if (!g) {
      const src = known.get(id);
      g = {
        id,
        name: src?.displayName ?? name ?? id,
        lang: src?.lang ?? lang ?? null,
        results: [],
      };
      groups.set(id, g);
    }
    return g;
  };
  for (const r of results) {
    if (!r.suwayomi) continue;
    ensure(r.suwayomi.sourceId, r.suwayomi.sourceName, r.suwayomi.lang).results.push(r);
  }
  const errorFor = (id: string): string | undefined => errors[`suwayomi:${id}`];
  for (const key of Object.keys(errors)) {
    if (key.startsWith('suwayomi:')) ensure(key.slice('suwayomi:'.length));
  }
  const rank = (id: string): number => known.get(id)?.preferredRank ?? Number.POSITIVE_INFINITY;
  const order = [...groups.keys()];
  return order
    .sort((a, b) => rank(a) - rank(b) || order.indexOf(a) - order.indexOf(b))
    .map((id) => {
      const g = groups.get(id)!;
      const error = errorFor(id);
      return error ? { ...g, error } : g;
    });
}

/**
 * Suwayomi search results. With one source: a single list plus "Load more"
 * while the source has more pages. With no source: one section per source,
 * each failed source showing its error and a Retry.
 */
export function SuwayomiSearchResults({
  results,
  errors,
  sources,
  singleSource,
  hasNextPage,
  isFetchingNextPage,
  isRefetching,
  onLoadMore,
  onRetry,
  onOpen,
}: {
  results: DiscoverResult[];
  errors: Record<string, string>;
  sources: SuwayomiDiscoverSource[];
  singleSource: boolean;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isRefetching: boolean;
  onLoadMore: () => void;
  onRetry: () => void;
  onOpen: (r: DiscoverResult) => void;
}): React.JSX.Element {
  if (singleSource) {
    const firstError = Object.values(errors)[0];
    return (
      <div className="flex flex-col gap-5">
        {firstError ? (
          <RetryErrorLine message={firstError} onRetry={onRetry} retrying={isRefetching} />
        ) : null}
        {results.length > 0 ? (
          <div className="discover-grid" style={GRID_STYLE}>
            {results.map((r) => (
              <SuwayomiTile key={r.sourceId} result={r} onOpen={onOpen} />
            ))}
          </div>
        ) : null}
        {hasNextPage ? (
          <div className="flex justify-center">
            <Button variant="outline" onClick={onLoadMore} disabled={isFetchingNextPage}>
              {isFetchingNextPage ? 'Loading…' : 'Load more'}
            </Button>
          </div>
        ) : null}
      </div>
    );
  }

  const groups = groupBySource(results, errors, sources);
  return (
    <div className="flex flex-col gap-7">
      {groups.map((g) => (
        <section key={g.id} aria-label={g.name}>
          <h3 className="mb-3.5 flex items-baseline gap-3">
            <span className="font-display text-[17px] font-semibold tracking-tight text-foreground">
              {g.name}
            </span>
            {g.lang ? (
              <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted-foreground">
                {g.lang}
              </span>
            ) : null}
            <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted-foreground">
              {g.results.length}
            </span>
          </h3>
          {g.error ? (
            <RetryErrorLine message={g.error} onRetry={onRetry} retrying={isRefetching} />
          ) : (
            <div className="discover-grid" style={GRID_STYLE}>
              {g.results.map((r) => (
                <SuwayomiTile key={r.sourceId} result={r} onOpen={onOpen} />
              ))}
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
