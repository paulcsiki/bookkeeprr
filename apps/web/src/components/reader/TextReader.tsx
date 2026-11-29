'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  parseReadableKey,
  type ReaderBookmark,
  type ReaderManifest,
  type SpineItem,
} from '@bookkeeprr/types';
import { ReaderRoot } from './ReaderRoot';
import { useReaderTheme } from './ReaderContext';
import { ReaderShell, type ChromeApi } from './ReaderShell';
import { ProgressRail } from './ProgressRail';
import { ScrubBubble } from './ScrubBubble';
import { TocList } from './SidePanel';
import {
  DisplayPanel,
  type ReaderFit,
  type ReaderFontKey,
  type ReaderPageMode,
} from './SettingsSheet';
import type { BookmarkDraft } from './hooks/useBookmarks';
import { clampTextSettings } from './lib/text-settings';
import { scrollBeforeTurn } from './lib/scroll-first';
import {
  epubSeedFromLocator,
  landEpubPending,
  pageToPosition,
  positionToPage,
  spineToPosition,
  type EpubPendingLanding,
} from './lib/position';
import { currentTocIndex, navigableToc } from './lib/toc';
import { matchesNear, matchesPages, matchesSpinePage } from './lib/bookmarks';
import { loadReaderSettings, saveReaderSettings } from './lib/reader-settings-storage';
import { useProgress } from './hooks/useProgress';
import { useReadingHeartbeat } from './hooks/useReadingHeartbeat';
import { usePageVisible } from './hooks/usePageVisible';
import { EpubIframe, type EpubScrollNav } from './EpubIframe';
import { PdfSurface } from './PdfSurface';
import { FoliateSurface, type FoliateNav, type FoliateTocEntry } from './FoliateSurface';

export interface TextReaderProps {
  manifest: ReaderManifest;
  compact?: boolean;
  /** Leave the reader. */
  onBack?: () => void;
  /** The reader moved past the end of the book. */
  onFinished?: () => void;
  /** Handoff card slot. */
  handoff?: ReactNode;
}

type BranchProps = {
  manifest: ReaderManifest;
  compact: boolean;
  onBack?: () => void;
  onFinished?: () => void;
  handoff?: ReactNode;
};

/** Derive the fileId a text readable addresses (-1 if not a paged file). */
function fileIdOf(manifest: ReaderManifest): number {
  try {
    const parsed = parseReadableKey(manifest.readableKey);
    return parsed.kind === 'page' ? parsed.fileId : -1;
  } catch {
    return -1;
  }
}

/* ---------- text settings (font / size / spacing / page flow) ---------- */

interface TextSettingsState {
  font: ReaderFontKey;
  fontSize: number;
  lineH: number;
  pageMode: ReaderPageMode;
  /** PDF only: whole page, or fill the width and scroll. */
  fit: ReaderFit;
}

const TextSettingsContext = createContext<{
  state: TextSettingsState;
  set: (patch: Partial<TextSettingsState>) => void;
} | null>(null);

const DEFAULT_TEXT: TextSettingsState = {
  font: 'book',
  fontSize: 19,
  lineH: 1.62,
  pageMode: 'paged',
  fit: 'height',
};

function useTextSettings() {
  const ctx = useContext(TextSettingsContext);
  return ctx ?? { state: DEFAULT_TEXT, set: () => undefined };
}

/**
 * The Display panel + chrome wiring shared by the three text branches. Returns
 * the `display` render prop for ReaderShell.
 */
function useTextDisplay(opts: {
  pageModeSupported: boolean;
  fontSupported: boolean;
  fitSupported?: boolean;
}) {
  const { state, set } = useTextSettings();
  return (
    close: () => void,
    chrome: { mode: 'bar' | 'floating'; setMode: (m: 'bar' | 'floating') => void },
  ) => (
    <DisplayPanel
      text={{
        ...state,
        pageModeSupported: opts.pageModeSupported,
        fontSupported: opts.fontSupported,
        fitSupported: opts.fitSupported ?? false,
        set: (patch) => {
          const next = { ...patch };
          if (patch.fontSize !== undefined || patch.lineH !== undefined) {
            Object.assign(
              next,
              clampTextSettings({
                fontSize: patch.fontSize ?? state.fontSize,
                lineH: patch.lineH ?? state.lineH,
              }),
            );
          }
          set(next);
        },
      }}
      chromeMode={chrome.mode}
      setChromeMode={chrome.setMode}
      onClose={close}
    />
  );
}

