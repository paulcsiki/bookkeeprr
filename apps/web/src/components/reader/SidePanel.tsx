'use client';

import type { ReactNode } from 'react';
import { Bookmark, BookmarkCheck, ListTree, Trash2, X } from 'lucide-react';
import type { ReaderBookmark } from '@bookkeeprr/types';
import { cn } from '@/lib/utils';
import { ChromeIconButton } from './chrome-kit';
import type { ChromeKind } from './ReaderTopBar';

export type SidePanelTab = { k: string; l: string; n?: number };

/**
 * The right-hand sheet that holds the reader's navigation: Contents (or Pages /
 * Chapters) and Bookmarks. Tabs show their counts in mono.
 */
export function SidePanel({
  title,
  tabs,
  tab,
  setTab,
  onClose,
  children,
}: {
  title: string;
  tabs: SidePanelTab[];
  tab: string;
  setTab: (k: string) => void;
  onClose: () => void;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <>
      <div
        className="rd-fade absolute inset-0 z-30 bg-[color-mix(in_srgb,var(--reader-backdrop)_60%,transparent)]"
        onClick={onClose}
        aria-hidden
      />
      <aside
        role="dialog"
        aria-label={`${title} panel`}
        data-testid="reader-side-panel"
        className="rd-sheet absolute inset-y-0 right-0 z-40 flex w-full max-w-[400px] flex-col border-l border-[var(--reader-line)] bg-[var(--reader-chrome)] shadow-2xl"
      >
        <div className="flex h-16 shrink-0 items-center gap-2 border-b border-[var(--reader-line)] pl-5 pr-3">
          <h2 className="flex-1 truncate font-display text-[17px] font-semibold text-[var(--reader-ink)]">
            {title}
          </h2>
          <ChromeIconButton icon={X} label="Close panel" onClick={onClose} />
        </div>
        {tabs.length > 1 && (
          <div role="tablist" className="flex gap-1 border-b border-[var(--reader-line)] px-3">
            {tabs.map((t) => (
              <button
                key={t.k}
                type="button"
                role="tab"
                aria-selected={tab === t.k}
                onClick={() => setTab(t.k)}
                className={cn(
                  'relative -mb-px flex h-11 items-center gap-1.5 px-3 text-[14px] font-medium',
                  tab === t.k
                    ? 'text-[var(--reader-ink)]'
                    : 'text-[var(--reader-ink-soft)] hover:text-[var(--reader-ink)]',
                )}
              >
                {t.l}
                {t.n !== undefined && (
                  <span className="font-mono text-[11px] text-[var(--reader-faint)]">{t.n}</span>
                )}
                {tab === t.k && (
                  <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-[var(--reader-accent)]" />
                )}
              </button>
            ))}
          </div>
        )}
        <div className="rd-scroll min-h-0 flex-1 overflow-y-auto">{children}</div>
      </aside>
    </>
  );
}

/** "Yesterday · iPhone" style line for a bookmark. */
export function bookmarkWhen(b: ReaderBookmark, now: Date = new Date()): string {
  const created = new Date(b.createdAt);
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(created)) / 86_400_000);
  const day =
    days <= 0
      ? 'Today'
      : days === 1
        ? 'Yesterday'
        : days < 7
          ? `${days} days ago`
          : created.toLocaleDateString();
  return b.deviceName ? `${day} · ${b.deviceName}` : day;
}

