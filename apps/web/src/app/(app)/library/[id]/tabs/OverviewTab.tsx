'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import type { ContentType } from '@bookkeeprr/types';
import { cleanDescription } from '@/lib/format';
import { apiFetch } from '@/lib/api-fetch';
import { EYEBROW } from '@/components/series/atoms';
import type { VolumeTile } from '../view-model';
import { unitsFor } from '../view-model';

// Read = solid primary; on disk but unread = solid neutral; not on disk = hatched
// outline. Never the same treatment for on disk and missing.
const ON_DISK = 'color-mix(in oklab, var(--color-foreground) 38%, var(--color-card))';
const NOT_ON_DISK =
  'repeating-linear-gradient(135deg, var(--color-input) 0 2px, transparent 2px 6px)';

export function progressSegmentStyle(t: Pick<VolumeTile, 'state' | 'read'>): React.CSSProperties {
  if (t.state !== 'owned') {
    return { background: NOT_ON_DISK, boxShadow: 'inset 0 0 0 1px var(--color-input)' };
  }
  if (t.read === 'finished') return { background: 'var(--color-primary)' };
  if (t.read === 'reading') {
    return {
      background: `linear-gradient(90deg, var(--color-primary) 50%, ${ON_DISK} 50%)`,
    };
  }
  return { background: ON_DISK };
}

type TocResponse = { fileId: number | null; entries: { title: string; loc: string }[] };
type Manifest = {
  chapters?: { title: string; startSec?: number }[];
  tracks?: { idx: number; title?: string; durationSec: number | null }[];
};

