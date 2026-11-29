import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  View,
  Text,
  Pressable,
  ScrollView,
  Dimensions,
  useWindowDimensions,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type ViewToken,
} from 'react-native';
import FastImage, { type FastImageProps } from 'react-native-fast-image';
import { FlashList } from '@shopify/flash-list';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, runOnJS } from 'react-native-reanimated';
import { ImageOff } from 'lucide-react-native';
import { useAuth } from '@/auth/AuthContext';
import { useOfflineSource, toFileUri } from '@/state/readerDownloadsStore';
import { resolveOffline } from './lib/offline-download';
import { useReadingProgress } from '@/api/hooks/useReadingProgress';
import { useReadingHeartbeat } from '@/api/hooks/useReadingHeartbeat';
import { parseReadableKey, type ReaderBookmark, type ReaderManifest } from '@/api/schemas';
import { fonts, text } from '@/theme/typography';
import { TRANSPARENT } from '@/theme/color';
import { useReaderTheme } from './ReaderThemeContext';
import { ModeChip, ReaderChrome } from './ReaderChrome';
import { ProgressRail } from './ProgressRail';
import {
  DisplaySheet,
  type ComicsLayout,
  type PagesPerScreen,
  type ReaderFit,
} from './DisplaySheet';
import { useLayout } from '@/responsive/useLayout';
import { useFoldPosture } from '@/responsive/useFoldPosture';
import { ContentsSheet, type ContentsRow } from './ContentsSheet';
import { LightOverlay } from './LightOverlay';
import { CoachMarks, ShowControlsHint, useCoachMarks } from './CoachMarks';
import { readerTitle, useReaderCommon } from './useReaderCommon';
import { pageToPosition, positionToPage } from './lib/position';
import {
  tapAction,
  spreadPairs,
  pairIndexOf,
  spreadSlotJustify,
  spreadOnScreen,
  loneSpreadHalf,
} from './lib/comics-nav';
import { matchesPages } from './lib/bookmarks';
import { ZOOM_MIN, clampZoom, toggleZoom } from './lib/zoom';
import { loadReaderSettings, saveReaderSettings } from './lib/reader-settings';

/** A FastImage source for a page: a bearer-authed network URL, or a local file. */
type PageSource = { uri: string; headers?: Record<string, string> };

/** Append a retry nonce to a network URL so FastImage re-requests it. */
function withNonce(s: PageSource, nonce: number): PageSource {
  return nonce > 0 && /^https?:/i.test(s.uri)
    ? { ...s, uri: `${s.uri}${s.uri.includes('?') ? '&' : '?'}__retry=${nonce}` }
    : s;
}

/**
 * A page image that self-heals: if its primary source fails to load (e.g. a
 * stale offline `file://` path whose file was deleted out from under the
 * persisted download entry), it falls back to the network source. Reports
 * 'ok' / 'error' and its decoded aspect ratio.
 */
function PageImage({
  source,
  fallback,
  testID,
  style,
  retryNonce = 0,
  onStatus,
  onAspect,
}: {
  source: PageSource;
  fallback?: PageSource | undefined;
  testID: string;
  style: FastImageProps['style'];
  retryNonce?: number | undefined;
  onStatus?: ((status: 'ok' | 'error') => void) | undefined;
  onAspect?: ((ratio: number) => void) | undefined;
}) {
  const [errored, setErrored] = useState(false);
  useEffect(() => setErrored(false), [source.uri]);
  const active = withNonce(errored && fallback ? fallback : source, retryNonce);
  return (
    <FastImage
      testID={testID}
      source={active}
      resizeMode={FastImage.resizeMode.contain}
      style={style}
      onLoad={(e) => {
        const { width, height } = e?.nativeEvent ?? { width: 0, height: 0 };
        if (width > 0 && height > 0) onAspect?.(width / height);
        onStatus?.('ok');
      }}
      onError={() => {
        if (fallback && !errored) setErrored(true);
        else onStatus?.('error');
      }}
    />
  );
}