/** Arrow keys / Space turn pages. Ignores typing in form fields and the rail. */
function useTurnKeys(onArrow: (dir: 'next' | 'prev') => void) {
  const ref = useRef(onArrow);
  ref.current = onArrow;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('input, textarea, [role="slider"]')) return;
      // Space on a focused button presses that button, not the page.
      if (e.key === ' ' && target?.closest?.('button')) return;
      if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        ref.current('next');
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        ref.current('prev');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/** The page surface frame shared by the text branches. */
function TextSurface({ api, children }: { api: ChromeApi; children: ReactNode }) {
  return (
    <div className="absolute inset-0 bg-[var(--reader-page)]">
      <div
        className={
          api.chromeHidden
            ? 'absolute inset-x-4 inset-y-4 md:inset-x-[8%]'
            : 'absolute inset-x-4 inset-y-6 md:inset-x-[8%]'
        }
      >
        {children}
      </div>
    </div>
  );
}

/* ---------- PDF ---------- */

function PdfBranch({ manifest, compact: _compact, onBack, onFinished, handoff }: BranchProps) {
  const fileId = fileIdOf(manifest);
  const { position, commit, restartedFromFinish, saveState } = useProgress(manifest);
  const { state } = useTextSettings();
  const [numPages, setNumPages] = useState(Math.max(1, manifest.pageCount ?? 1));
  const idx = positionToPage(position, numPages);
  const toc = useMemo(() => navigableToc(manifest), [manifest]);
  const curToc = currentTocIndex(toc, idx);

  const goPage = useCallback(
    (n: number) => {
      const clamped = Math.max(0, Math.min(numPages - 1, n));
      commit(pageToPosition(clamped, numPages), { page: clamped });
    },
    [commit, numPages],
  );

  const next = useCallback(() => {
    if (idx >= numPages - 1) {
      commit(1, { page: numPages - 1 });
      onFinished?.();
    } else {
      goPage(idx + 1);
    }
  }, [idx, numPages, goPage, commit, onFinished]);

  // In width fit a page is taller than the view: scroll it before turning.
  const turn = useCallback(
    (d: 'next' | 'prev') => {
      if (state.fit === 'width') {
        const el = document.querySelector<HTMLElement>('[data-testid="pdf-surface"]');
        if (scrollBeforeTurn(el, d)) return;
      }
      if (d === 'next') next();
      else goPage(idx - 1);
    },
    [state.fit, next, goPage, idx],
  );
  useTurnKeys(turn);

  const display = useTextDisplay({
    pageModeSupported: false,
    fontSupported: false,
    fitSupported: true,
  });
  const section = curToc >= 0 ? toc[curToc]!.label : undefined;

  return (
    <ReaderShell
      manifest={manifest}
      kind="text"
      onBack={onBack}
      position={position}
      save={saveState}
      sub={section ?? manifest.author ?? ''}
      restartedFromFinish={restartedFromFinish}
      handoff={handoff}
      rail={
        <ProgressRail
          position={position}
          ticks={toc.filter((t) => t.depth === 0).map((t) => pageToPosition(t.target, numPages))}
          left={`Page ${idx + 1} of ${numPages}`}
          right={`${Math.round(position * 100)}% · ${numPages - 1 - idx} pages left`}
          onScrub={(p) => goPage(positionToPage(p, numPages))}
          bubble={(p) => {
            const n = positionToPage(p, numPages);
            const t = currentTocIndex(toc, n);
            return (
              <ScrubBubble
                location={`Page ${n + 1}`}
                context={t >= 0 ? toc[t]!.label : undefined}
              />
            );
          }}
        />
      }
      bookmark={{
        draft: {
          position: pageToPosition(idx, numPages),
          locator: { page: idx },
          label: `Page ${idx + 1}`,
          excerpt: section ?? null,
        },
        matches: matchesPages([idx]),
      }}
      onGoBookmark={(b) =>
        goPage(
          b.locator && 'page' in b.locator ? b.locator.page : positionToPage(b.position, numPages),
        )
      }
      contents={{
        label: 'Contents',
        count: toc.length,
        render: (close) => (
          <TocList
            rows={toc.map((t) => ({ label: t.label, depth: t.depth, meta: `p. ${t.target + 1}` }))}
            current={curToc}
            onPick={(i) => {
              goPage(toc[i]!.target);
              close();
            }}
          />
        ),
      }}
      display={display}
    >
      {(api) => (
        <TextSurface api={api}>
          <PdfSurface
            fileId={fileId}
            page={idx}
            fit={state.fit}
            onNumPages={(n) => setNumPages(Math.max(1, n))}
            onTap={(a) => {
              if (a === 'next') turn('next');
              else if (a === 'prev') turn('prev');
              else api.toggleChrome();
            }}
          />
        </TextSurface>
      )}
    </ReaderShell>
  );
}

