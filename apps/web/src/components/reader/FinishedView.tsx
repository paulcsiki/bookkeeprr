'use client';

import { useEffect } from 'react';
import { Check } from 'lucide-react';
import type { ReaderManifest } from '@bookkeeprr/types';
import { isContentType } from '@bookkeeprr/types';
import { Cover } from '@/components/Cover';
import { ensureReaderKeyframes } from './anim';

export type FinishedStat = { label: string; value: string };

export type FinishedViewProps = {
  manifest: ReaderManifest;
  /** Four facts for the stats strip (label + mono value). */
  stats: FinishedStat[];
  upNext?: { title: string; coverUrl?: string | null };
  onStartOver: () => void;
  onStartNext?: () => void;
  onBackToSeries: () => void;
};

/**
 * Celebration screen shown when a book is finished: the cover with a dashed
 * ring and a check badge, a four-stat strip, an Up next card (when the series
 * has a next volume) and Back to series / Start over. No "Read again".
 */
export function FinishedView({
  manifest,
  stats,
  upNext,
  onStartOver,
  onStartNext,
  onBackToSeries,
}: FinishedViewProps): React.JSX.Element {
  useEffect(() => {
    ensureReaderKeyframes();
  }, []);
  const contentType = isContentType(manifest.contentType) ? manifest.contentType : 'ebook';
  const title = manifest.volumeLabel
    ? `${manifest.title}, ${manifest.volumeLabel}`
    : manifest.title;
  const hasNext = upNext !== undefined && onStartNext !== undefined;

  return (
    <div
      data-testid="reader-finished"
      className="rd-scroll grid h-full place-items-center overflow-y-auto bg-[var(--reader-backdrop)] p-6 text-[var(--reader-ink)]"
    >
      <div className="w-full max-w-[640px] text-center">
        <div className="rd-pop relative mx-auto w-[150px]">
          <div
            className="absolute -inset-5 rounded-[28px] border-2 border-dashed border-[var(--reader-accent)] opacity-50"
            aria-hidden
          />
          <div className="relative aspect-[2/3] w-full overflow-hidden rounded-xl shadow-2xl">
            <Cover
              className="absolute inset-0"
              src={manifest.coverUrl}
              contentType={contentType}
              alt={manifest.title}
              loading="eager"
              hideType
            />
          </div>
          <span
            className="absolute -bottom-3 -right-3 grid size-11 place-items-center rounded-full bg-ok text-[var(--reader-page)] shadow-xl"
            aria-hidden
          >
            <Check className="size-6" strokeWidth={3} />
          </span>
        </div>
        <div className="rd-rise mt-9 font-mono text-[11.5px] uppercase tracking-[0.16em] text-[var(--reader-accent)]">
          Finished
        </div>
        <h1 className="rd-rise mt-2 font-display text-[30px] font-semibold leading-tight text-[var(--reader-ink)]">
          {title}
        </h1>
        <div className="rd-rise mx-auto mt-6 grid max-w-[520px] grid-cols-2 divide-[var(--reader-line)] rounded-2xl border border-[var(--reader-line)] bg-[var(--reader-chrome)] sm:grid-cols-4 sm:divide-x">
          {stats.map((s) => (
            <div key={s.label} className="px-3 py-3.5">
              <div className="font-display text-[20px] font-semibold tabular-nums text-[var(--reader-ink)]">
                {s.value}
              </div>
              <div className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-[var(--reader-ink-soft)]">
                {s.label}
              </div>
            </div>
          ))}
        </div>
        {hasNext ? (
          <button
            type="button"
            onClick={onStartNext}
            className="rd-rise mx-auto mt-6 flex w-full max-w-[520px] items-center gap-4 rounded-2xl bg-[var(--reader-accent)] p-3 pr-5 text-left text-primary-foreground shadow-xl hover:brightness-110"
          >
            <div className="relative aspect-[2/3] w-[52px] shrink-0 overflow-hidden rounded-md">
              <Cover
                className="absolute inset-0"
                src={upNext.coverUrl ?? manifest.coverUrl}
                contentType={contentType}
                alt=""
                hideType
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-mono text-[11px] uppercase tracking-[0.12em] opacity-80">
                Up next
              </div>
              <div className="truncate text-[17px] font-semibold">{upNext.title}</div>
            </div>
            <span className="text-[14px] font-semibold">Start →</span>
          </button>
        ) : null}
        <div className="mt-4 flex justify-center gap-2">
          <button
            type="button"
            onClick={onBackToSeries}
            className="h-10 rounded-xl border border-[var(--reader-line-2)] px-4 text-[14px] font-medium text-[var(--reader-ink)] hover:bg-[var(--reader-chrome)]"
          >
            Back to series
          </button>
          {!hasNext && (
            <button
              type="button"
              onClick={onStartOver}
              className="h-10 rounded-xl px-4 text-[14px] font-medium text-[var(--reader-ink-soft)] hover:text-[var(--reader-ink)]"
            >
              Start over
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