/** The Bookmarks tab: saved places, newest-agnostic reading order. */
export function BookmarkList({
  items,
  kind,
  loading = false,
  onGo,
  onDelete,
}: {
  items: ReaderBookmark[];
  kind: ChromeKind;
  loading?: boolean;
  onGo: (b: ReaderBookmark) => void;
  onDelete: (b: ReaderBookmark) => void;
}): React.JSX.Element {
  if (items.length === 0)
    return (
      <div className="grid place-items-center px-8 py-16 text-center" data-testid="bookmarks-empty">
        <span className="mb-3 grid size-12 place-items-center rounded-2xl border border-dashed border-[var(--reader-line-2)] text-[var(--reader-ink-soft)]">
          <Bookmark className="size-5" aria-hidden />
        </span>
        <div className="text-[15px] font-semibold text-[var(--reader-ink)]">
          {loading ? 'Loading bookmarks' : 'No bookmarks yet'}
        </div>
        {!loading && (
          <p className="mt-1 text-[13px] leading-relaxed text-[var(--reader-ink-soft)]">
            Tap the bookmark icon in the top bar to save this{' '}
            {kind === 'comics' ? 'page' : kind === 'audio' ? 'moment' : 'spot'}. They sync to your
            other devices.
          </p>
        )}
      </div>
    );
  return (
    <ul className="p-2" data-testid="bookmark-list">
      {items.map((b) => (
        <li
          key={b.id}
          className="group flex items-start gap-3 rounded-xl p-3 hover:bg-[var(--reader-chrome-2)]"
        >
          <BookmarkCheck
            className="mt-0.5 size-4 shrink-0 text-[var(--reader-accent)]"
            aria-hidden
          />
          <button type="button" onClick={() => onGo(b)} className="min-w-0 flex-1 text-left">
            <div className="text-[14px] font-medium text-[var(--reader-ink)]">{b.label}</div>
            {b.excerpt ? (
              <div className="truncate text-[12.5px] text-[var(--reader-ink-soft)]">
                {b.excerpt}
              </div>
            ) : null}
            {b.note ? (
              <div className="mt-1.5 rounded-lg bg-[var(--reader-chrome-2)] px-2.5 py-1.5 text-[12.5px] text-[var(--reader-ink)]">
                {b.note}
              </div>
            ) : null}
            <div className="mt-1 font-mono text-[11px] text-[var(--reader-faint)]">
              {bookmarkWhen(b)}
            </div>
          </button>
          <button
            type="button"
            aria-label={`Delete bookmark ${b.label}`}
            onClick={() => onDelete(b)}
            className="grid size-8 place-items-center rounded-lg text-[var(--reader-ink-soft)] opacity-60 hover:bg-[var(--reader-page)] hover:opacity-100 group-hover:opacity-100"
          >
            <Trash2 className="size-4" aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** One row of a book's table of contents. */
export type TocRow = {
  label: string;
  depth?: number;
  /** Right-hand mono fact: `p. 12`, `41%`, `12:04`. */
  meta?: string;
};

/**
 * The Contents tab for text books and audiobooks. The current entry is tinted
 * with the accent; nested entries indent by depth.
 */
export function TocList({
  rows,
  current,
  onPick,
  numbered = true,
}: {
  rows: TocRow[];
  current: number;
  onPick: (i: number) => void;
  numbered?: boolean;
}): React.JSX.Element {
  if (rows.length === 0)
    return (
      <div className="grid place-items-center px-8 py-16 text-center" data-testid="toc-empty">
        <span className="mb-3 grid size-12 place-items-center rounded-2xl border border-dashed border-[var(--reader-line-2)] text-[var(--reader-ink-soft)]">
          <ListTree className="size-5" aria-hidden />
        </span>
        <div className="text-[15px] font-semibold text-[var(--reader-ink)]">
          No table of contents
        </div>
        <p className="mt-1 text-[13px] text-[var(--reader-ink-soft)]">
          This book doesn&rsquo;t list its chapters. Use the progress bar to move around.
        </p>
      </div>
    );
  return (
    <ol className="p-2" data-testid="toc-list">
      {rows.map((r, i) => {
        const cur = i === current;
        const depth = r.depth ?? 0;
        return (
          <li key={`${r.label}:${i}`}>
            <button
              type="button"
              aria-current={cur ? 'true' : undefined}
              onClick={() => onPick(i)}
              className={cn(
                'flex min-h-12 w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-[var(--reader-chrome-2)]',
                cur && 'bg-[var(--reader-chrome-2)]',
              )}
              style={{ paddingLeft: 12 + depth * 16 }}
            >
              {numbered && depth === 0 ? (
                <span
                  className={cn(
                    'w-6 shrink-0 font-mono text-[12px] tabular-nums',
                    cur ? 'text-[var(--reader-accent)]' : 'text-[var(--reader-faint)]',
                  )}
                >
                  {String(i + 1).padStart(2, '0')}
                </span>
              ) : null}
              <span
                className={cn(
                  'flex-1 text-[14px] leading-snug',
                  cur
                    ? 'font-semibold text-[var(--reader-ink)]'
                    : depth > 0
                      ? 'text-[var(--reader-ink-soft)]'
                      : 'text-[var(--reader-ink)]',
                )}
              >
                {r.label}
              </span>
              {r.meta ? (
                <span className="shrink-0 font-mono text-[11.5px] text-[var(--reader-faint)]">
                  {r.meta}
                </span>
              ) : null}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/** The Pages tab for comics: a lazy thumbnail grid of every page. */
export function PageGrid({
  pageCount,
  current,
  src,
  onPick,
}: {
  pageCount: number;
  /** 0-based pages currently on screen (one, or a spread). */
  current: number[];
  src: (n: number) => string;
  onPick: (n: number) => void;
}): React.JSX.Element {
  return (
    <div className="grid grid-cols-4 gap-2 p-3" data-testid="page-grid">
      {Array.from({ length: pageCount }, (_, n) => (
        <button
          key={n}
          type="button"
          onClick={() => onPick(n)}
          aria-label={`Page ${n + 1}`}
          aria-current={current.includes(n) ? 'true' : undefined}
          className={cn(
            'relative overflow-hidden rounded-md ring-2',
            current.includes(n)
              ? 'ring-[var(--reader-accent)]'
              : 'ring-transparent hover:ring-[var(--reader-line-2)]',
          )}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src(n)}
            alt=""
            loading="lazy"
            className="aspect-[2/3] w-full bg-[var(--reader-page)] object-cover"
          />
          <span className="absolute bottom-1 right-1 rounded bg-[var(--reader-chrome)] px-1 font-mono text-[10px] text-[var(--reader-ink)]">
            {n + 1}
          </span>
        </button>
      ))}
    </div>
  );
}