/** A page that failed to load, in place (mock "Page fails"), with Retry. */
function PageFailed({ page, onRetry }: { page: number; onRetry: () => void }) {
  const { palette } = useReaderTheme();
  return (
    <View
      testID="reader-page-failed"
      style={{
        position: 'absolute',
        top: 0,
        bottom: 0,
        left: 0,
        right: 0,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: palette.page,
      }}
    >
      {/* Kept for older flows / docs: the failed state used to be a full-screen
          "waiting for server" overlay. */}
      <View testID="reader-server-down" style={{ alignItems: 'center' }}>
        <ImageOff size={28} color={palette.inkSoft} />
        <Text style={[text.body, { marginTop: 8, color: palette.inkSoft }]}>
          Page {page} didn’t load
        </Text>
        <Text style={[text.monoSm, { marginTop: 4, color: palette.faint }]}>
          Trying again every 15 seconds
        </Text>
        <Pressable
          testID="reader-page-retry"
          accessibilityRole="button"
          onPress={onRetry}
          style={{
            marginTop: 12,
            height: 40,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: palette.line2,
            paddingHorizontal: 16,
            justifyContent: 'center',
          }}
        >
          <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14, color: palette.ink }}>
            Retry
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

/**
 * A pinch-to-zoom + pan + double-tap page. Pinch scales 1..3; once zoomed, a
 * one-finger pan moves the page and double-tap toggles 1x / 2x. While zoomed
 * the caller suppresses tap-zone paging via `onZoomChange`. The pure
 * clamp/toggle math lives in `lib/zoom.ts` and is unit-tested.
 */
function ZoomablePage({
  source,
  fallbackSource,
  onZoomChange,
  retryNonce,
  onStatus,
  fitWidth,
}: {
  source: PageSource;
  fallbackSource?: PageSource | undefined;
  onZoomChange: (zoomed: boolean) => void;
  retryNonce?: number;
  onStatus?: ((status: 'ok' | 'error') => void) | undefined;
  /** Fit width: the stage width (px) the page fills at its own aspect ratio. */
  fitWidth?: number | undefined;
}) {
  const [ratio, setRatio] = useState<number | null>(null);
  const scale = useSharedValue(ZOOM_MIN);
  const startScale = useSharedValue(ZOOM_MIN);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);

  const report = useCallback((z: number) => onZoomChange(z > ZOOM_MIN), [onZoomChange]);

  const pinch = Gesture.Pinch()
    .onStart(() => {
      startScale.value = scale.value;
    })
    .onUpdate((e) => {
      scale.value = clampZoom(startScale.value * e.scale);
    })
    .onEnd(() => {
      if (scale.value <= ZOOM_MIN) {
        scale.value = ZOOM_MIN;
        tx.value = 0;
        ty.value = 0;
      }
      runOnJS(report)(scale.value);
    });

  const pan = Gesture.Pan()
    .enabled(scale.value > ZOOM_MIN)
    .minPointers(1)
    .maxPointers(1)
    .onStart(() => {
      startX.value = tx.value;
      startY.value = ty.value;
    })
    .onUpdate((e) => {
      if (scale.value <= ZOOM_MIN) return;
      tx.value = startX.value + e.translationX;
      ty.value = startY.value + e.translationY;
    });

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd(() => {
      const nextScale = toggleZoom(scale.value);
      scale.value = nextScale;
      if (nextScale <= ZOOM_MIN) {
        tx.value = 0;
        ty.value = 0;
      }
      runOnJS(report)(nextScale);
    });

  const gesture = Gesture.Simultaneous(pinch, Gesture.Race(doubleTap, pan));

  // Animate ONLY the transform. Layout (flex/width) must be static: a string
  // like width:'100%' inside useAnimatedStyle segfaults reanimated's node
  // manager on device.
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: scale.value }],
  }));

  // Fit width: the fitted size (numeric, from the stage width and the decoded
  // aspect ratio) is scale 1; the caller's ScrollView scrolls a tall page.
  const fitted =
    fitWidth !== undefined
      ? { width: fitWidth, height: Math.round(fitWidth / (ratio ?? 2 / 3)) }
      : null;

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View style={[fitted ?? { flex: 1, width: '100%' }, animatedStyle]}>
        <PageImage
          testID="reader-comic-page"
          source={source}
          fallback={fallbackSource}
          retryNonce={retryNonce}
          onStatus={onStatus}
          onAspect={setRatio}
          style={fitted ?? { width: '100%', height: '100%' }}
        />
      </Animated.View>
    </GestureDetector>
  );
}

/**
 * One page of a two-page spread. Its slot is half the stage; the image is
 * sized from its decoded aspect ratio and aligned with `justify` so the two
 * pages meet at the gutter instead of floating in the middle of their slots.
 */