function hms(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

/** In-book contents (EPUB/PDF) with reader deep links. Nothing when absent. */
export function BookTocList({
  fileId,
  entries,
}: {
  fileId: number | null;
  entries: { title: string; loc: string }[];
}): React.JSX.Element | null {
  if (fileId === null || entries.length === 0) return null;
  return (
    <ol className="divide-y divide-border">
      {entries.map((e, i) => (
        <li key={`${e.loc}-${i}`}>
          <Link
            href={`/read/f/${fileId}?loc=${encodeURIComponent(e.loc)}`}
            className="group flex h-11 w-full items-center gap-3 rounded-lg px-2 text-left hover:bg-hover"
          >
            <span className="w-7 font-mono text-[12px] tabular-nums text-muted-foreground">
              {i + 1}
            </span>
            <span className="flex-1 truncate text-[14.5px] text-foreground">{e.title}</span>
            <span className="text-[13px] font-medium text-primary opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100">
              Read →
            </span>
          </Link>
        </li>
      ))}
    </ol>
  );
}

function BookContents({
  seriesId,
  format,
}: {
  seriesId: number;
  format: string | null;
}): React.JSX.Element | null {
  const { data } = useQuery<TocResponse, Error>({
    queryKey: ['series-toc', seriesId],
    queryFn: async () => {
      const r = await apiFetch(`/api/series/${seriesId}/toc`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json() as Promise<TocResponse>;
    },
    staleTime: 5 * 60_000,
  });
  if (!data || data.fileId === null || data.entries.length === 0) return null;
  return (
    <section className="rounded-2xl border border-border bg-card p-6">
      <div className="mb-3 flex items-baseline gap-3">
        <h2 className={EYEBROW}>Contents</h2>
        {format && (
          <span className="font-mono text-[12.5px] text-muted-foreground">
            from the {format} file
          </span>
        )}
      </div>
      <BookTocList fileId={data.fileId} entries={data.entries} />
    </section>
  );
}

function AudioChapters({
  volumeId,
  format,
}: {
  volumeId: number;
  format: string | null;
}): React.JSX.Element | null {
  const { data } = useQuery<Manifest, Error>({
    queryKey: ['audio-manifest', volumeId],
    queryFn: async () => {
      const r = await apiFetch(`/api/reader/manifest?volumeId=${volumeId}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json() as Promise<Manifest>;
    },
    staleTime: 5 * 60_000,
  });
  const rows: { title: string; at: string }[] =
    data?.chapters && data.chapters.length > 0
      ? data.chapters.map((c) => ({
          title: c.title,
          at: c.startSec != null ? hms(c.startSec) : '',
        }))
      : (data?.tracks ?? []).length > 1
        ? (() => {
            let t = 0;
            return data!.tracks!.map((tr) => {
              const at = hms(t);
              t += tr.durationSec ?? 0;
              return { title: tr.title ?? `Track ${tr.idx + 1}`, at };
            });
          })()
        : [];
  if (rows.length === 0) return null;
  return (
    <section className="rounded-2xl border border-border bg-card p-6">
      <div className="mb-3 flex items-baseline gap-3">
        <h2 className={EYEBROW}>Chapters</h2>
        {format && (
          <span className="font-mono text-[12.5px] text-muted-foreground">
            from the {format} file
          </span>
        )}
      </div>
      <ol className="divide-y divide-border">
        {rows.map((c, i) => (
          <li key={i} className="flex h-11 items-center gap-3 px-2">
            <span className="w-7 font-mono text-[12px] tabular-nums text-muted-foreground">
              {i + 1}
            </span>
            <span className="flex-1 truncate text-[14.5px] text-foreground">{c.title}</span>
            <span className="font-mono text-[12px] tabular-nums text-muted-foreground">{c.at}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Whether the Overview shows the in-book contents (EPUB/PDF TOC). */
export function showsBookContents(contentType: ContentType, single: boolean): boolean {
  if (contentType === 'audiobook') return false;
  return contentType === 'ebook' || contentType === 'light_novel' || single;
}

type Props = {
  seriesId: number;
  contentType: ContentType;
  description: string | null;
  /** Volume tiles (volume-granularity, multi-item series only). */
  tiles: VolumeTile[] | null;
  /** Single item with a file: show its contents. */
  single: boolean;
  /** Volume to read the audio manifest from (single audiobook on disk). */
  audioVolumeId: number | null;
  format: string | null;
};

export function OverviewTab({
  seriesId,
  contentType,
  description,
  tiles,
  single,
  audioVolumeId,
  format,
}: Props): React.JSX.Element {
  const [more, setMore] = useState(false);
  const desc = cleanDescription(description);
  const units = unitsFor(contentType);
  const read = tiles?.filter((t) => t.read === 'finished').length ?? 0;
  const long = desc.length > 360 || desc.split('\n').length > 4;
  return (
    <div className="flex flex-col gap-6">
      <section className="rounded-2xl border border-border bg-card p-6">
        <h2 className={`${EYEBROW} mb-3`}>About</h2>
        {desc ? (
          <>
            <div
              className={`whitespace-pre-line text-[15.5px] leading-[1.7] text-foreground/90 ${more ? '' : 'line-clamp-4'}`}
            >
              {desc}
            </div>
            {long && (
              <button
                type="button"
                onClick={() => setMore((v) => !v)}
                aria-expanded={more}
                className="mt-2 inline-flex items-center gap-1 rounded-md py-1 text-[13.5px] font-medium text-primary"
              >
                {more ? 'Show less' : 'Show more'}
                <ChevronDown
                  className={`size-4 transition ${more ? 'rotate-180' : ''}`}
                  aria-hidden
                />
              </button>
            )}
          </>
        ) : (
          <p className="text-[14.5px] text-muted-foreground">No description yet.</p>
        )}
      </section>

      {tiles && tiles.length > 0 && (
        <section
          className="rounded-2xl border border-border bg-card p-6"
          data-testid="series-progress"
        >
          <div className="mb-4 flex flex-wrap items-baseline gap-3">
            <h2 className={EYEBROW}>Your progress</h2>
            <span className="font-mono text-[13px] text-muted-foreground">
              {read} of {tiles.length} {units.many}{' '}
              {contentType === 'audiobook' ? 'listened' : 'read'}
            </span>
          </div>
          <div className="flex gap-1">
            {tiles.map((t) => (
              <span
                key={t.id}
                title={`${t.title}: ${t.state === 'owned' ? (t.read === 'finished' ? 'read' : t.read === 'reading' ? 'reading' : 'on disk, unread') : 'not on disk'}`}
                className="h-3 min-w-[3px] flex-1 rounded-full"
                style={progressSegmentStyle(t)}
              />
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-4 font-mono text-[11.5px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-5 rounded-full bg-primary" /> Read
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-5 rounded-full" style={{ background: ON_DISK }} /> On disk,
              unread
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="h-2.5 w-5 rounded-full"
                style={{ background: NOT_ON_DISK, boxShadow: 'inset 0 0 0 1px var(--color-input)' }}
              />{' '}
              Not on disk
            </span>
          </div>
        </section>
      )}

      {single && contentType === 'audiobook' && audioVolumeId != null && (
        <AudioChapters volumeId={audioVolumeId} format={format} />
      )}
      {/* Book-shaped series (and single items of any type) show the file's own
          contents; a multi-volume manga/comic series would otherwise show Vol.
          1's TOC as if it were the series. Audiobooks list chapters above. */}
      {showsBookContents(contentType, single) && (
        <BookContents seriesId={seriesId} format={format} />
      )}
    </div>
  );
}
