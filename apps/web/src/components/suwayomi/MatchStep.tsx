'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Link2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Cover } from '@/components/Cover';
import type { DiscoverResult } from '@/app/api/discover/search/route';
import { cn } from '@/lib/utils';
import { SUWAYOMI_KEYS, getSuwayomiMatch, type SuwayomiLibraryMatch } from './api';
import { SuwayomiThumb } from './SuwayomiThumb';

export type MatchContentType = 'manga' | 'comic';

/** What the user settled on: a metadata candidate, or the source's own details. */
export type MatchChoice = { kind: 'candidate'; result: DiscoverResult } | { kind: 'none' };

type Selection = number | 'none';

/** Compact provider id line for a candidate (AniList / MAL / MangaDex / ComicVine). */
function candidateFacts(r: DiscoverResult): string {
  const s = r.sources;
  const parts: string[] = [];
  if (r.year != null) parts.push(String(r.year));
  if (s?.anilist != null) parts.push(`anilist:${s.anilist}`);
  if (s?.mal != null) parts.push(`mal:${s.mal}`);
  if (s?.mangadex != null)
    parts.push(`mdex:${s.mangadex.length > 10 ? `${s.mangadex.slice(0, 6)}…` : s.mangadex}`);
  if (s?.comicvine != null) parts.push(`comicvine:${s.comicvine}`);
  return parts.join(' · ');
}

/**
 * First step of adding a Suwayomi manga: pick the metadata match (AniList / MAL /
 * MangaDex for manga, ComicVine for comics) the new series is built from, or
 * fall back to the source's own details (manga only). A candidate already in
 * the library offers linking that series instead of adding a duplicate.
 */
