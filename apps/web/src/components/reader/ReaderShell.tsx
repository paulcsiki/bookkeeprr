'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { ReaderBookmark, ReaderManifest } from '@bookkeeprr/types';
import { useLocalStorage } from '@/components/hooks/useLocalStorage';
import { cn } from '@/lib/utils';
import { FloatingChrome, ReaderTopBar, type ChromeKind, type SaveState } from './ReaderTopBar';
import { BookmarkList, SidePanel, type SidePanelTab } from './SidePanel';
import { RestartToast } from './RestartToast';
import type { ReaderChromeMode } from './SettingsSheet';
import { useBookmarks, type BookmarkDraft } from './hooks/useBookmarks';
import { useFullscreen } from './hooks/useFullscreen';
import { useReaderEscape } from './hooks/useReaderEscape';
import { ensureReaderKeyframes } from './anim';
import { CHROME_ANIM_MS, useChromePresence } from './useChromePresence';

/** Fade plus slide for the bars: opacity and transform over the chrome duration. */
function chromeStyle(shown: boolean, hiddenTransform: string): React.CSSProperties {
  return {
    opacity: shown ? 1 : 0,
    transform: shown ? 'none' : hiddenTransform,
    pointerEvents: shown ? 'auto' : 'none',
    transition: `opacity ${CHROME_ANIM_MS}ms ease, transform ${CHROME_ANIM_MS}ms ease`,
  };
}

/**
 * Comics: the bars collapse in flow (grid row 1fr -> 0fr) so the page area
 * resizes smoothly with them, as the old padding transition did. Overflow is
 * clipped only while animating so popovers and the scrub bubble still show.
 */
function Collapse({
  animate,
  shown,
  settled,
  children,
}: {
  animate: boolean;
  shown: boolean;
  settled: boolean;
  children: ReactNode;
}): React.JSX.Element {
  if (!animate) return <>{children}</>;
  return (
    <div
      className="relative z-30 grid shrink-0 motion-reduce:!transition-none"
      style={{
        gridTemplateRows: shown ? '1fr' : '0fr',
        transition: `grid-template-rows ${CHROME_ANIM_MS}ms ease`,
      }}
    >
      <div className="min-h-0" style={{ overflow: shown && settled ? 'visible' : 'hidden' }}>
        {children}
      </div>
    </div>
  );
}

const CHROME_MOTION = 'motion-reduce:!transition-none';

/** Idle time before chrome auto-hides (comics only) for immersive reading. */
const CHROME_IDLE_MS = 2500;
/** How long the restart toast stays up. */
const RESTART_TOAST_MS = 2600;
/** How long the "tap the middle" hint shows after chrome hides. */
const HIDDEN_HINT_MS = 2500;

export type ChromeApi = {
  chromeHidden: boolean;
  toggleChrome: () => void;
  /** A side / display panel is open (page turns should pause). */
  panelOpen: boolean;
  /** Open the Display (or Playback) panel. */
  openDisplay: () => void;
};

export interface ReaderShellProps {
  manifest: ReaderManifest;
  kind: ChromeKind;
  onBack?: () => void;
  /** Current 0..1 position (floating chrome progress line). */
  position: number;
  save: SaveState;
  /** Top bar subtitle (chapter / author). */
  sub: string;
  /** Comics mode chip, e.g. `R→L · Two pages`. */
  modeLabel?: string;
  /** The bottom rail (bar chrome only). */
  rail?: ReactNode;
  /** The place on screen, for the bookmark toggle. Null disables bookmarking. */
  bookmark: { draft: BookmarkDraft; matches: (b: ReaderBookmark) => boolean } | null;
  /** Jump to a saved bookmark. */
  onGoBookmark: (b: ReaderBookmark) => void;
  /** The first side-panel tab (Contents / Pages / Chapters). */
  contents?: { label: string; count?: number; render: (close: () => void) => ReactNode };
  /** The Display (or Playback) panel body. */
  display: (
    close: () => void,
    chrome: { mode: ReaderChromeMode; setMode: (m: ReaderChromeMode) => void },
  ) => ReactNode;
  /** Show the "starting over" toast once on mount. */
  restartedFromFinish?: boolean;
  /** Auto-hide chrome after the pointer idles (comics). */
  autoHide?: boolean;
  /** Overlay slot for the handoff card. */
  handoff?: ReactNode;
  children: (api: ChromeApi) => ReactNode;
}

