import { useCallback, useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import type { ReaderBookmark, ReaderManifest } from '@/api/schemas';
import type { SyncState } from '@/api/hooks/useReadingProgress';
import { fonts } from '@/theme/typography';
import { useReaderTheme } from './ReaderThemeContext';
import { ReaderChrome } from './ReaderChrome';
import { ProgressRail } from './ProgressRail';
import { DisplaySheet, type TextFlow } from './DisplaySheet';
import { ContentsSheet, type ContentsRow } from './ContentsSheet';
import { LightOverlay } from './LightOverlay';
import { EpubWebView } from './EpubWebView';
import { MobiWebView, type FoliateLocation, type FoliateTocEntry } from './MobiWebView';
import { PdfReader } from './PdfReader';
import { spineToPosition } from './lib/position';
import { epubLocator, epubSeed } from './lib/loc';
import { currentTocIndex, navigableToc } from './lib/toc';
import { matchesNear, matchesSpinePage } from './lib/bookmarks';
import {
  LINE_HEIGHT_MAX,
  LINE_HEIGHT_MIN,
  loadReaderSettings,
  saveReaderSettings,
} from './lib/reader-settings';
import type { ReaderTextFont } from './lib/reader-font';
import { useReadingHeartbeat } from '@/api/hooks/useReadingHeartbeat';
import { useLayout } from '@/responsive/useLayout';
import { readerTitle, useReaderCommon } from './useReaderCommon';

export interface TextReaderProps {
  manifest: ReaderManifest;
  /** Leave the reader (the top bar's back button). */
  onBack: () => void;
  /** The reader moved past the end of the book; progress 1 is committed. */
  onFinished?: (() => void) | undefined;
}

/** Base body size the font scale multiplies (px). */
const BASE_FONT_PX = 17;
const MIN_FONT_PX = Math.ceil(BASE_FONT_PX * 0.8);
const MAX_FONT_PX = Math.floor(BASE_FONT_PX * 1.6);

/**
 * The text reader surface (mock "Novel / ebook"). Branches on `manifest.format`:
 *  - `pdf` → the native `PdfReader` (own chrome, contents from the PDF outline).
 *  - `mobi`/`azw3` → foliate-js in a WebView, addressed by a 0..1 fraction.
 *  - everything else (EPUB) → the paginated spine WebView.
 *
 * The book's own fonts are kept by default (Book). Serif, Sans (Geist), Mono
 * (Geist Mono) and Dyslexic (OpenDyslexic) are the same list as the web
 * reader. Font, size, line spacing and page flow are adjustable and persisted
 * per device.
 */
export function TextReader({ manifest, onBack, onFinished }: TextReaderProps) {
  if (manifest.format === 'pdf') {
    return <PdfReader manifest={manifest} onBack={onBack} onFinished={onFinished} />;
  }
  if (manifest.format === 'mobi' || manifest.format === 'azw3') {
    return <MobiTextReader manifest={manifest} onBack={onBack} onFinished={onFinished} />;
  }
  return <EpubTextReader manifest={manifest} onBack={onBack} onFinished={onFinished} />;
}

/** Hydrate + persist the shared text-display settings. */
function useTextDisplaySettings() {
  const [fontScale, setFontScaleState] = useState(1);
  const [scrollMode, setScrollMode] = useState(false);
  const [lineHeight, setLineHeightState] = useState(1.6);
  const [twoColumnsPref, setTwoColumnsPref] = useState(true);
  const [textFont, setTextFontState] = useState<ReaderTextFont>('book');
  // Tablets and unfolded screens set the page in two columns when the window is
  // wide (the design's landscape spread), one column in portrait.
  const { isTablet, twoPane } = useLayout();
  const columns: 1 | 2 | undefined = isTablet ? (twoPane && twoColumnsPref ? 2 : 1) : undefined;

  useEffect(() => {
    let cancelled = false;
    void loadReaderSettings('text').then((s) => {
      if (cancelled) return;
      if (s.fontScale !== undefined) setFontScaleState(s.fontScale);
      if (s.scrollMode !== undefined) setScrollMode(s.scrollMode);
      if (s.lineHeight !== undefined) setLineHeightState(s.lineHeight);
      if (s.twoColumns !== undefined) setTwoColumnsPref(s.twoColumns);
      if (s.textFont !== undefined) setTextFontState(s.textFont);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const setFontPx = useCallback((px: number) => {
    const scale = Math.min(1.6, Math.max(0.8, px / BASE_FONT_PX));
    setFontScaleState(scale);
    saveReaderSettings('text', { fontScale: scale });
  }, []);
  const setFlow = useCallback((v: TextFlow) => {
    setScrollMode(v === 'scroll');
    saveReaderSettings('text', { scrollMode: v === 'scroll' });
  }, []);
  const setLineHeight = useCallback((v: number) => {
    const clamped = Math.min(LINE_HEIGHT_MAX, Math.max(LINE_HEIGHT_MIN, v));
    setLineHeightState(clamped);
    saveReaderSettings('text', { lineHeight: clamped });
  }, []);

  const setTextFont = useCallback((v: ReaderTextFont) => {
    setTextFontState(v);
    saveReaderSettings('text', { textFont: v });
  }, []);

  const setTwoColumns = useCallback((v: boolean) => {
    setTwoColumnsPref(v);
    saveReaderSettings('text', { twoColumns: v });
  }, []);

  const fontPx = Math.round(BASE_FONT_PX * fontScale);
  return {
    fontScale,
    scrollMode,
    lineHeight,
    columns,
    textFont,
    displayOptions: {
      fontPx,
      setFontPx,
      minPx: MIN_FONT_PX,
      maxPx: MAX_FONT_PX,
      lineHeight,
      setLineHeight,
      flow: (scrollMode ? 'scroll' : 'pages') as TextFlow,
      setFlow,
      font: textFont,
      setFont: setTextFont,
      ...(isTablet ? { twoColumns: { on: twoColumnsPref, setOn: setTwoColumns } } : {}),
    },
  };
}

/** The percent shown in the middle of the bottom bar for text. */
function PercentLabel({ position, columns }: { position: number; columns?: 1 | 2 | undefined }) {
  const { palette } = useReaderTheme();
  if (columns !== undefined) {
    return (
      <Text
        testID="reader-percent"
        style={{ fontFamily: fonts.mono.regular, fontSize: 12.5, color: palette.inkSoft }}
      >
        {columns === 2 ? 'Two columns' : 'One column'}
      </Text>
    );
  }
  return (
    <Text
      testID="reader-percent"
      style={{ fontFamily: fonts.mono.regular, fontSize: 12, color: palette.inkSoft }}
    >
      {Math.round(position * 100)}%
    </Text>
  );
}

/**
 * The MOBI / AZW3 branch: foliate-js inside the shared chrome. Position is
 * foliate's 0..1 fraction; the rail shows its Kindle-style location. Contents
 * come from foliate's `book.toc` (href addressed); Next at the end finishes.
 */
function MobiTextReader({ manifest, onBack, onFinished }: TextReaderProps) {
  const { palette } = useReaderTheme();
  useReadingHeartbeat({ isActive: true, readableKey: manifest.readableKey });
  const [sync, setSync] = useState<SyncState>('saved');
  const ui = useReaderCommon(manifest, sync);
  const { fontScale, scrollMode, lineHeight, columns, textFont, displayOptions } =
    useTextDisplaySettings();

  const seedFraction = (() => {
    const loc = manifest.progress?.locator;
    if (loc && 'frac' in loc) return Math.min(1, Math.max(0, loc.frac));
    return Math.min(1, Math.max(0, manifest.progress?.position ?? 0));
  })();
  const [fraction, setFraction] = useState(seedFraction);
  const [location, setLocation] = useState<FoliateLocation | null>(null);
  const [tocItems, setTocItems] = useState<FoliateTocEntry[]>([]);
  const [tocHref, setTocHref] = useState<string | null>(null);
  const [requestedFraction, setRequestedFraction] = useState<number | null>(null);
  const [requestedHref, setRequestedHref] = useState<string | null>(null);

  const currentTocIdx = tocHref ? tocItems.findIndex((e) => e.href === tocHref) : -1;
  const chapterLabel = currentTocIdx >= 0 ? tocItems[currentTocIdx]?.label : undefined;
  const rows: ContentsRow[] = tocItems.map((e, i) => ({
    label: e.label,
    depth: e.depth,
    state: i === currentTocIdx ? 'current' : i < currentTocIdx ? 'past' : 'future',
  }));

  const railLeft =
    chapterLabel ??
    (location && location.total > 0
      ? `${location.current + 1} / ${location.total}`
      : `${Math.round(fraction * 100)}%`);

  const matcher = matchesNear(fraction, 0.002);
  const toggleBookmark = () =>
    ui.toggleBookmark(matcher, () => ({
      position: fraction,
      locator: { frac: fraction },
      label:
        location && location.total > 0
          ? `Location ${location.current + 1} · ${Math.round(fraction * 100)}%`
          : `${Math.round(fraction * 100)}%`,
      excerpt: chapterLabel ?? null,
    }));
  const seek = (f: number) => {
    const clamped = Math.min(1, Math.max(0, f));
    setFraction(clamped);
    setRequestedFraction(clamped);
  };

  return (
    <View testID="reader-text" style={{ flex: 1, backgroundColor: palette.page }}>
      <MobiWebView
        manifest={manifest}
        scrollMode={scrollMode}
        fontScale={fontScale}
        lineHeight={lineHeight}
        font={textFont}
        columns={columns}
        onToggleChrome={ui.toggleChrome}
        onFractionChange={(f) => {
          setFraction(f);
          setRequestedFraction(null);
          setRequestedHref(null);
        }}
        onLocationChange={setLocation}
        onToc={setTocItems}
        onTocHref={setTocHref}
        onFinished={onFinished}
        onSyncState={setSync}
        requestedFraction={requestedFraction}
        requestedHref={requestedHref}
      />
      <LightOverlay />
      <ReaderChrome
        show={ui.chrome}
        title={readerTitle(manifest)}
        subtitle={chapterLabel ?? manifest.author ?? undefined}
        save={ui.save}
        onSaveInfo={ui.onSaveInfo}
        onBack={onBack}
        onContents={() => ui.setSheet('contents')}
        bookmarked={ui.bookmarks.some(matcher)}
        onBookmark={toggleBookmark}
        onDisplay={() => ui.setSheet('display')}
        center={<PercentLabel position={fraction} columns={scrollMode ? undefined : columns} />}
        rail={
          <ProgressRail
            position={fraction}
            leftLabel={railLeft}
            rightLabel={`${Math.round(fraction * 100)}%`}
            onScrub={seek}
          />
        }
      />
      <ContentsSheet
        open={ui.sheet === 'contents'}
        onClose={() => ui.setSheet(null)}
        title={manifest.title}
        chaptersLabel="Contents"
        variant="text"
        rows={rows}
        onJump={(i) => {
          const href = tocItems[i]?.href;
          if (href != null) setRequestedHref(href);
          ui.setSheet(null);
        }}
        bookmarks={ui.bookmarks}
        onJumpBookmark={(b: ReaderBookmark) => {
          seek(b.locator && 'frac' in b.locator ? b.locator.frac : b.position);
          ui.setSheet(null);
        }}
        onDeleteBookmark={ui.deleteBookmark}
      />
      <DisplaySheet
        open={ui.sheet === 'display'}
        onClose={() => ui.setSheet(null)}
        textOptions={displayOptions}
      />
      {ui.toast.node}
    </View>
  );
}

/** The EPUB branch: the paginated spine WebView inside the shared chrome. */
function EpubTextReader({ manifest, onBack, onFinished }: TextReaderProps) {
  const { palette } = useReaderTheme();
  useReadingHeartbeat({ isActive: true, readableKey: manifest.readableKey });
  const [sync, setSync] = useState<SyncState>('saved');
  const ui = useReaderCommon(manifest, sync);
  const { fontScale, scrollMode, lineHeight, columns, textFont, displayOptions } =
    useTextDisplaySettings();

  const spineCount = Math.max(1, manifest.spine?.length ?? 1);
  // The rail label starts at the resumed chapter, not chapter 1.
  const seed = epubSeed(manifest.progress.locator, manifest.progress.position, spineCount);
  const [spineIdx, setSpineIdx] = useState(seed.spineIdx);
  const [pageInItem, setPageInItem] = useState(seed.pageInItem);
  const [pagesInItem, setPagesInItem] = useState(1);
  const [request, setRequest] = useState<{ spineIdx: number; page: number } | null>(null);

  const position = spineToPosition(spineIdx, pageInItem, pagesInItem, spineCount);
  const toc = useMemo(() => navigableToc(manifest), [manifest]);
  const tocIdx = currentTocIndex(toc, spineIdx);
  const chapterLabel = tocIdx >= 0 ? toc[tocIdx]?.label : undefined;
  const rows: ContentsRow[] = toc.map((e, i) => ({
    label: e.label,
    depth: e.depth,
    detail: `${Math.round((e.target / spineCount) * 100)}%`,
    state: i === tocIdx ? 'current' : i < tocIdx ? 'past' : 'future',
  }));
  const ticks = toc.filter((e) => e.depth === 0).map((e) => e.target / spineCount);

  const jump = (target: number, page = 0) => {
    const clamped = Math.min(Math.max(0, target), spineCount - 1);
    setSpineIdx(clamped);
    setRequest({ spineIdx: clamped, page });
  };

  const onPageChange = useCallback((p: number, count: number) => {
    setPageInItem(p);
    setPagesInItem(count);
  }, []);

  const matcher = matchesSpinePage(spineIdx, pageInItem);
  const pct = Math.round(position * 100);
  const toggleBookmark = () =>
    ui.toggleBookmark(matcher, () => ({
      position,
      locator: epubLocator(spineIdx, pageInItem),
      label: `${chapterLabel ?? `Chapter ${spineIdx + 1}`} · ${pct}%`,
      excerpt: chapterLabel ?? null,
    }));

  return (
    <View testID="reader-text" style={{ flex: 1, backgroundColor: palette.page }}>
      <EpubWebView
        manifest={manifest}
        scrollMode={scrollMode}
        fontScale={fontScale}
        lineHeight={lineHeight}
        font={textFont}
        columns={columns}
        onToggleChrome={ui.toggleChrome}
        onSpineChange={(idx) => {
          setSpineIdx(idx);
          setRequest(null);
        }}
        onPageChange={onPageChange}
        requestedSpineIdx={request?.spineIdx ?? null}
        requestedPage={request?.page ?? 0}
        onFinished={onFinished}
        onSyncState={setSync}
      />
      <LightOverlay />
      <ReaderChrome
        show={ui.chrome}
        title={readerTitle(manifest)}
        subtitle={chapterLabel ?? `Chapter ${spineIdx + 1} of ${spineCount}`}
        save={ui.save}
        onSaveInfo={ui.onSaveInfo}
        onBack={onBack}
        onContents={() => ui.setSheet('contents')}
        bookmarked={ui.bookmarks.some(matcher)}
        onBookmark={toggleBookmark}
        onDisplay={() => ui.setSheet('display')}
        center={<PercentLabel position={position} columns={scrollMode ? undefined : columns} />}
        rail={
          <ProgressRail
            position={position}
            ticks={ticks}
            leftLabel={chapterLabel ?? `Chapter ${spineIdx + 1} of ${spineCount}`}
            rightLabel={`${pct}%`}
            onScrub={(p) => jump(Math.min(spineCount - 1, Math.floor(p * spineCount)))}
          />
        }
      />
      <ContentsSheet
        open={ui.sheet === 'contents'}
        onClose={() => ui.setSheet(null)}
        title={manifest.title}
        chaptersLabel="Contents"
        variant="text"
        rows={rows}
        onJump={(i) => {
          jump(toc[i]?.target ?? 0);
          ui.setSheet(null);
        }}
        bookmarks={ui.bookmarks}
        onJumpBookmark={(b: ReaderBookmark) => {
          const s = epubSeed(b.locator, b.position, spineCount);
          jump(s.spineIdx, s.pageInItem);
          ui.setSheet(null);
        }}
        onDeleteBookmark={ui.deleteBookmark}
      />
      <DisplaySheet
        open={ui.sheet === 'display'}
        onClose={() => ui.setSheet(null)}
        textOptions={displayOptions}
      />
      {ui.toast.node}
    </View>
  );
}