/* ---------- MOBI / AZW3 (foliate) ---------- */

/**
 * MOBI / AZW3 via foliate-js. Foliate reports a 0..1 fraction (persisted as a
 * `{ frac }` locator), a Kindle-style location ("X / Y") and the book's own
 * href-addressed TOC, which drives the Contents tab.
 */
function FoliateBranch({ manifest, compact: _compact, onBack, onFinished, handoff }: BranchProps) {
  const fileId = fileIdOf(manifest);
  const { position, commit, restartedFromFinish, saveState } = useProgress(manifest);
  const { state } = useTextSettings();
  const theme = useReaderTheme();
  const themeKey = `${theme.themeKey}:${theme.auto}:${theme.brightness}:${theme.warmth}`;

  const seedLoc = manifest.progress.locator;
  const resumeFraction =
    seedLoc && 'frac' in seedLoc
      ? Math.min(1, Math.max(0, seedLoc.frac))
      : manifest.progress.position;

  const navRef = useRef<FoliateNav | null>(null);
  const [location, setLocation] = useState<{ current: number; total: number } | null>(null);
  const [toc, setToc] = useState<FoliateTocEntry[]>([]);
  const [tocHref, setTocHref] = useState<string | null>(null);

  const onRelocate = useCallback(
    (fraction: number) => {
      const frac = Math.min(1, Math.max(0, fraction));
      commit(frac, { frac });
    },
    [commit],
  );

  // Next on foliate's last page (or, scrolled, a turn that could not move on
  // the last section) finishes the book; anywhere else it turns the page.
  const next = useCallback(async () => {
    const nav = navRef.current;
    if (!nav) return;
    if (nav.atEnd() || !(await nav.next())) {
      commit(1, { frac: 1 });
      onFinished?.();
    }
  }, [commit, onFinished]);

  useTurnKeys((d) => (d === 'next' ? void next() : navRef.current?.prev()));

  const curToc = toc.findIndex((t) => t.href === tocHref);
  const section = curToc >= 0 ? toc[curToc]!.label : undefined;
  const leftLabel =
    location && location.total > 0 ? `${location.current + 1} / ${location.total}` : undefined;
  const tolerance = location && location.total > 0 ? 0.5 / location.total : 0.002;
  const display = useTextDisplay({ pageModeSupported: true, fontSupported: true });

  return (
    <ReaderShell
      manifest={manifest}
      kind="text"
      onBack={onBack}
      position={position}
      save={saveState}
      sub={section ?? manifest.author ?? ''}
      restartedFromFinish={restartedFromFinish}
      handoff={handoff}
      rail={
        <ProgressRail
          position={position}
          left={leftLabel ?? section ?? 'Reading'}
          right={`${Math.round(position * 100)}%`}
          onScrub={(p) => navRef.current?.goToFraction(p)}
          bubble={(p) => <ScrubBubble location={`${Math.round(p * 100)}%`} />}
        />
      }
      bookmark={{
        draft: {
          position,
          locator: { frac: position },
          label: section
            ? `${section} · ${Math.round(position * 100)}%`
            : `${Math.round(position * 100)}%`,
          excerpt: leftLabel ? `Location ${leftLabel}` : null,
        },
        matches: matchesNear(position, tolerance),
      }}
      onGoBookmark={(b) =>
        navRef.current?.goToFraction(b.locator && 'frac' in b.locator ? b.locator.frac : b.position)
      }
      contents={{
        label: 'Contents',
        count: toc.length,
        render: (close) => (
          <TocList
            rows={toc.map((t) => ({ label: t.label, depth: t.depth }))}
            current={curToc}
            onPick={(i) => {
              navRef.current?.goToHref(toc[i]!.href);
              close();
            }}
          />
        ),
      }}
      display={display}
    >
      {(api) => (
        <TextSurface api={api}>
          <FoliateSurface
            fileId={fileId}
            pageMode={state.pageMode}
            dir="ltr"
            fontKey={state.font}
            fontSize={state.fontSize}
            lineH={state.lineH}
            themeKey={themeKey}
            resumeFraction={resumeFraction}
            onRelocate={onRelocate}
            onLocation={setLocation}
            onToc={setToc}
            onTocItem={setTocHref}
            navRef={navRef}
            onTap={(a) => {
              if (a === 'next') void next();
              else if (a === 'prev') navRef.current?.prev();
              else api.toggleChrome();
            }}
          />
        </TextSurface>
      )}
    </ReaderShell>
  );
}