export function MatchStep({
  result,
  initialContentType = 'manga',
  busy,
  onAdd,
  onLinkExisting,
  onCancel,
}: {
  result: DiscoverResult;
  /** The content type to match against first; the user can switch it. */
  initialContentType?: MatchContentType;
  busy: boolean;
  onAdd: (choice: MatchChoice) => void;
  onLinkExisting: (series: SuwayomiLibraryMatch) => void;
  onCancel: () => void;
}): React.JSX.Element {
  const s = result.suwayomi!;
  const [contentType, setContentType] = useState<MatchContentType>(initialContentType);
  const [text, setText] = useState(result.title);
  const [q, setQ] = useState(result.title);
  const [selected, setSelected] = useState<Selection | null>(null);

  const match = useQuery({
    queryKey: SUWAYOMI_KEYS.match(contentType, q, s.sourceId, s.mangaId),
    queryFn: () => getSuwayomiMatch({ contentType, q, sourceId: s.sourceId, mangaId: s.mangaId }),
    staleTime: 60_000,
  });

  const candidates = match.data?.candidates ?? [];
  const allowNoMatch = contentType === 'manga';
  // Once the search settles (even when it failed), a manga can fall back to the source's details.
  const settled = match.isSuccess || match.isError;
  // The best candidate is preselected; with none, the source's details (manga only).
  const effective: Selection | null =
    selected ?? (candidates.length > 0 ? 0 : allowNoMatch && settled ? 'none' : null);
  const picked = typeof effective === 'number' ? candidates[effective] : undefined;
  const library = picked?.library ?? null;
  const linked = match.data?.linkedSeries ?? null;

  function choose(): void {
    if (effective === 'none') onAdd({ kind: 'none' });
    else if (picked) onAdd({ kind: 'candidate', result: picked.result });
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <SuwayomiThumb
          url={result.coverUrl ?? null}
          title={result.title}
          className="relative h-16 w-11 shrink-0 overflow-hidden rounded border border-border"
        />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium text-foreground">{result.title}</div>
          <div className="truncate font-mono text-[10px] uppercase tracking-[0.06em] text-muted-foreground">
            {s.sourceName} · {s.lang.toUpperCase()}
          </div>
        </div>
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          aria-label="Content type"
          value={contentType}
          onValueChange={(v) => {
            if (v !== 'manga' && v !== 'comic') return;
            setContentType(v);
            setSelected(null);
          }}
        >
          <ToggleGroupItem value="manga">Manga</ToggleGroupItem>
          <ToggleGroupItem value="comic">Comic</ToggleGroupItem>
        </ToggleGroup>
      </div>

      {linked ? (
        <div className="flex items-center gap-2 rounded-md border border-border bg-muted px-3 py-2 text-[13px] text-foreground">
          <Link2 className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span>
            Already linked to{' '}
            <Link
              href={`/library/${linked.seriesId}`}
              className="font-medium text-primary hover:underline"
            >
              {linked.title}
            </Link>
          </span>
        </div>
      ) : null}

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const next = text.trim();
          if (next === '') return;
          setQ(next);
          setSelected(null);
        }}
      >
        <Input aria-label="Search text" value={text} onChange={(e) => setText(e.target.value)} />
        <Button type="submit" variant="outline" disabled={match.isFetching}>
          Search
        </Button>
      </form>

      <div
        role="radiogroup"
        aria-label="Metadata match"
        className="max-h-80 space-y-2 overflow-y-auto"
      >
        {match.isLoading ? (
          <>
            <div className="h-[72px] animate-pulse rounded-md bg-muted" />
            <div className="h-[72px] animate-pulse rounded-md bg-muted" />
          </>
        ) : null}
        {match.isError ? (
          <p className="text-sm text-err">
            {match.error instanceof Error ? match.error.message : 'Search failed'}
          </p>
        ) : null}
        {match.isSuccess && candidates.length === 0 ? (
          <p className="text-sm text-muted-foreground">No matches for this title.</p>
        ) : null}
        {candidates.map((c, i) => {
          const facts = candidateFacts(c.result);
          return (
            <button
              key={`${c.result.source}:${c.result.sourceId}`}
              type="button"
              role="radio"
              aria-checked={effective === i}
              onClick={() => setSelected(i)}
              className={cn(
                'flex w-full items-center gap-3 rounded-md border p-2 text-left transition-colors hover:bg-muted',
                effective === i ? 'border-primary' : 'border-border',
              )}
            >
              <div className="relative h-14 w-10 shrink-0 overflow-hidden rounded border border-border">
                <Cover
                  className="absolute inset-0"
                  src={c.result.coverUrl}
                  contentType={c.result.contentType}
                  title={c.result.title}
                  alt=""
                  loading="lazy"
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm text-foreground">{c.result.title}</div>
                {facts ? (
                  <div className="truncate font-mono text-[10.5px] text-muted-foreground">
                    {facts}
                  </div>
                ) : null}
              </div>
              {c.library ? (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                  <Check className="h-3 w-3 text-ok" strokeWidth={2.4} />
                  In library
                </span>
              ) : null}
            </button>
          );
        })}
        {allowNoMatch && settled ? (
          <button
            type="button"
            role="radio"
            aria-checked={effective === 'none'}
            onClick={() => setSelected('none')}
            className={cn(
              'flex w-full items-center rounded-md border p-3 text-left text-sm text-foreground transition-colors hover:bg-muted',
              effective === 'none' ? 'border-primary' : 'border-border',
            )}
          >
            No match - use the source&apos;s details
          </button>
        ) : null}
      </div>
      {!allowNoMatch ? (
        <p className="text-xs text-muted-foreground">Comics need a ComicVine match.</p>
      ) : null}

      {library ? (
        <div className="rounded-md border border-border bg-muted px-3 py-2 text-[13px]">
          <div className="font-medium text-foreground">
            {library.kind === 'id'
              ? 'Already in your library'
              : 'A series with this title is in your library'}
          </div>
          <Link
            href={`/library/${library.seriesId}`}
            className="text-muted-foreground hover:text-foreground hover:underline"
          >
            {library.title}
          </Link>
        </div>
      ) : null}

      <div className="flex justify-end gap-2">
        {library?.kind === 'id' ? (
          <>
            <Button variant="ghost" onClick={onCancel}>
              Cancel
            </Button>
            <Button disabled={busy} onClick={() => onLinkExisting(library)}>
              Link to existing series
            </Button>
          </>
        ) : library?.kind === 'title' ? (
          <>
            <Button variant="outline" disabled={busy} onClick={choose}>
              Add anyway
            </Button>
            <Button disabled={busy} onClick={() => onLinkExisting(library)}>
              Link to it
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={onCancel}>
              Cancel
            </Button>
            <Button disabled={busy || effective === null} onClick={choose}>
              Continue
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