function SpreadPage({
  page,
  justify,
  source,
  fallback,
  retryNonce,
  onStatus,
  fitWidth,
}: {
  page: number;
  justify: 'flex-end' | 'flex-start' | 'center';
  source: PageSource;
  fallback?: PageSource | undefined;
  retryNonce: number;
  onStatus: (s: 'ok' | 'error') => void;
  /** Fit width: the slot width (px) the page fills at its own aspect ratio. */
  fitWidth?: number | undefined;
}) {
  const [ratio, setRatio] = useState<number | null>(null);
  if (fitWidth !== undefined) {
    return (
      <View
        testID={`reader-spread-slot-${page}`}
        style={{ flex: 1, flexDirection: 'row', justifyContent: justify }}
      >
        <PageImage
          testID={`reader-comic-page-${page}`}
          source={source}
          fallback={fallback}
          retryNonce={retryNonce}
          onStatus={onStatus}
          onAspect={setRatio}
          style={{ width: fitWidth, height: Math.round(fitWidth / (ratio ?? 2 / 3)) }}
        />
      </View>
    );
  }
  return (
    <View
      testID={`reader-spread-slot-${page}`}
      style={{
        flex: 1,
        height: '100%',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: justify,
      }}
    >
      <PageImage
        testID={`reader-comic-page-${page}`}
        source={source}
        fallback={fallback}
        retryNonce={retryNonce}
        onStatus={onStatus}
        onAspect={setRatio}
        style={{ height: '100%', maxWidth: '100%', aspectRatio: ratio ?? 2 / 3 }}
      />
    </View>
  );
}

/**
 * Fit width: the paged stage in a vertical ScrollView so a tall page scrolls
 * (vertical drags scroll; taps and horizontal swipes still turn pages). Fit
 * height renders the children as they are.
 */
function PageScroll({
  enabled,
  scrollEnabled = true,
  scrollRef,
  onContentSizeChange,
  children,
}: {
  enabled: boolean;
  scrollEnabled?: boolean;
  scrollRef: RefObject<ScrollView | null>;
  onContentSizeChange: () => void;
  children: ReactNode;
}) {
  if (!enabled) return <>{children}</>;
  return (
    <ScrollView
      testID="reader-fit-width-scroll"
      ref={scrollRef}
      style={{ flex: 1, alignSelf: 'stretch' }}
      contentContainerStyle={{ alignItems: 'center' }}
      scrollEnabled={scrollEnabled}
      showsVerticalScrollIndicator
      onContentSizeChange={onContentSizeChange}
    >
      {children}
    </ScrollView>
  );
}

/** Width:height ratio past which a device is "wide" enough for a two-up spread. */
const SPREAD_MIN_RATIO = 1;

export interface ComicsReaderProps {
  manifest: ReaderManifest;
  /** Leave the reader (the top bar's back button). */
  onBack: () => void;
  /** The reader moved past the last page; progress 1 has been committed. */
  onFinished?: (() => void) | undefined;
}

type Direction = 'ltr' | 'rtl';

/** Derive the libraryFileId a `page:file:<id>` readableKey addresses. */
function fileIdOf(readableKey: string): number {
  const parsed = parseReadableKey(readableKey);
  return parsed.kind === 'page' ? parsed.fileId : -1;
}

/**
 * The comics image reader (mock manga / comic + webtoon). Paged: tap zones
 * (32 / 36 / 32, RTL aware) and swipes turn pages, the middle toggles the
 * chrome, pinch / double-tap zoom on a single page; a wide (landscape) screen
 * shows two-page spreads, cover alone, pages meeting at the gutter. Scroll:
 * a vertical webtoon list with an end-of-volume button. Pages stream from
 * `/api/reader/comics/<fileId>/page/<n>` with the bearer header, or load from
 * the offline copy with a network fallback; a page that fails shows in place
 * with Retry and is retried every 15 s.
 *
 * Progress is committed as `{ page }`; moving past the last page commits 1 and
 * calls `onFinished`. Bookmarks match the pages on screen.
 */