/* ---------- EPUB (iframe per spine item) ---------- */

function EpubBranch({ manifest, compact: _compact, onBack, onFinished, handoff }: BranchProps) {
  const fileId = fileIdOf(manifest);
  const spine: SpineItem[] = useMemo(() => manifest.spine ?? [], [manifest.spine]);
  const spineCount = Math.max(1, spine.length);
  const { position, commit, restartedFromFinish, saveState } = useProgress(manifest);
  const { state } = useTextSettings();
  const { font, fontSize, lineH, pageMode } = state;
  const theme = useReaderTheme();
  // Changes whenever resolved `--reader-*` values could change, so the iframe
  // re-injects the parent-resolved colours.
  const themeKey = `${theme.themeKey}:${theme.auto}:${theme.brightness}:${theme.warmth}`;
  const toc = useMemo(() => navigableToc(manifest), [manifest]);

  // `pageInItem` is an integer page index (paged mode, mobile); scroll mode
  // keeps its 0..1 offset in `scrollFrac`. Seeds once per mount.
  const [seed] = useState(() => {
    const loc = manifest.progress.locator;
    return loc && 'spineIdx' in loc
      ? epubSeedFromLocator(loc, spineCount)
      : { spineIdx: 0, page: 0, scrollFrac: 0 };
  });
  const scrolled = pageMode === 'scroll';

  const [spineIdx, setSpineIdx] = useState(seed.spineIdx);
  const [pageInItem, setPageInItem] = useState(seed.page);
  const [pagesInItem, setPagesInItem] = useState(1);
  // A page to land on once the item's page count is measured (the resumed
  // place, or a bookmark / Contents jump); cleared by a manual turn.
  const pendingPageRef = useRef<EpubPendingLanding | null>(
    seed.page > 0 ? { page: seed.page, kind: 'resume' } : null,
  );
  // Scroll mode: the 0..1 offset within the spine item.
  const [scrollFrac, setScrollFrac] = useState(seed.scrollFrac);
  // Scroll mode seeds the iframe's offset at mount; a jump bumps the nonce to
  // remount it at the new offset.
  const [scrollSeed, setScrollSeed] = useState(seed.scrollFrac);
  const [jumpNonce, setJumpNonce] = useState(0);
  const scrollNavRef = useRef<EpubScrollNav | null>(null);

  const item = spine[spineIdx] ?? spine[0] ?? { idx: 0, href: '' };
  const curToc = currentTocIndex(toc, spineIdx);
  const section = curToc >= 0 ? toc[curToc]!.label : undefined;

  const commitPaged = useCallback(
    (sIdx: number, page: number, pCount: number) => {
      commit(spineToPosition(sIdx, page, pCount, spineCount), {
        spineIdx: sIdx,
        pageInItem: page,
      });
    },
    [commit, spineCount],
  );

  const commitScroll = useCallback(
    (sIdx: number, frac: number) => {
      // The page index is unknown in scroll mode: 0 keeps other readers safe.
      commit(spineToPosition(sIdx, frac, 1, spineCount), {
        spineIdx: sIdx,
        pageInItem: 0,
        scrollFrac: frac,
      });
    },
    [commit, spineCount],
  );

  const jumpSpine = useCallback(
    (sIdx: number, at: { page?: number; scrollFrac?: number } = {}) => {
      const clamped = Math.min(spineCount - 1, Math.max(0, sIdx));
      const page = Math.max(0, Math.floor(at.page ?? 0));
      const frac = Math.max(0, Math.min(1, at.scrollFrac ?? 0));
      const sameItem = clamped === spineIdx;
      setSpineIdx(clamped);
      setScrollSeed(frac);
      setScrollFrac(frac);
      setJumpNonce((n) => n + 1);
      if (scrolled) {
        pendingPageRef.current = null;
        setPageInItem(0);
        commitScroll(clamped, frac);
      } else if (sameItem) {
        // Same item: its page count is already known.
        const p = Math.min(page, pagesInItem - 1);
        pendingPageRef.current = null;
        setPageInItem(p);
        commitPaged(clamped, p, pagesInItem);
      } else {
        // A new item: land on `page` once its pages are measured.
        pendingPageRef.current = page > 0 ? { page, kind: 'jump' } : null;
        setPageInItem(page);
        commitPaged(clamped, 0, 1);
      }
    },
    [spineCount, spineIdx, scrolled, pagesInItem, commitPaged, commitScroll],
  );

  const finish = useCallback(() => {
    commit(
      1,
      scrolled
        ? { spineIdx: spineCount - 1, pageInItem: 0, scrollFrac: 1 }
        : { spineIdx: spineCount - 1, pageInItem: Math.max(0, pagesInItem - 1) },
    );
    onFinished?.();
  }, [commit, scrolled, spineCount, pagesInItem, onFinished]);

  const goNext = useCallback(() => {
    if (scrolled) {
      // Scroll a screen; only at the bottom of the item move on (or finish).
      const turned = scrollNavRef.current?.page(1) ?? 'pending';
      if (turned !== 'edge') return;
    } else if (pageInItem < pagesInItem - 1) {
      const np = pageInItem + 1;
      pendingPageRef.current = null;
      setPageInItem(np);
      commitPaged(spineIdx, np, pagesInItem);
      return;
    }
    if (spineIdx < spineCount - 1) jumpSpine(spineIdx + 1);
    else finish();
  }, [scrolled, pageInItem, pagesInItem, spineIdx, spineCount, commitPaged, jumpSpine, finish]);

  const goPrev = useCallback(() => {
    if (scrolled) {
      const turned = scrollNavRef.current?.page(-1) ?? 'pending';
      if (turned !== 'edge') return;
      // Reading backwards: land at the end of the previous item.
      if (spineIdx > 0) jumpSpine(spineIdx - 1, { scrollFrac: 1 });
      return;
    }
    if (pageInItem > 0) {
      const np = pageInItem - 1;
      pendingPageRef.current = null;
      setPageInItem(np);
      commitPaged(spineIdx, np, pagesInItem);
    } else if (spineIdx > 0) {
      jumpSpine(spineIdx - 1);
    }
  }, [scrolled, pageInItem, pagesInItem, spineIdx, commitPaged, jumpSpine]);

  useTurnKeys((d) => (d === 'next' ? goNext() : goPrev()));

  const onPageCount = useCallback(
    (count: number) => {
      setPagesInItem(count);
      if (scrolled) return;
      const pending = pendingPageRef.current;
      if (pending !== null) {
        // Land on the resumed / jumped-to page. Keep waiting while a
        // provisional measure (fonts still loading) is shorter than the
        // target; only an exact jump landing is recorded (a resume must not
        // overwrite the saved place before the reader moves).
        const land = landEpubPending(pending, count);
        if (land.done) pendingPageRef.current = null;
        setPageInItem(land.page);
        if (land.commit) commitPaged(spineIdx, land.page, count);
      } else {
        setPageInItem((p) => Math.min(p, count - 1));
      }
    },
    [scrolled, spineIdx, commitPaged],
  );

  const pct = Math.round(position * 100);
  const sectionAt = (p: number): string | undefined => {
    const t = currentTocIndex(toc, Math.min(spineCount - 1, Math.floor(p * spineCount)));
    return t >= 0 ? toc[t]!.label : undefined;
  };
  const display = useTextDisplay({ pageModeSupported: true, fontSupported: true });

  const draft: BookmarkDraft = {
    position,
    locator: scrolled ? { spineIdx, pageInItem: 0, scrollFrac } : { spineIdx, pageInItem },
    label: section ? `${section} · ${pct}%` : `${pct}%`,
    excerpt: null,
  };
  const matches = scrolled ? matchesNear(position, 0.005) : matchesSpinePage(spineIdx, pageInItem);

  return (
    <ReaderShell
      manifest={manifest}
      kind="text"
      onBack={onBack}
      position={position}
      save={saveState}
      sub={section ?? manifest.author ?? ''}
      restartedFromFinish={restartedFromFinish}
      handoff={handoff}
      rail={
        <ProgressRail
          position={position}
          ticks={toc.filter((t) => t.depth === 0).map((t) => t.target / spineCount)}
          left={section ?? `Section ${spineIdx + 1} of ${spineCount}`}
          right={`${pct}%`}
          onScrub={(p) => jumpSpine(Math.floor(p * spineCount))}
          bubble={(p) => (
            <ScrubBubble location={`${Math.round(p * 100)}%`} context={sectionAt(p)} />
          )}
        />
      }
      bookmark={{ draft, matches }}
      onGoBookmark={(b: ReaderBookmark) => {
        if (b.locator && 'spineIdx' in b.locator) {
          const at = epubSeedFromLocator(b.locator, spineCount);
          jumpSpine(at.spineIdx, { page: at.page, scrollFrac: at.scrollFrac });
        } else jumpSpine(Math.floor(b.position * spineCount));
      }}
      contents={{
        label: 'Contents',
        count: toc.length,
        render: (close) => (
          <TocList
            rows={toc.map((t) => ({
              label: t.label,
              depth: t.depth,
              meta: `${Math.round((t.target / spineCount) * 100)}%`,
            }))}
            current={curToc}
            onPick={(i) => {
              jumpSpine(toc[i]!.target);
              close();
            }}
          />
        ),
      }}
      display={display}
    >
      {(api) => (
        <TextSurface api={api}>
          <EpubIframe
            key={pageMode === 'scroll' ? `${item.href}:${jumpNonce}` : item.href}
            fileId={fileId}
            opfDir={manifest.opfDir}
            item={item}
            pageMode={pageMode}
            fontKey={font}
            fontSize={fontSize}
            lineH={lineH}
            page={pageInItem}
            themeKey={themeKey}
            onPageCount={onPageCount}
            // Scroll mode keeps the 0..1 offset in the locator's scrollFrac.
            onScrollPos={(p) => {
              setScrollFrac(p);
              commitScroll(spineIdx, p);
            }}
            scrollSeed={pageMode === 'scroll' ? scrollSeed : 0}
            scrollNavRef={scrollNavRef}
            onTap={(a) => {
              if (a === 'next') goNext();
              else if (a === 'prev') goPrev();
              else api.toggleChrome();
            }}
          />
        </TextSurface>
      )}
    </ReaderShell>
  );
}

