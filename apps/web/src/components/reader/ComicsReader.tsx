'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { parseReadableKey, type ReaderBookmark, type ReaderManifest } from '@bookkeeprr/types';
import { cn } from '@/lib/utils';
import { ReaderRoot } from './ReaderRoot';
import { ReaderShell, type ChromeApi } from './ReaderShell';
import { ProgressRail } from './ProgressRail';
import { ScrubBubble } from './ScrubBubble';
import { PageGrid } from './SidePanel';
import { DisplayPanel, type ReaderDir, type ReaderFit, type ReaderSpread } from './SettingsSheet';
import { type ReaderThemeKey } from './lib/reader-theme';
import { chapterAt, chapterPositions } from './lib/format';
import { pageToPosition, positionToPage } from './lib/position';
import { matchesPages } from './lib/bookmarks';
import { useProgress } from './hooks/useProgress';
import { useReadingHeartbeat } from './hooks/useReadingHeartbeat';
import { usePageVisible } from './hooks/usePageVisible';
import { pairIndexOf, spreadPairs, spreadSlotJustify, tapAction } from './lib/comics-nav';
import { loadReaderSettings, saveReaderSettings } from './lib/reader-settings-storage';
import { ZOOM_MIN, clampZoom, clampPan, toggleZoom, type Pan } from './lib/zoom';

export interface ComicsReaderProps {
  manifest: ReaderManifest;
  /** Initial reading direction; defaults to manga→rtl, comic→ltr. */
  initialDir?: ReaderDir;
  /** Initial layout; defaults to single. */
  initialSpread?: ReaderSpread;
  /** Compact (narrow) layout: forces single-page. */
  compact?: boolean;
  /** Leave the reader. */
  onBack?: () => void;
  /** The reader moved past the last page. */
  onFinished?: () => void;
  /** Handoff card slot. */
  handoff?: ReactNode;
}

/** Resolve the page-image URL for a given 0-based page index. */
function pageSrc(fileId: number, n: number): string {
  return `/api/reader/comics/${fileId}/page/${n}`;
}

function modeLabel(dir: ReaderDir, spread: ReaderSpread): string {
  const d = dir === 'rtl' ? 'R→L' : 'L→R';
  const l = spread === 'double' ? 'Two pages' : spread === 'webtoon' ? 'Scroll' : 'Single';
  return `${d} · ${l}`;
}

/**
 * One page image. In fit-height mode it fits inside its slot preserving its
 * aspect ratio; in fit-width mode it spans the slot width and scrolls.
 */
function ComicPage({
  fileId,
  n,
  fit,
  flat = false,
  onSettled,
}: {
  fileId: number;
  n: number;
  fit: ReaderFit;
  flat?: boolean;
  /** Called once the image has loaded or failed (it has its real height). */
  onSettled?: (n: number) => void;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={pageSrc(fileId, n)}
      alt={`Page ${n + 1}`}
      loading="lazy"
      draggable={false}
      onLoad={onSettled ? () => onSettled(n) : undefined}
      onError={onSettled ? () => onSettled(n) : undefined}
      className={cn(
        'block bg-[var(--reader-page)] object-contain',
        !flat && 'shadow-2xl',
        fit === 'width' ? 'h-auto w-full max-w-none' : 'h-auto max-h-full w-auto max-w-full',
      )}
    />
  );
}

