'use client';

import type { ReactNode } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Bookmark,
  BookmarkCheck,
  ChevronLeft,
  Cloud,
  CloudOff,
  Loader2,
  Maximize,
  Minimize,
  SlidersHorizontal,
  Type,
} from 'lucide-react';
import type { ReaderManifest } from '@bookkeeprr/types';
import { ChromeIconButton } from './chrome-kit';

/** Which player family the chrome is dressed for. */
export type ChromeKind = 'comics' | 'text' | 'audio';

/** Progress-sync state shown in the top bar. */
export type SaveState = 'saved' | 'saving' | 'offline';

/** "Saved" / "Saving" / solid "Offline" pill. */
export function SaveIndicator({ state }: { state: SaveState }): React.JSX.Element {
  if (state === 'saving')
    return (
      <span
        data-testid="reader-save-state"
        data-state="saving"
        className="hidden items-center gap-1.5 font-mono text-[11px] text-[var(--reader-ink-soft)] md:inline-flex"
      >
        <Loader2 className="size-3.5 animate-spin" aria-hidden /> Saving
      </span>
    );
  if (state === 'offline')
    return (
      <span
        data-testid="reader-save-state"
        data-state="offline"
        className="inline-flex h-7 items-center gap-1.5 rounded-full bg-warn px-2.5 font-mono text-[11px] font-semibold text-warn-foreground"
        title="Your place is kept on this device and syncs when you're back online."
      >
        <CloudOff className="size-3.5" aria-hidden /> Offline
      </span>
    );
  return (
    <span
      data-testid="reader-save-state"
      data-state="saved"
      className="hidden items-center gap-1.5 font-mono text-[11px] text-[var(--reader-faint)] md:inline-flex"
      title="Your place is saved"
    >
      <Cloud className="size-3.5" aria-hidden /> Saved
    </span>
  );
}

function panelLabel(kind: ChromeKind): string {
  if (kind === 'comics') return 'Pages and bookmarks';
  if (kind === 'audio') return 'Chapters and bookmarks';
  return 'Contents and bookmarks';
}

function bookmarkLabel(kind: ChromeKind, bookmarked: boolean): string {
  if (bookmarked) return 'Remove bookmark';
  if (kind === 'audio') return 'Bookmark this moment';
  if (kind === 'comics') return 'Bookmark this page';
  return 'Bookmark this spot';
}

/** The book title with the volume label in a softer tone. */
export function ReaderTitle({ manifest }: { manifest: ReaderManifest }): ReactNode {
  return (
    <>
      {manifest.title}
      {manifest.volumeLabel ? (
        <span className="font-normal text-[var(--reader-ink-soft)]"> · {manifest.volumeLabel}</span>
      ) : null}
    </>
  );
}

export interface ReaderTopBarProps {
  manifest: ReaderManifest;
  kind: ChromeKind;
  /** Second line: current chapter (or author / page context). */
  sub: string;
  save: SaveState;
  /** Comics: `R→L · Two pages` chip that opens the display panel. */
  modeLabel?: string;
  bookmarked: boolean;
  onBookmark?: () => void;
  onBack?: () => void;
  onPanel?: () => void;
  onDisplay?: () => void;
  panelOpen?: boolean;
  displayOpen?: boolean;
  fullscreen?: boolean;
  onFullscreen?: () => void;
}

/**
 * The reader's top bar: Back · centred title + chapter · save state, mode chip,
 * bookmark, contents panel, display (or playback) panel, fullscreen.
 */