/**
 * The text reader. Dispatches on `manifest.format`: `epub` renders a sandboxed
 * iframe per spine item (locator `{ spineIdx, pageInItem }`), `pdf` rasterizes
 * pages with pdf.js (locator `{ page }`), `mobi` / `azw3` render with
 * foliate-js (locator `{ frac }`). All share the reader chrome, the Contents
 * tab (the book's own table of contents) and server-side bookmarks.
 */
export function TextReader({
  manifest,
  compact = false,
  onBack,
  onFinished,
  handoff,
}: TextReaderProps) {
  const [textSettings, setTextSettings] = useState<TextSettingsState>({
    ...DEFAULT_TEXT,
    fontSize: compact ? 18 : 19,
  });

  // Hydrate persisted text settings once, after mount (SSR markup safety).
  useEffect(() => {
    const stored = loadReaderSettings('text');
    setTextSettings((s) => ({
      font: stored.font ?? s.font,
      fontSize: stored.fontSize ?? s.fontSize,
      lineH: stored.lineH ?? s.lineH,
      pageMode: stored.pageMode ?? s.pageMode,
      fit: stored.fit ?? s.fit,
    }));
  }, []);

  const settingsCtx = useMemo(
    () => ({
      state: textSettings,
      set: (patch: Partial<TextSettingsState>) => {
        setTextSettings((s) => ({ ...s, ...patch }));
        saveReaderSettings('text', patch);
      },
    }),
    [textSettings],
  );

  const isPdf = manifest.format === 'pdf';
  const isFoliate = manifest.format === 'mobi' || manifest.format === 'azw3';

  // Reading-stats heartbeat: "active" = mounted + page visible.
  useReadingHeartbeat({ isActive: usePageVisible(), readableKey: manifest.readableKey });

  const props: BranchProps = { manifest, compact, onBack, onFinished, handoff };
  return (
    <ReaderRoot
      initialTheme="paper"
      initialAuto={false}
      persistKind="text"
      dataTestId="reader-text"
      style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}
    >
      <TextSettingsContext.Provider value={settingsCtx}>
        {isPdf ? (
          <PdfBranch {...props} />
        ) : isFoliate ? (
          <FoliateBranch {...props} />
        ) : (
          <EpubBranch {...props} />
        )}
      </TextSettingsContext.Provider>
    </ReaderRoot>
  );
}