function ComicsReaderInner({
  manifest,
  initialDir,
  initialSpread = 'single',
  compact = false,
  onBack,
  onFinished,
  handoff,
}: ComicsReaderProps & { initialDir: ReaderDir }) {
  const fileId = useMemo(() => {
    const parsed = parseReadableKey(manifest.readableKey);
    return parsed.kind === 'page' ? parsed.fileId : -1;
  }, [manifest.readableKey]);

  const pageCount = Math.max(1, manifest.pageCount ?? 1);
  const { position, commit, restartedFromFinish, saveState } = useProgress(manifest);

  const [dir, setDir] = useState<ReaderDir>(initialDir);
  const [spread, setSpread] = useState<ReaderSpread>(compact ? 'single' : initialSpread);
  const [fit, setFit] = useState<ReaderFit>('height');
  const [coverAlone, setCoverAlone] = useState(true);

  // Hydrate persisted layout once, after mount (SSR markup safety, see
  // ReaderRoot). `dir` is seeded per content type; an explicit stored pick wins.
  useEffect(() => {
    const stored = loadReaderSettings('comics');
    if (!compact && stored.spread !== undefined) setSpread(stored.spread);
    if (stored.dir !== undefined) setDir(stored.dir);
    if (stored.fit !== undefined) setFit(stored.fit);
    if (stored.coverAlone !== undefined) setCoverAlone(stored.coverAlone);
  }, [compact]);

  const rtl = dir === 'rtl';
  const isDouble = spread === 'double' && !compact;
  const webtoon = spread === 'webtoon';

  const idx = positionToPage(position, pageCount);
  const chapter = chapterAt(manifest, position);
  const pairs = useMemo(() => spreadPairs(pageCount, coverAlone), [pageCount, coverAlone]);
  const pairIdx = pairIndexOf(pairs, idx);
  const shown = isDouble ? (pairs[pairIdx] ?? [idx]) : [idx];

  // Reading-stats heartbeat: units = pages newly reached since the last beat.
  const idxRef = useRef(idx);
  idxRef.current = idx;
  const lastUnitPageRef = useRef(idx);
  const getPageUnitDelta = useCallback((): number => {
    const delta = idxRef.current - lastUnitPageRef.current;
    if (delta <= 0) return 0;
    lastUnitPageRef.current = idxRef.current;
    return delta;
  }, []);
  useReadingHeartbeat({
    isActive: usePageVisible(),
    getUnitDelta: getPageUnitDelta,
    readableKey: manifest.readableKey,
  });

  const goIdx = useCallback(
    (n: number) => {
      const clamped = Math.max(0, Math.min(pageCount - 1, n));
      commit(pageToPosition(clamped, pageCount), { page: clamped });
    },
    [commit, pageCount],
  );

  const finish = useCallback(() => {
    commit(1, { page: pageCount - 1 });
    onFinished?.();
  }, [commit, pageCount, onFinished]);

  const next = useCallback(() => {
    if (isDouble) {
      if (pairIdx >= pairs.length - 1) finish();
      else goIdx(pairs[pairIdx + 1]![0]!);
    } else if (idx >= pageCount - 1) {
      finish();
    } else {
      goIdx(idx + 1);
    }
  }, [isDouble, pairIdx, pairs, idx, pageCount, goIdx, finish]);

  const prev = useCallback(() => {
    if (isDouble) goIdx(pairs[Math.max(0, pairIdx - 1)]![0]!);
    else goIdx(idx - 1);
  }, [isDouble, pairs, pairIdx, idx, goIdx]);

  // --- zoom + pan on the paged surface (reset on every turn) ---
  const [zoom, setZoom] = useState(ZOOM_MIN);
  const [pan, setPan] = useState<Pan>({ x: 0, y: 0 });
  const stageRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const zoomed = zoom > ZOOM_MIN;

  useEffect(() => {
    setZoom(ZOOM_MIN);
    setPan({ x: 0, y: 0 });
    stageRef.current?.scrollTo?.({ top: 0 });
  }, [idx, spread, dir, fit]);

  const clampToStage = useCallback((p: Pan, scale: number): Pan => {
    const stage = stageRef.current;
    const content = contentRef.current;
    if (!stage || !content) return p;
    const cr = content.getBoundingClientRect();
    return clampPan(
      p,
      { w: stage.clientWidth, h: stage.clientHeight },
      { w: cr.width, h: cr.height === 0 ? content.clientHeight * scale : cr.height },
    );
  }, []);

  const applyZoom = useCallback(
    (nextScale: number) => {
      const clamped = clampZoom(nextScale);
      setZoom(clamped);
      setPan((p) => (clamped <= ZOOM_MIN ? { x: 0, y: 0 } : clampToStage(p, clamped)));
    },
    [clampToStage],
  );

  const onWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      applyZoom(zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12));
    },
    [applyZoom, zoom],
  );

  const onDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      e.preventDefault();
      applyZoom(toggleZoom(zoom));
    },
    [applyZoom, zoom],
  );

  const ptrs = useRef(new Map<number, { x: number; y: number }>());
  const pinchStart = useRef<{ dist: number; zoom: number } | null>(null);
  const dragLast = useRef<{ x: number; y: number } | null>(null);

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      e.currentTarget.setPointerCapture?.(e.pointerId);
      if (ptrs.current.size === 2) {
        const [a, b] = [...ptrs.current.values()];
        if (a && b) pinchStart.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom };
        dragLast.current = null;
      } else if (zoomed) {
        dragLast.current = { x: e.clientX, y: e.clientY };
      }
    },
    [zoom, zoomed],
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const p = ptrs.current.get(e.pointerId);
      if (!p) return;
      p.x = e.clientX;
      p.y = e.clientY;
      if (ptrs.current.size === 2 && pinchStart.current) {
        const [a, b] = [...ptrs.current.values()];
        if (a && b && pinchStart.current.dist > 0) {
          const dist = Math.hypot(a.x - b.x, a.y - b.y);
          applyZoom((pinchStart.current.zoom * dist) / pinchStart.current.dist);
        }
      } else if (zoomed && dragLast.current) {
        const dx = e.clientX - dragLast.current.x;
        const dy = e.clientY - dragLast.current.y;
        dragLast.current = { x: e.clientX, y: e.clientY };
        setPan((prevPan) => clampToStage({ x: prevPan.x + dx, y: prevPan.y + dy }, zoom));
      }
    },
    [applyZoom, clampToStage, zoom, zoomed],
  );

  const onPointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    ptrs.current.delete(e.pointerId);
    if (ptrs.current.size < 2) pinchStart.current = null;
    dragLast.current = null;
  }, []);

  // Keyboard: Right/Left honour the reading direction.
  useEffect(() => {
    if (webtoon) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, [role="slider"]')) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (rtl) prev();
        else next();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (rtl) next();
        else prev();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [webtoon, rtl, next, prev]);

  // --- webtoon scroll <-> position ---
  const scrollRef = useRef<HTMLDivElement>(null);
  const positionRef = useRef(position);
  positionRef.current = position;
  useEffect(() => {
    if (!webtoon || !scrollRef.current) return;
    const el = scrollRef.current;
    const max = el.scrollHeight - el.clientHeight;
    if (max > 0) el.scrollTop = max * positionRef.current;
  }, [webtoon]);

  // Webtoon end: only a real scroll to the bottom, after every page image
  // has settled, finishes the volume. Lazy images have no height until they
  // load, so the end of the list (or an end marker) can be in view long
  // before the reader gets there.
  const finishRef = useRef(finish);
  finishRef.current = finish;
  const settledPages = useRef<Set<number>>(new Set());
  const endFired = useRef(false);
  const onPageSettled = useCallback((n: number) => {
    settledPages.current.add(n);
  }, []);

  const onScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const max = el.scrollHeight - el.clientHeight;
    if (max <= 0) return;
    commit(el.scrollTop / max, { page: positionToPage(el.scrollTop / max, pageCount) });
    const atBottom = el.scrollTop > 0 && el.scrollTop >= max - 2;
    if (!atBottom) {
      endFired.current = false;
      return;
    }
    if (endFired.current || settledPages.current.size < pageCount) return;
    endFired.current = true;
    finishRef.current();
  }, [commit, pageCount]);

  const scrubTo = useCallback(
    (p: number) => {
      if (webtoon) {
        const el = scrollRef.current;
        if (el) {
          const max = el.scrollHeight - el.clientHeight;
          if (max > 0) el.scrollTop = max * p;
        }
        commit(p, { page: positionToPage(p, pageCount) });
      } else {
        goIdx(positionToPage(p, pageCount));
      }
    },
    [webtoon, commit, pageCount, goIdx],
  );

  const setLayout = (
    patch: Partial<{ spread: ReaderSpread; dir: ReaderDir; fit: ReaderFit; coverAlone: boolean }>,
  ) => {
    if (patch.spread !== undefined) setSpread(compact ? 'single' : patch.spread);
    if (patch.dir !== undefined) setDir(patch.dir);
    if (patch.fit !== undefined) setFit(patch.fit);
    if (patch.coverAlone !== undefined) setCoverAlone(patch.coverAlone);
    const persist = { ...patch };
    if (compact) delete persist.spread;
    saveReaderSettings('comics', persist);
  };

  const pct = Math.round(position * 100);
  const pagesLeft = Math.max(0, pageCount - 1 - shown[shown.length - 1]!);
  const pageLabel =
    shown.length > 1 ? `Pages ${shown[0]! + 1}-${shown[1]! + 1}` : `Page ${shown[0]! + 1}`;

  const rail = (
    <ProgressRail
      position={position}
      ticks={chapterPositions(manifest)}
      left={`${pageLabel} of ${pageCount}`}
      right={`${pct}% · ${pagesLeft} ${pagesLeft === 1 ? 'page' : 'pages'} left`}
      onScrub={scrubTo}
      bubble={(p) => {
        const n = positionToPage(p, pageCount);
        return (
          <ScrubBubble
            location={`Page ${n + 1}`}
            context={chapterAt(manifest, p)?.title}
            thumb={
              // eslint-disable-next-line @next/next/no-img-element
              <img src={pageSrc(fileId, n)} alt="" className="size-full object-cover" />
            }
          />
        );
      }}
    />
  );

  const onGoBookmark = (b: ReaderBookmark) => {
    const page =
      b.locator && 'page' in b.locator ? b.locator.page : positionToPage(b.position, pageCount);
    scrubTo(pageToPosition(Math.max(0, Math.min(pageCount - 1, page)), pageCount));
  };

  // Display order on screen: RTL puts the later page on the left.
  const ordered = rtl ? [...shown].reverse() : shown;
  const prefetch = [
    shown[0]! - 1,
    shown[shown.length - 1]! + 1,
    shown[shown.length - 1]! + 2,
  ].filter((p) => p >= 0 && p < pageCount);

  const body = (api: ChromeApi) =>
    webtoon ? (
      <div
        ref={scrollRef}
        onScroll={onScroll}
        onClick={api.toggleChrome}
        data-testid="comics-webtoon"
        className="rd-scroll h-full overflow-y-auto bg-[var(--reader-backdrop)]"
      >
        <div className="mx-auto flex w-full max-w-[640px] flex-col">
          {Array.from({ length: pageCount }, (_, i) => (
            <ComicPage key={i} fileId={fileId} n={i} fit="width" flat onSettled={onPageSettled} />
          ))}
          <div className="py-10 text-center font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--reader-faint)]">
            End of volume
          </div>
        </div>
      </div>
    ) : (
      <div className="relative h-full select-none bg-[var(--reader-backdrop)]">
        <div
          ref={stageRef}
          data-testid="comics-stage"
          onClick={(e) => {
            if (zoomed) return;
            const r = e.currentTarget.getBoundingClientRect();
            if (r.width <= 0) return;
            const action = tapAction((e.clientX - r.left) / r.width, rtl);
            if (action === 'toggle') api.toggleChrome();
            else if (action === 'forward') next();
            else prev();
          }}
          onDoubleClick={onDoubleClick}
          onWheel={onWheel}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          className={cn(
            'rd-scroll absolute inset-0 flex justify-center transition-[padding] duration-[280ms] ease-[ease] motion-reduce:transition-none',
            fit === 'height' ? 'items-center overflow-hidden' : 'items-start overflow-y-auto',
            api.chromeHidden ? 'p-0' : 'p-4 md:p-6',
            zoomed ? 'cursor-grab touch-none' : 'cursor-pointer touch-pan-y',
          )}
        >
          <div
            ref={contentRef}
            data-testid="comics-spread"
            className={cn(
              'flex justify-center',
              fit === 'height'
                ? 'h-full w-full'
                : ordered.length > 1
                  ? 'w-full max-w-[1400px]'
                  : 'w-full max-w-[860px]',
            )}
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: 'center center',
              transition:
                dragLast.current || pinchStart.current ? 'none' : 'transform .12s ease-out',
            }}
          >
            {ordered.map((n, slot) => (
              <div
                key={n}
                data-testid="comics-page-slot"
                data-justify={spreadSlotJustify(slot, ordered.length)}
                className={cn(
                  'relative flex min-w-0 flex-1 basis-0',
                  fit === 'height' ? 'h-full items-center' : 'items-start',
                )}
                style={{ justifyContent: spreadSlotJustify(slot, ordered.length) }}
              >
                <div
                  className={cn(
                    'relative',
                    fit === 'height' ? 'flex h-full max-w-full items-center' : 'w-full',
                  )}
                >
                  <ComicPage fileId={fileId} n={n} fit={fit} />
                  {ordered.length === 2 && (
                    // Gutter shade where the two pages meet.
                    <span
                      aria-hidden
                      className={cn(
                        'pointer-events-none absolute inset-y-0 w-8 from-[color-mix(in_srgb,var(--reader-backdrop)_35%,transparent)] to-transparent',
                        slot === 0 ? 'right-0 bg-gradient-to-l' : 'left-0 bg-gradient-to-r',
                      )}
                    />
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
        {!api.chromeHidden && !zoomed && (
          <>
            <span
              aria-hidden
              className={cn(
                'pointer-events-none absolute left-4 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-[var(--reader-chrome)] shadow-xl',
                rtl ? 'text-[var(--reader-accent)]' : 'text-[var(--reader-ink-soft)]',
              )}
            >
              <ChevronLeft className="size-5" />
            </span>
            <span
              aria-hidden
              className={cn(
                'pointer-events-none absolute right-4 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-[var(--reader-chrome)] shadow-xl',
                rtl ? 'text-[var(--reader-ink-soft)]' : 'text-[var(--reader-accent)]',
              )}
            >
              <ChevronRight className="size-5" />
            </span>
          </>
        )}
        <div aria-hidden className="absolute size-0 overflow-hidden">
          {prefetch.map((p) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={p} src={pageSrc(fileId, p)} alt="" loading="lazy" />
          ))}
        </div>
      </div>
    );

  return (
    <ReaderShell
      manifest={manifest}
      kind="comics"
      onBack={onBack}
      position={position}
      save={saveState}
      sub={chapter?.title ?? manifest.author ?? ''}
      modeLabel={modeLabel(dir, isDouble ? 'double' : spread)}
      rail={rail}
      autoHide
      restartedFromFinish={restartedFromFinish}
      handoff={handoff}
      bookmark={{
        draft: {
          position: pageToPosition(shown[0]!, pageCount),
          locator: { page: shown[0]! },
          label: `Page ${shown[0]! + 1}`,
          excerpt: chapter?.title ?? null,
        },
        matches: matchesPages(shown),
      }}
      onGoBookmark={onGoBookmark}
      contents={{
        label: 'Pages',
        count: pageCount,
        render: (close) => (
          <PageGrid
            pageCount={pageCount}
            current={shown}
            src={(n) => pageSrc(fileId, n)}
            onPick={(n) => {
              scrubTo(pageToPosition(n, pageCount));
              close();
            }}
          />
        ),
      }}
      display={(close, chrome) => (
        <DisplayPanel
          comics={{ spread: isDouble ? 'double' : spread, dir, fit, coverAlone, set: setLayout }}
          chromeMode={chrome.mode}
          setChromeMode={chrome.setMode}
          onClose={close}
        />
      )}
    >
      {body}
    </ReaderShell>
  );
}

/**
 * The comics image reader: single page, two-page spread or webtoon scroll,
 * right-to-left or left-to-right, with tap zones, direction-aware arrow keys,
 * zoom, the shared chrome and debounced progress sync. Pages are rendered by
 * the backend at `/api/reader/comics/<fileId>/page/<n>`.
 */
export function ComicsReader({
  manifest,
  initialDir,
  initialSpread = 'single',
  compact = false,
  onBack,
  onFinished,
  handoff,
}: ComicsReaderProps) {
  const dir: ReaderDir = initialDir ?? (manifest.contentType === 'manga' ? 'rtl' : 'ltr');
  const seedTheme: ReaderThemeKey = 'oled';

  return (
    <ReaderRoot
      initialTheme={seedTheme}
      initialAuto={false}
      persistKind="comics"
      dataTestId="reader-comics"
      style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}
    >
      <ComicsReaderInner
        manifest={manifest}
        initialDir={dir}
        initialSpread={initialSpread}
        compact={compact}
        onBack={onBack}
        onFinished={onFinished}
        handoff={handoff}
      />
    </ReaderRoot>
  );
}