/**
 * The reader frame every player shares: top bar or floating chrome, the content
 * area, the bottom rail, the side panel (contents + bookmarks), the display
 * panel, the restart toast and the handoff card. Owns panel state, chrome
 * visibility, fullscreen and the Escape ladder (panel, then fullscreen, then
 * exit), plus the server-side bookmark toggle.
 */
/** The browser tab title for an open title: "Title · Volume label · bookkeeprr". */
export function readerDocumentTitle(title: string, volumeLabel?: string | null): string {
  return [title, volumeLabel, 'bookkeeprr'].filter(Boolean).join(' · ');
}

export function ReaderShell({
  manifest,
  kind,
  onBack,
  position,
  save,
  sub,
  modeLabel,
  rail,
  bookmark,
  onGoBookmark,
  contents,
  display,
  restartedFromFinish = false,
  autoHide = false,
  handoff,
  children,
}: ReaderShellProps): React.JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null);
  const [panel, setPanel] = useState<'side' | 'display' | null>(null);
  const [sideTab, setSideTab] = useState<string>(contents ? 'contents' : 'bookmarks');
  const [chromeHidden, setChromeHidden] = useState(false);
  const [hint, setHint] = useState(false);
  const [toast, setToast] = useState(restartedFromFinish);
  const [chromeMode, setChromeMode] = useLocalStorage<ReaderChromeMode>(
    'bookkeeprr.reader.chrome-mode',
    'bar',
  );
  const { fullscreen, toggleFullscreen } = useFullscreen(rootRef);
  const marks = useBookmarks(manifest.readableKey);

  useEffect(() => {
    ensureReaderKeyframes();
  }, []);

  // Name the browser tab after what is open ("Solo Leveling · Volume 1 · bookkeeprr"),
  // restoring the previous title when the reader closes.
  useEffect(() => {
    const previous = document.title;
    const own = readerDocumentTitle(manifest.title, manifest.volumeLabel);
    document.title = own;
    return () => {
      // Only restore if nothing else (e.g. the destination page) has renamed the tab since.
      if (document.title === own) document.title = previous;
    };
  }, [manifest.title, manifest.volumeLabel]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(false), RESTART_TOAST_MS);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!hint) return;
    const t = setTimeout(() => setHint(false), HIDDEN_HINT_MS);
    return () => clearTimeout(t);
  }, [hint]);

  const close = useCallback(() => setPanel(null), []);

  useReaderEscape({
    overlayOpen: panel !== null,
    closeOverlay: close,
    onExit: () => onBack?.(),
    fullscreen,
  });

  const toggleChrome = useCallback(() => {
    setChromeHidden((h) => {
      if (!h) setHint(true);
      return !h;
    });
  }, []);

  // Comics: hide chrome after the pointer idles; moving it reveals chrome.
  // Entering fullscreen goes immersive at once. Paused while a panel is open.
  useEffect(() => {
    if (!autoHide || panel !== null) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = (): void => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setChromeHidden(true), CHROME_IDLE_MS);
    };
    const onMove = (): void => {
      setChromeHidden(false);
      arm();
    };
    const onFs = (): void => {
      if (timer) clearTimeout(timer);
      setChromeHidden(Boolean(document.fullscreenElement));
    };
    window.addEventListener('mousemove', onMove);
    document.addEventListener('fullscreenchange', onFs);
    arm();
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener('mousemove', onMove);
      document.removeEventListener('fullscreenchange', onFs);
    };
  }, [autoHide, panel]);

  const bookmarked = bookmark !== null && marks.bookmarks.some(bookmark.matches);
  const onBookmark = bookmark ? () => marks.toggle(bookmark.draft, bookmark.matches) : undefined;

  const floating = chromeMode === 'floating';
  const bars = useChromePresence(!floating && !chromeHidden);
  const floats = useChromePresence(floating && !chromeHidden);

  const tabs: SidePanelTab[] = [
    ...(contents ? [{ k: 'contents', l: contents.label, n: contents.count }] : []),
    { k: 'bookmarks', l: 'Bookmarks', n: marks.bookmarks.length },
  ];
  const activeTab = tabs.some((t) => t.k === sideTab) ? sideTab : tabs[0]!.k;

  const togglePanel = (p: 'side' | 'display') => setPanel((cur) => (cur === p ? null : p));

  return (
    <div
      ref={rootRef}
      data-chrome-hidden={chromeHidden ? 'true' : 'false'}
      className={cn(
        'relative flex h-full w-full flex-col overflow-hidden bg-[var(--reader-backdrop)] text-[var(--reader-ink)]',
        autoHide && chromeHidden && 'cursor-none',
      )}
    >
      {bars.mounted && (
        <Collapse animate={kind === 'comics'} shown={bars.shown} settled={bars.settled}>
          <div
            data-testid="reader-topbar-wrap"
            data-shown={bars.shown ? 'true' : 'false'}
            aria-hidden={!bars.shown}
            inert={!bars.shown}
            className={cn('relative z-30 shrink-0', CHROME_MOTION)}
            style={chromeStyle(bars.shown, 'translateY(-12px)')}
          >
            <ReaderTopBar
              manifest={manifest}
              kind={kind}
              sub={sub}
              save={save}
              modeLabel={modeLabel}
              bookmarked={bookmarked}
              onBookmark={onBookmark}
              onBack={onBack}
              onPanel={() => togglePanel('side')}
              onDisplay={() => togglePanel('display')}
              panelOpen={panel === 'side'}
              displayOpen={panel === 'display'}
              fullscreen={fullscreen}
              onFullscreen={toggleFullscreen}
            />
          </div>
        </Collapse>
      )}
      {hint && chromeHidden && !floating && (
        <div className="rd-fade pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2 rounded-full bg-[var(--reader-chrome)] px-3 py-1 font-mono text-[11px] text-[var(--reader-ink-soft)]">
          Tap the middle to show controls
        </div>
      )}
      <div className="relative min-h-0 flex-1" data-testid="reader-content">
        {children({
          chromeHidden,
          toggleChrome,
          panelOpen: panel !== null,
          openDisplay: () => setPanel('display'),
        })}
        {floats.mounted && (
          <FloatingChrome
            shown={floats.shown}
            manifest={manifest}
            kind={kind}
            position={position}
            bookmarked={bookmarked}
            onBookmark={onBookmark}
            onBack={onBack}
            onPanel={() => togglePanel('side')}
            onDisplay={() => togglePanel('display')}
          />
        )}
        {handoff ? (
          <div className="absolute left-1/2 top-4 z-50 w-[min(520px,calc(100%-24px))] -translate-x-1/2">
            {handoff}
          </div>
        ) : null}
        {toast && <RestartToast onDismiss={() => setToast(false)} />}
      </div>
      {bars.mounted && (
        <Collapse animate={kind === 'comics'} shown={bars.shown} settled={bars.settled}>
          <div
            data-testid="reader-rail-wrap"
            data-shown={bars.shown ? 'true' : 'false'}
            aria-hidden={!bars.shown}
            inert={!bars.shown}
            className={cn('relative z-30 shrink-0', CHROME_MOTION)}
            style={chromeStyle(bars.shown, 'translateY(120%)')}
          >
            {rail}
          </div>
        </Collapse>
      )}

      {panel === 'side' && (
        <SidePanel
          title={
            manifest.volumeLabel ? `${manifest.title} · ${manifest.volumeLabel}` : manifest.title
          }
          tabs={tabs}
          tab={activeTab}
          setTab={setSideTab}
          onClose={close}
        >
          {activeTab === 'contents' && contents ? (
            contents.render(close)
          ) : (
            <BookmarkList
              items={marks.bookmarks}
              kind={kind}
              loading={marks.isLoading}
              onGo={(b) => {
                onGoBookmark(b);
                close();
              }}
              onDelete={marks.remove}
            />
          )}
        </SidePanel>
      )}
      {panel === 'display' && display(close, { mode: chromeMode, setMode: setChromeMode })}
    </div>
  );
}