export function ComicsReader({ manifest, onBack, onFinished }: ComicsReaderProps) {
  const { palette } = useReaderTheme();
  const { state } = useAuth();
  const token = state.status === 'authenticated' ? state.creds.token : '';
  const serverUrl = state.status === 'authenticated' ? state.creds.serverUrl : '';

  const fileId = useMemo(() => fileIdOf(manifest.readableKey), [manifest.readableKey]);
  const pageCount = Math.max(1, manifest.pageCount ?? 1);

  const { progress, commit, syncState } = useReadingProgress(
    manifest.readableKey,
    {
      seriesId: manifest.seriesId,
      volumeId: manifest.volumeId ?? null,
      contentType: manifest.contentType,
    },
    manifest.progress,
  );
  const ui = useReaderCommon(manifest, syncState);

  // Seed the starting page from the resume locator (a page number) or the position.
  const seedIdx = (() => {
    const loc = progress?.locator;
    if (loc && 'page' in loc) return Math.min(Math.max(0, Math.floor(loc.page)), pageCount - 1);
    return positionToPage(progress?.position ?? 0, pageCount);
  })();

  const [idx, setIdx] = useState(seedIdx);
  const [layout, setLayoutState] = useState<ComicsLayout>('paged');
  const [direction, setDirectionState] = useState<Direction>(
    manifest.contentType === 'manga' ? 'rtl' : 'ltr',
  );
  const [perScreen, setPerScreenState] = useState<PagesPerScreen>('auto');
  const [fit, setFitState] = useState<ReaderFit>('height');
  // The printed-volume layout: spreads start with the cover on its own.
  const [coverAlone, setCoverAloneState] = useState(true);

  // Hydrate the persisted layout + direction. Stored `single` and `spread`
  // both mean paged (spreads follow the screen shape); `webtoon` is scroll.
  useEffect(() => {
    let cancelled = false;
    void loadReaderSettings('comics').then((s) => {
      if (cancelled) return;
      if (s.spread !== undefined) setLayoutState(s.spread === 'webtoon' ? 'scroll' : 'paged');
      if (s.direction !== undefined) setDirectionState(s.direction);
      if (s.pages !== undefined) setPerScreenState(s.pages);
      if (s.fit !== undefined) setFitState(s.fit);
      if (s.coverAlone !== undefined) setCoverAloneState(s.coverAlone);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const setLayout = useCallback((v: ComicsLayout) => {
    setLayoutState(v);
    saveReaderSettings('comics', { spread: v === 'scroll' ? 'webtoon' : 'spread' });
  }, []);
  const setPerScreen = useCallback((v: PagesPerScreen) => {
    setPerScreenState(v);
    saveReaderSettings('comics', { pages: v });
  }, []);
  const setDirection = useCallback((v: Direction) => {
    setDirectionState(v);
    saveReaderSettings('comics', { direction: v });
  }, []);
  const setFit = useCallback((v: ReaderFit) => {
    setFitState(v);
    saveReaderSettings('comics', { fit: v });
  }, []);
  const setCoverAlone = useCallback((v: boolean) => {
    setCoverAloneState(v);
    saveReaderSettings('comics', { coverAlone: v });
  }, []);

  // True while the active page is pinch-zoomed in: suppresses tap-zone paging.
  const [zoomed, setZoomed] = useState(false);
  // Pages that failed to load (server unreachable); `retryNonce` cache-busts.
  const [failed, setFailed] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const onPageStatus = useCallback((s: 'ok' | 'error') => setFailed(s === 'error'), []);

  const coach = useCoachMarks();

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
    isActive: true,
    getUnitDelta: getPageUnitDelta,
    readableKey: manifest.readableKey,
  });

  const rtl = direction === 'rtl';
  const webtoon = layout === 'scroll';

  // Two-up spreads on a wide / landscape viewport; re-renders on rotation.
  // Tablets follow the layout (two-pane = spread) and add a Pages per screen
  // choice (Auto, Single, Spread).
  const { width: winW, height: winH } = useWindowDimensions();
  const layoutInfo = useLayout();
  // An unfolded foldable whose hinge hides part of the screen: the spread's
  // gutter is the hinge (needs the optional native fold source).
  const fold = useFoldPosture();
  const hingeGap = layoutInfo.splitAtFold ? fold.hingeGap : 0;
  const wide = layoutInfo.isTablet
    ? layoutInfo.twoPane
    : winW / Math.max(1, winH) >= SPREAD_MIN_RATIO;
  const spreadOn = layoutInfo.isTablet && perScreen !== 'auto' ? perScreen === 'double' : wide;
  const isDouble = !webtoon && spreadOn;
  // A changed pairing keeps the current page on screen: the pair is looked up
  // from the page index, which the toggle doesn't move.
  const pairs = useMemo(() => spreadPairs(pageCount, coverAlone), [pageCount, coverAlone]);
  const pairIdx = pairIndexOf(pairs, idx);
  const visiblePages = isDouble ? (pairs[pairIdx] ?? [idx]) : [idx];

  const offlinePaths = useOfflineSource(manifest.readableKey);

  // The bearer is read when a page's source is built: a token refresh (P-12)
  // must not reload the pages already on screen, and pages loaded after it
  // send the new token.
  const tokenRef = useRef(token);
  tokenRef.current = token;
  const networkSource = useCallback(
    (n: number): PageSource => ({
      uri: `${serverUrl}/api/reader/comics/${fileId}/page/${n}`,
      headers: { Authorization: `Bearer ${tokenRef.current}` },
    }),
    [serverUrl, fileId],
  );
  // The local `file://` copy when offline-downloaded, else the network route.
  const pageSource = useCallback(
    (n: number): PageSource => {
      const local = offlinePaths?.[n];
      if (local) return { uri: toFileUri(resolveOffline(local)) };
      return networkSource(n);
    },
    [offlinePaths, networkSource],
  );
  // Network fallback for a page whose offline file is missing.
  const pageFallback = useCallback(
    (n: number): PageSource | undefined => (offlinePaths?.[n] ? networkSource(n) : undefined),
    [offlinePaths, networkSource],
  );

  // Move to a clamped page index and debounce-commit the new position.
  const goIdx = useCallback(
    (n: number) => {
      const clamped = Math.min(Math.max(0, n), pageCount - 1);
      setIdx(clamped);
      commit(pageToPosition(clamped, pageCount), { page: clamped });
    },
    [commit, pageCount],
  );

  const finish = useCallback(() => {
    const last = pageCount - 1;
    setIdx(last);
    commit(1, { page: last });
    onFinished?.();
  }, [commit, pageCount, onFinished]);

  // Fit width: a forward turn shows the new page from its top, a back turn
  // from its bottom (like turning back in a printed book).
  const turnRef = useRef<'forward' | 'back'>('forward');
  const next = useCallback(() => {
    coach.dismiss();
    turnRef.current = 'forward';
    if (isDouble) {
      const nextPair = pairs[pairIdx + 1];
      if (!nextPair) finish();
      else goIdx(nextPair[0]!);
      return;
    }
    if (idx >= pageCount - 1) finish();
    else goIdx(idx + 1);
  }, [coach, isDouble, pairs, pairIdx, idx, pageCount, goIdx, finish]);

  const prev = useCallback(() => {
    coach.dismiss();
    turnRef.current = 'back';
    if (isDouble) {
      const prevPair = pairs[pairIdx - 1];
      if (prevPair) goIdx(prevPair[0]!);
      return;
    }
    goIdx(idx - 1);
  }, [coach, isDouble, pairs, pairIdx, idx, goIdx]);

  const onZoomChange = useCallback((z: boolean) => setZoomed(z), []);

  // Each new page gets a clean slate; while a page fails, retry every 15 s.
  useEffect(() => {
    setFailed(false);
  }, [idx]);
  useEffect(() => {
    if (!failed) return;
    const t = setInterval(() => setRetryNonce((n) => n + 1), 15_000);
    return () => clearInterval(t);
  }, [failed]);

  // Webtoon progress: persist the first visible page as the reader scrolls.
  // The list carries one extra item after the last page (the end-of-volume
  // footer); when the reader scrolls it into view the volume is finished.
  // FlashList needs referentially stable viewability callbacks, so the handler
  // reads the latest callbacks through a ref.
  const webtoonRef = useRef({ goIdx, finish, pageCount, dragged: false, done: false });
  webtoonRef.current = { ...webtoonRef.current, goIdx, finish, pageCount };
  const viewabilityConfig = useRef({ viewAreaCoveragePercentThreshold: 50 }).current;
  const onViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    const w = webtoonRef.current;
    const indices = viewableItems.map((v) => v.index).filter((i): i is number => i != null);
    if (indices.length === 0) return;
    if (indices.includes(w.pageCount) && w.dragged && !w.done) {
      w.done = true;
      w.finish();
      return;
    }
    const pages = indices.filter((i) => i < w.pageCount);
    if (pages.length > 0) w.goIdx(Math.min(...pages));
  }).current;

  // Tap zones + swipe, resolved on the same press so they cannot double-fire.
  const SWIPE_MIN_PX = 56;
  const overlayWidth = useRef(0);
  const pressStartXRef = useRef<number | null>(null);
  // The stage width (numeric, for fit width); the window width until measured.
  const [stageW, setStageW] = useState(winW);
  const onOverlayLayout = (e: LayoutChangeEvent) => {
    overlayWidth.current = e.nativeEvent.layout.width;
    const w = Math.round(e.nativeEvent.layout.width);
    if (w > 0) setStageW((prev) => (prev === w ? prev : w));
  };

  // Fit width scrolls a tall page vertically; each turn resets the scroll.
  const fitWidth = fit === 'width';
  const pageScrollRef = useRef<ScrollView>(null);
  const toBottomRef = useRef(false);
  const shownKey = isDouble ? `p${pairIdx}` : `i${idx}`;
  useEffect(() => {
    if (!fitWidth) return;
    if (turnRef.current === 'back') {
      toBottomRef.current = true;
      pageScrollRef.current?.scrollToEnd({ animated: false });
    } else {
      toBottomRef.current = false;
      pageScrollRef.current?.scrollTo({ y: 0, animated: false });
    }
  }, [shownKey, fitWidth]);
  const onPageContentSize = useCallback(() => {
    if (toBottomRef.current) pageScrollRef.current?.scrollToEnd({ animated: false });
  }, []);
  const onOverlayPressIn = useCallback((e: GestureResponderEvent) => {
    pressStartXRef.current = e.nativeEvent.locationX;
  }, []);
  const { toggleChrome } = ui;
  const onOverlayPress = useCallback(
    (e: GestureResponderEvent) => {
      if (zoomed) return;
      const w = overlayWidth.current;
      const x = e.nativeEvent.locationX;
      const startX = pressStartXRef.current;
      pressStartXRef.current = null;
      if (startX !== null && Math.abs(x - startX) >= SWIPE_MIN_PX) {
        const movedLeft = x < startX;
        const forward = rtl ? !movedLeft : movedLeft;
        if (forward) next();
        else prev();
        return;
      }
      if (w <= 0) {
        toggleChrome();
        return;
      }
      const action = tapAction(x / w, rtl);
      if (action === 'toggle') toggleChrome();
      else if (action === 'forward') next();
      else prev();
    },
    [rtl, next, prev, zoomed, toggleChrome],
  );

  const position = pageToPosition(idx, pageCount);
  const chapters = useMemo(
    () => (manifest.chapters ?? []).filter((c) => c.startPage !== undefined),
    [manifest.chapters],
  );
  const chapterIdx = (() => {
    let found = -1;
    chapters.forEach((c, i) => {
      if ((c.startPage ?? 0) <= idx) found = i;
    });
    return found;
  })();
  const chapter = chapterIdx >= 0 ? chapters[chapterIdx] : undefined;
  const ticks = chapters.map((c) => pageToPosition(c.startPage ?? 0, pageCount));
  const pagesLeft = pageCount - 1 - idx;

  const rows: ContentsRow[] = chapters.map((c, i) => ({
    label: c.title,
    detail: `p. ${(c.startPage ?? 0) + 1}`,
    state: i === chapterIdx ? 'current' : i < chapterIdx ? 'past' : 'future',
  }));

  const jumpTo = (n: number) => {
    goIdx(n);
    ui.setSheet(null);
  };

  // Page thumbnails: the current chapter's first pages, or (no chapters) the
  // pages around the current one.
  const thumbStart = chapter ? (chapter.startPage ?? 0) : Math.max(0, idx - 4);
  const thumbs = Array.from({ length: 8 }, (_, i) => thumbStart + i).filter((p) => p < pageCount);
  const thumbGrid = (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {thumbs.map((p) => (
        <Pressable
          key={p}
          testID={`reader-thumb-${p}`}
          accessibilityRole="button"
          accessibilityLabel={`Page ${p + 1}`}
          onPress={() => jumpTo(p)}
          style={{
            width: '22.5%',
            aspectRatio: 2 / 3,
            borderRadius: 6,
            overflow: 'hidden',
            borderWidth: 2,
            borderColor: p === idx ? palette.accent : TRANSPARENT,
            backgroundColor: palette.backdrop,
          }}
        >
          <FastImage
            source={pageSource(p)}
            resizeMode={FastImage.resizeMode.cover}
            style={{ width: '100%', height: '100%' }}
          />
          <Text
            style={{
              position: 'absolute',
              right: 4,
              bottom: 4,
              paddingHorizontal: 4,
              borderRadius: 4,
              overflow: 'hidden',
              backgroundColor: palette.chrome,
              color: palette.ink,
              fontFamily: fonts.mono.regular,
              fontSize: 9.5,
            }}
          >
            {p + 1}
          </Text>
        </Pressable>
      ))}
    </View>
  );

  const toggleBookmark = () =>
    ui.toggleBookmark(matchesPages(visiblePages), () => ({
      position,
      locator: { page: idx },
      label: `Page ${idx + 1}`,
      excerpt: chapter?.title ?? manifest.volumeLabel ?? null,
    }));
  const bookmarked = ui.bookmarks.some(matchesPages(visiblePages));

  const onJumpBookmark = (b: ReaderBookmark) => {
    const target =
      b.locator && 'page' in b.locator ? b.locator.page : positionToPage(b.position, pageCount);
    jumpTo(target);
  };

  const modeLabel = webtoon
    ? 'Scroll'
    : `${rtl ? 'R→L' : 'L→R'} · ${isDouble ? 'Spread' : 'Single'}`;

  return (
    <View testID="reader-comics" style={{ flex: 1, backgroundColor: palette.backdrop }}>
      {webtoon ? (
        <View
          style={{
            flex: 1,
            width: '100%',
            // Tablets keep the strip a comfortable width, centred on the page.
            ...(layoutInfo.isTablet ? { maxWidth: 720, alignSelf: 'center' as const } : null),
          }}
        >
          <FlashList
            testID="reader-webtoon"
            data={Array.from({ length: pageCount + 1 }, (_, i) => i)}
            keyExtractor={(n) => String(n)}
            // `renderItem` reads `offlinePaths` from a closure, so tie extraData
            // to it: visible pages switch to their local copy when a download lands.
            extraData={offlinePaths}
            drawDistance={Math.round(Dimensions.get('window').width * 1.5)}
            onViewableItemsChanged={onViewableItemsChanged}
            viewabilityConfig={viewabilityConfig}
            initialScrollIndex={idx > 0 ? idx : undefined}
            onScrollBeginDrag={() => {
              webtoonRef.current.dragged = true;
            }}
            renderItem={({ item }) =>
              item < pageCount ? (
                <Pressable onPress={toggleChrome} accessible={false}>
                  <PageImage
                    testID={`reader-webtoon-page-${item}`}
                    source={pageSource(item)}
                    fallback={pageFallback(item)}
                    style={{ width: '100%', aspectRatio: 2 / 3 }}
                  />
                </Pressable>
              ) : (
                <View
                  testID="reader-webtoon-end"
                  style={{ alignItems: 'center', paddingTop: 32, paddingBottom: 160, gap: 12 }}
                >
                  <Text style={[text.monoSm, { color: palette.faint }]}>
                    End of {manifest.volumeLabel ?? 'this volume'}
                  </Text>
                  <Pressable
                    testID="reader-webtoon-finish"
                    accessibilityRole="button"
                    onPress={finish}
                    style={{
                      height: 44,
                      borderRadius: 14,
                      paddingHorizontal: 20,
                      justifyContent: 'center',
                      backgroundColor: palette.accent,
                    }}
                  >
                    <Text
                      style={{ fontFamily: fonts.sans.semibold, fontSize: 15, color: palette.page }}
                    >
                      Finish volume
                    </Text>
                  </Pressable>
                </View>
              )
            }
          />
        </View>
      ) : (
        <Pressable
          testID="reader-tap-overlay"
          onLayout={onOverlayLayout}
          onPressIn={onOverlayPressIn}
          onPress={onOverlayPress}
          style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
        >
          {isDouble ? (
            <PageScroll
              enabled={fitWidth}
              scrollRef={pageScrollRef}
              onContentSizeChange={onPageContentSize}
            >
              <View
                testID="reader-comic-spread"
                style={
                  fitWidth
                    ? { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'flex-start' }
                    : { flex: 1, alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center' }
                }
              >
                {(() => {
                  const shown = spreadOnScreen(visiblePages, rtl);
                  const slotW = Math.max(1, Math.floor((stageW - hingeGap) / 2));
                  const slots = shown.map((p, slot) => (
                    <SpreadPage
                      key={p}
                      page={p}
                      justify={spreadSlotJustify(slot, shown.length)}
                      source={pageSource(p)}
                      fallback={pageFallback(p)}
                      retryNonce={retryNonce}
                      onStatus={onPageStatus}
                      fitWidth={fitWidth ? slotW : undefined}
                    />
                  ));
                  if (hingeGap <= 0) return slots;
                  // A hinge hides part of the middle: the pages meet at its two
                  // edges, and a lone page takes one half instead of straddling it.
                  const hinge = (
                    <View key="hinge" testID="reader-spread-hinge" style={{ width: hingeGap }} />
                  );
                  if (slots.length === 2) return [slots[0], hinge, slots[1]];
                  const empty = <View key="empty" style={{ flex: 1 }} />;
                  return loneSpreadHalf(shown[0]!, rtl) === 'right'
                    ? [empty, hinge, slots[0]]
                    : [slots[0], hinge, empty];
                })()}
              </View>
            </PageScroll>
          ) : (
            <PageScroll
              enabled={fitWidth}
              scrollEnabled={!zoomed}
              scrollRef={pageScrollRef}
              onContentSizeChange={onPageContentSize}
            >
              <ZoomablePage
                source={pageSource(idx)}
                fallbackSource={pageFallback(idx)}
                onZoomChange={onZoomChange}
                retryNonce={retryNonce}
                onStatus={onPageStatus}
                fitWidth={fitWidth ? stageW : undefined}
              />
            </PageScroll>
          )}
          {failed ? (
            <PageFailed page={idx + 1} onRetry={() => setRetryNonce((n) => n + 1)} />
          ) : null}
        </Pressable>
      )}

      <LightOverlay />

      {coach.show && !webtoon && ui.chrome ? <CoachMarks rtl={rtl} /> : null}
      {coach.show && !ui.chrome ? <ShowControlsHint onPress={() => ui.setChrome(true)} /> : null}

      <ReaderChrome
        show={ui.chrome}
        title={readerTitle(manifest)}
        subtitle={chapter?.title ?? manifest.author ?? undefined}
        save={ui.save}
        onSaveInfo={ui.onSaveInfo}
        onBack={onBack}
        onContents={() => ui.setSheet('contents')}
        bookmarked={bookmarked}
        onBookmark={toggleBookmark}
        onDisplay={() => ui.setSheet('display')}
        center={<ModeChip label={modeLabel} onPress={() => ui.setSheet('display')} />}
        rail={
          <ProgressRail
            position={position}
            ticks={ticks}
            leftLabel={`Page ${idx + 1} of ${pageCount}`}
            rightLabel={`${Math.round(position * 100)}% · ${pagesLeft} ${pagesLeft === 1 ? 'page' : 'pages'} left`}
            onScrub={(p) => goIdx(positionToPage(p, pageCount))}
          />
        }
      />

      <ContentsSheet
        open={ui.sheet === 'contents'}
        onClose={() => ui.setSheet(null)}
        title={readerTitle(manifest)}
        chaptersLabel={chapters.length > 0 ? 'Chapters' : 'Pages'}
        variant="comics"
        rows={rows}
        onJump={(i) => jumpTo(chapters[i]?.startPage ?? 0)}
        currentExtra={thumbGrid}
        chaptersBody={chapters.length > 0 ? undefined : thumbGrid}
        bookmarks={ui.bookmarks}
        onJumpBookmark={onJumpBookmark}
        onDeleteBookmark={ui.deleteBookmark}
      />

      <DisplaySheet
        open={ui.sheet === 'display'}
        onClose={() => ui.setSheet(null)}
        pagesOptions={{
          layout,
          setLayout,
          direction,
          setDirection,
          fit,
          setFit,
          coverAlone,
          setCoverAlone,
          ...(layoutInfo.isTablet
            ? { perScreen: { value: perScreen, setValue: setPerScreen } }
            : {}),
        }}
      />

      {ui.toast.node}
    </View>
  );
}