export function ReaderTopBar({
  manifest,
  kind,
  sub,
  save,
  modeLabel,
  bookmarked,
  onBookmark,
  onBack,
  onPanel,
  onDisplay,
  panelOpen = false,
  displayOpen = false,
  fullscreen = false,
  onFullscreen,
}: ReaderTopBarProps): React.JSX.Element {
  const audio = kind === 'audio';
  return (
    <header
      data-testid="reader-topbar"
      className="relative z-30 flex h-16 shrink-0 items-center gap-2 border-b border-[var(--reader-line)] bg-[var(--reader-chrome)] px-3 md:px-4"
    >
      <button
        type="button"
        onClick={onBack}
        aria-label="Back"
        title="Back"
        className="flex h-10 items-center gap-1.5 rounded-xl px-2.5 text-[14px] font-medium text-[var(--reader-ink-soft)] hover:bg-[var(--reader-chrome-2)] hover:text-[var(--reader-ink)]"
      >
        <ArrowLeft className="size-[19px]" aria-hidden />
        <span className="hidden lg:inline">Back</span>
      </button>
      <div className="min-w-0 flex-1 text-center">
        <div className="truncate text-[15px] font-semibold text-[var(--reader-ink)]">
          <ReaderTitle manifest={manifest} />
        </div>
        <div className="truncate font-mono text-[11.5px] text-[var(--reader-ink-soft)]">{sub}</div>
      </div>
      <div className="flex items-center gap-1">
        <SaveIndicator state={save} />
        {modeLabel && (
          <button
            type="button"
            onClick={onDisplay}
            data-testid="reader-mode-chip"
            className="ml-2 hidden h-8 items-center rounded-lg border border-[var(--reader-line-2)] px-2.5 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--reader-ink-soft)] hover:text-[var(--reader-ink)] md:flex"
          >
            {modeLabel}
          </button>
        )}
        <span className="mx-1 hidden h-6 w-px bg-[var(--reader-line)] md:block" />
        <ChromeIconButton
          icon={bookmarked ? BookmarkCheck : Bookmark}
          label={bookmarkLabel(kind, bookmarked)}
          on={bookmarked}
          fillOn
          onClick={onBookmark}
        />
        <ChromeIconButton
          icon={BookOpen}
          label={panelLabel(kind)}
          on={panelOpen}
          onClick={onPanel}
        />
        <ChromeIconButton
          icon={audio ? SlidersHorizontal : Type}
          label={audio ? 'Playback settings' : 'Display settings'}
          on={displayOpen}
          onClick={onDisplay}
        />
        <span className="hidden md:block">
          <ChromeIconButton
            icon={fullscreen ? Minimize : Maximize}
            label={fullscreen ? 'Exit full screen' : 'Full screen'}
            onClick={onFullscreen}
          />
        </span>
      </div>
    </header>
  );
}

/**
 * Floating chrome: a title pill at the top, an action pill at the bottom and a
 * 3px progress line along the bottom edge. Used when the reader picks
 * "Floating" controls in the display panel.
 */
export function FloatingChrome({
  shown = true,
  manifest,
  kind,
  position,
  bookmarked,
  onBookmark,
  onBack,
  onPanel,
  onDisplay,
}: {
  /** Visual state: false fades the pieces out and slides them off. */
  shown?: boolean;
  manifest: ReaderManifest;
  kind: ChromeKind;
  position: number;
  bookmarked: boolean;
  onBookmark?: () => void;
  onBack?: () => void;
  onPanel?: () => void;
  onDisplay?: () => void;
}): React.JSX.Element {
  const pct = Math.round(Math.max(0, Math.min(1, position)) * 100);
  const slide = (off: string): React.CSSProperties => ({
    opacity: shown ? 1 : 0,
    transform: shown ? 'none' : off,
    pointerEvents: shown ? undefined : 'none',
    transition: 'opacity 280ms ease, transform 280ms ease',
  });
  const motion = 'motion-reduce:!transition-none';
  return (
    <div
      data-testid="reader-floating-chrome"
      data-shown={shown ? 'true' : 'false'}
      aria-hidden={!shown}
      inert={!shown}
    >
      <div
        className={`pointer-events-none absolute inset-x-0 top-4 z-30 flex justify-center ${motion}`}
        style={slide('translateY(-10px)')}
      >
        <div className="pointer-events-auto flex h-11 items-center gap-1 rounded-full border border-[var(--reader-line-2)] bg-[var(--reader-chrome)] pl-1 pr-4 shadow-2xl">
          <ChromeIconButton icon={ChevronLeft} label="Back" onClick={onBack} />
          <span className="max-w-[46vw] truncate text-[14px] font-semibold text-[var(--reader-ink)]">
            <ReaderTitle manifest={manifest} />
          </span>
        </div>
      </div>
      <div
        className={`pointer-events-none absolute inset-x-0 bottom-5 z-30 flex justify-center ${motion}`}
        style={slide('translateY(12px)')}
      >
        <div className="pointer-events-auto flex items-center gap-1 rounded-full border border-[var(--reader-line-2)] bg-[var(--reader-chrome)] px-1.5 py-1 shadow-2xl">
          <ChromeIconButton
            icon={bookmarked ? BookmarkCheck : Bookmark}
            label={bookmarkLabel(kind, bookmarked)}
            on={bookmarked}
            fillOn
            onClick={onBookmark}
          />
          <ChromeIconButton icon={BookOpen} label={panelLabel(kind)} onClick={onPanel} />
          <ChromeIconButton
            icon={kind === 'audio' ? SlidersHorizontal : Type}
            label={kind === 'audio' ? 'Playback settings' : 'Display settings'}
            onClick={onDisplay}
          />
          <span className="ml-1 mr-2 font-mono text-[12px] tabular-nums text-[var(--reader-ink-soft)]">
            {pct}%
          </span>
        </div>
      </div>
      <div
        className={`absolute inset-x-0 bottom-0 z-30 h-[3px] bg-[var(--reader-line)] ${motion}`}
        style={slide('translateY(100%)')}
      >
        <div className="h-full bg-[var(--reader-accent)]" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
