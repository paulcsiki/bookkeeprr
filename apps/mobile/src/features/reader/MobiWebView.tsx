import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ReactNativeBlobUtil from 'react-native-blob-util';
import { WebView } from 'react-native-webview';
import type { WebViewMessageEvent } from 'react-native-webview';
import { useAuth } from '@/auth/AuthContext';
import { useReadingProgress, type SyncState } from '@/api/hooks/useReadingProgress';
import { parseReadableKey, type ReaderManifest } from '@/api/schemas';
import { useOfflineSource } from '@/state/readerDownloadsStore';
import { ExternalLinkSheet } from './ExternalLinkSheet';
import { webLink } from './lib/reader-links';
import { resolveOffline } from './lib/offline-download';
import type { ReaderPalette } from '@/theme/reader-themes';
import { useReaderTheme } from './ReaderThemeContext';
import { fonts } from '@/theme/typography';
import {
  BOOK_CHUNK_BYTES,
  buildFoliateHtml,
  foliateConfigJs,
  type FoliateConfig,
} from './lib/foliate-runtime';
import { textFontFaceCss, textFontRuleCss, type ReaderTextFont } from './lib/reader-font';

/** Derive the libraryFileId a `page:file:<id>` readableKey addresses. */
function fileIdOf(readableKey: string): number {
  const parsed = parseReadableKey(readableKey);
  return parsed.kind === 'page' ? parsed.fileId : -1;
}

/** A flattened TOC entry bridged from foliate's nested `book.toc`. */
export interface FoliateTocEntry {
  /** Display label. */
  label: string;
  /** foliate href passed to `view.goTo(href)`. */
  href: string;
  /** Nesting depth (0 = top-level) for indentation. */
  depth: number;
}

/**
 * foliate's `relocate` 0-based Kindle-style location (available immediately on
 * each relocate). `current` is 0-based; `total` is the count.
 */
export interface FoliateLocation {
  current: number;
  total: number;
  next?: number;
}

/** Messages the WebView bootstrap posts back to RN. */
type WebViewMsg =
  | { type: 'relocate'; fraction: number; location?: FoliateLocation; tocHref?: string }
  | { type: 'toc'; entries: FoliateTocEntry[] }
  | { type: 'tap'; action: 'prev' | 'next' | 'toggle' }
  | { type: 'ready' }
  | { type: 'needBytes' }
  | { type: 'chunkAck'; seq: number }
  | { type: 'link'; href: string }
  | { type: 'error'; message: string };

/**
 * The literal CSS foliate injects into its content document. RN has no CSS
 * variables crossing the WebView boundary, so — exactly like `EpubWebView` and
 * the web `FoliateSurface` — we bake the resolved palette + font scale into the
 * stylesheet. `setStyles` is re-applied live on a theme/font change.
 */
function buildFoliateCss(
  palette: ReaderPalette,
  fontScale: number,
  lineHeight = 1.6,
  font: ReaderTextFont = 'book',
): string {
  const ink = palette.ink;
  const pageBg = palette.page;
  const accent = palette.accent;
  const fontSize = Math.round(17 * fontScale);
  // The dyslexic font travels as data: URLs in the stylesheet itself, so it
  // works offline and in foliate's per-section documents.
  return `
    ${textFontFaceCss(font)}
    html, body {
      color: ${ink} !important;
      background: ${pageBg} !important;
      font-size: ${fontSize}px !important;
      line-height: ${lineHeight} !important;
    }
    body, p, li, blockquote, dd { line-height: ${lineHeight} !important; }
    a { color: ${accent} !important; }
    img, svg, video { max-width: 100% !important; height: auto !important; }
    ${textFontRuleCss(font)}
  `;
}

export interface MobiWebViewProps {
  manifest: ReaderManifest;
  /** Toggle the reader chrome (taps in the middle zone). */
  onToggleChrome: () => void;
  /** Scroll-mode fallback (continuous scroll instead of paginated). */
  scrollMode: boolean;
  /** Font scale, mirrors the Display sheet text size (0.8..1.6). */
  fontScale: number;
  /** Line height, 1.3..2.2 (the Display sheet's line spacing). */
  lineHeight?: number | undefined;
  /** Tablets: paginator columns (1 or 2). Absent keeps foliate's own default. */
  columns?: 1 | 2 | undefined;
  /** Text font (Display sheet); `book` (default) keeps the book's own fonts. */
  font?: ReaderTextFont | undefined;
  /** Reports the current 0..1 reading fraction (for the progress rail). */
  onFractionChange?: ((frac: number) => void) | undefined;
  /** Reports foliate's 0-based location ({ current, total }) for the rail. */
  onLocationChange?: ((loc: FoliateLocation) => void) | undefined;
  /** Reports the flattened TOC once foliate has opened the book. */
  onToc?: ((entries: FoliateTocEntry[]) => void) | undefined;
  /**
   * A scrubber-driven fraction request from the parent. When this changes to a
   * non-null value, the WebView seeks there. The parent resets it to `null`
   * after so re-requesting the same fraction registers as a change.
   */
  requestedFraction?: number | null | undefined;
  /**
   * A TOC-driven href navigation request from the parent. When this changes to
   * a non-null value, the WebView calls `view.goTo(href)`. The parent resets it
   * to `null` after so re-requesting the same href registers as a change.
   */
  requestedHref?: string | null | undefined;
  /** Reports the TOC href the reader is currently in (foliate `tocItem`). */
  onTocHref?: ((href: string | null) => void) | undefined;
  /**
   * Next was tapped at the end of the book (no relocate followed). Position 1
   * has been committed.
   */
  onFinished?: (() => void) | undefined;
  /** Reports the progress sync state (for the save indicator). */
  onSyncState?: ((s: SyncState) => void) | undefined;
}

/** How long after a Next tap a missing relocate means "already at the end". */
const END_PROBE_MS = 600;
/** Only a Next near the end of the book can finish it. */
const END_MIN_FRACTION = 0.9;

/**
 * Renders a MOBI / AZW3 ebook with foliate-js inside a `react-native-webview`.
 *
 * The whole file streams from `/api/reader/ebook/<fileId>/download` (authed by
 * the scoped `epubResourceToken` in the URL — the WebView can't forward the
 * bearer header), or is read from the offline cache as base64. foliate parses
 * both Mobipocket and KF8/AZW3 from the raw bytes. Reading position is reported
 * as a 0..1 `relocate` fraction and committed as a `{ frac }` locator; the
 * resume seed comes from the manifest's `{ frac }` locator. Theme/font/scroll
 * mode are injected via `renderer.setStyles` / `setAttribute('flow', …)`,
 * mirroring `EpubWebView`'s literal-palette injection.
 *
 * Native rendering + foliate are device/CI-verified; jest mocks the WebView to
 * a View that surfaces `source` / `injectedJavaScript` / `onMessage`.
 */
export function MobiWebView({
  manifest,
  onToggleChrome,
  scrollMode,
  fontScale,
  lineHeight = 1.6,
  onFractionChange,
  onLocationChange,
  onToc,
  requestedFraction,
  requestedHref,
  onTocHref,
  onFinished,
  onSyncState,
  columns,
  font = 'book',
}: MobiWebViewProps) {
  const { palette } = useReaderTheme();
  const columnsRef = useRef(columns);
  columnsRef.current = columns;
  const insets = useSafeAreaInsets();
  // foliate's top/bottom margin: clear of the floating top bar.
  const margin = Math.max(insets.top, insets.bottom) + 48;
  const { state } = useAuth();
  const serverUrl = state.status === 'authenticated' ? state.creds.serverUrl : '';
  // The short-lived, {fileId,userId}-scoped token for the download ?token= auth.
  // We never put the account bearer in a URL.
  // Read through a ref: a manifest refetch mints a new token, and rebuilding
  // the document for it would re-download and re-parse the whole book. A
  // rebuild for another reason (margins) picks up the latest token.
  const resourceTokenRef = useRef(manifest.epubResourceToken ?? '');
  resourceTokenRef.current = manifest.epubResourceToken ?? '';

  const fileId = useMemo(() => fileIdOf(manifest.readableKey), [manifest.readableKey]);

  const { progress, commit, syncState } = useReadingProgress(
    manifest.readableKey,
    {
      seriesId: manifest.seriesId,
      volumeId: manifest.volumeId ?? null,
      contentType: manifest.contentType,
    },
    manifest.progress,
  );

  useEffect(() => {
    onSyncState?.(syncState);
  }, [syncState, onSyncState]);

  // End-of-book probe: a Next tap arms it; a relocate disarms it. If it is
  // still armed after END_PROBE_MS near the end, foliate had nowhere to go.
  const lastFracRef = useRef(0);
  const nextProbeRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finishedRef = useRef(false);
  useEffect(
    () => () => {
      if (nextProbeRef.current) clearTimeout(nextProbeRef.current);
    },
    [],
  );

  // Seed the resume fraction from the `{ frac }` locator (else 0 → first page).
  // Read through a ref: every progress save mirrors the position into the
  // cached manifest, and rebuilding the document for it would reload the book
  // after each page turn. A rebuild for another reason resumes at the latest.
  const seedFractionRef = useRef(0);
  // Once foliate has reported a position, that is the latest one (the seed
  // above can lag it), so a crash Reload resumes where the reader was.
  const relocatedRef = useRef(false);
  seedFractionRef.current = (() => {
    if (relocatedRef.current) return lastFracRef.current;
    const loc = progress?.locator;
    if (loc && 'frac' in loc) return Math.min(1, Math.max(0, loc.frac));
    return Math.min(1, Math.max(0, progress?.position ?? 0));
  })();

  // Prefer the offline-downloaded copy (a single `book.<fmt>`). RN reads it
  // from disk and streams it to the page in acknowledged chunks (see
  // `streamBook`), so the WebView needs no file access and the book never
  // crosses the bridge as one base64 string.
  const offlinePaths = useOfflineSource(manifest.readableKey);
  const offlinePath = offlinePaths?.[0] ?? null;
  const bookPath = offlinePath ? resolveOffline(offlinePath) : null;

  const css = useMemo(
    () => buildFoliateCss(palette, fontScale, lineHeight, font),
    [palette, fontScale, lineHeight, font],
  );
  const cssRef = useRef(css);
  cssRef.current = css;
  const flow: 'paginated' | 'scrolled' = scrollMode ? 'scrolled' : 'paginated';

  const downloadUrl = `${serverUrl}/api/reader/ebook/${fileId}/download`;

  // Bumped by a crash Reload: remounts the WebView and rebuilds its document.
  const [generation, setGeneration] = useState(0);

  // The config is built once per file/auth. Settings (css/flow) are applied
  // live via injectJavaScript, so they are intentionally NOT in this memo's
  // deps: a theme change must not reload the document and re-parse the whole
  // book. The token and resume seed are read through refs (see above) so a
  // token refresh or a progress save never reloads the book either. A crash
  // Reload (`generation`) rebuilds it, so it opens at the latest position
  // with the current token, not the ones baked in at first open.
  const cfg = useMemo<FoliateConfig>(
    () => ({
      downloadUrl,
      resourceToken: resourceTokenRef.current,
      ...(bookPath ? { offline: true } : {}),
      initialFraction: seedFractionRef.current,
      css: cssRef.current,
      flow,
      margin,
      columns: columnsRef.current ?? 0,
    }),
    [downloadUrl, bookPath, margin, generation],
  );
  // The document is static (its CSP admits only the app's two scripts by
  // hash); the config is injected before its scripts run, and again on load
  // in case a platform injected it late (the bootstrap waits for it). Online
  // the page may reach the server; offline nothing. On Android foliate's book
  // frames also lose `allow-scripts` (iOS needs it, WebKit bug 218086).
  const serverOrigin = /^(https?:\/\/[^/?#]+)/i.exec(serverUrl)?.[1] ?? null;
  const html = useMemo(
    () =>
      buildFoliateHtml({
        sandboxScripts: Platform.OS === 'ios',
        connect: bookPath ? null : serverOrigin,
      }),
    [bookPath, serverOrigin],
  );
  const configJs = useMemo(() => foliateConfigJs(cfg), [cfg]);

  const webRef = useRef<WebView<object>>(null);
  const readyRef = useRef(false);
  const [failed, setFailed] = useState(false);
  const [crashed, setCrashed] = useState(false);
  const onProcessGone = useCallback(() => {
    readyRef.current = false;
    setCrashed(true);
  }, []);
  const reload = useCallback(() => {
    setCrashed(false);
    setGeneration((g) => g + 1);
  }, []);

  // On every (re)load the bootstrap re-runs from scratch: clear `ready` so the
  // live-settings effects below don't inject against a document whose
  // `window.__rdCmd` isn't defined yet (mirrors EpubWebView's loadedRef reset),
  // and clear any prior error.
  const onLoadStart = useCallback(() => {
    readyRef.current = false;
    setFailed(false);
  }, []);
  // The reader document is the only page this WebView may show: a book link,
  // refresh or form can't replace it (it would get the bridge and the token).
  // Book sections are blob: frames; nothing else loads, in any frame.
  const [linkUrl, setLinkUrl] = useState<string | null>(null);
  const onShouldStartLoad = useCallback(
    (req: { url: string; isTopFrame?: boolean }) => {
      const url = req.url;
      // foliate's book sections are blob: frames (only foliate makes blobs:
      // book scripts can't run). Android may not say which frame asks.
      if (url.startsWith('blob:')) return true;
      if (req.isTopFrame === false) return url.startsWith('about:');
      if (url === 'about:blank') return true;
      const base = serverUrl.replace(/\/$/, '');
      return url === base || url === `${base}/`;
    },
    [serverUrl],
  );
  // The config (it carries the scoped token online) goes only to the reader's
  // own document, never to a page that somehow loaded instead.
  const onLoadEnd = useCallback(
    (e?: { nativeEvent?: { url?: string } }) => {
      const url = e?.nativeEvent?.url;
      if (url !== undefined && !onShouldStartLoad({ url })) return;
      webRef.current?.injectJavaScript(configJs);
    },
    [configJs, onShouldStartLoad],
  );

  // Apply a theme/font change live: re-inject the resolved stylesheet.
  useEffect(() => {
    if (!readyRef.current) return;
    webRef.current?.injectJavaScript(
      `window.__rdCmd && window.__rdCmd({ kind: 'setStyles', css: ${JSON.stringify(css)} }); true;`,
    );
  }, [css]);

  // Apply a scroll-mode toggle live: switch the foliate flow.
  useEffect(() => {
    if (!readyRef.current) return;
    webRef.current?.injectJavaScript(
      `window.__rdCmd && window.__rdCmd({ kind: 'setFlow', flow: ${JSON.stringify(flow)} }); true;`,
    );
  }, [flow]);

  // A rotation changes the safe-area insets: move foliate's top/bottom margin
  // with them (the document only took the first value).
  useEffect(() => {
    if (!readyRef.current) return;
    webRef.current?.injectJavaScript(
      `window.__rdCmd && window.__rdCmd({ kind: 'setMargin', margin: ${margin} }); true;`,
    );
  }, [margin]);

  // A tablet column change (rotation, the Display toggle) re-lays the pages out.
  useEffect(() => {
    if (!columns || !readyRef.current) return;
    webRef.current?.injectJavaScript(
      `window.__rdCmd && window.__rdCmd({ kind: 'setColumns', columns: ${columns} }); true;`,
    );
  }, [columns]);

  // A scrubber seek from the parent.
  useEffect(() => {
    if (requestedFraction == null || !readyRef.current) return;
    const f = Math.min(1, Math.max(0, requestedFraction));
    webRef.current?.injectJavaScript(
      `window.__rdCmd && window.__rdCmd({ kind: 'goToFraction', frac: ${f} }); true;`,
    );
  }, [requestedFraction]);

  // A TOC href navigation from the parent.
  useEffect(() => {
    if (requestedHref == null || !readyRef.current) return;
    webRef.current?.injectJavaScript(
      `window.__rdCmd && window.__rdCmd({ kind: 'goToHref', href: ${JSON.stringify(requestedHref)} }); true;`,
    );
  }, [requestedHref]);

  // Inline HTML whose `baseUrl` is the server (omitted without one, for
  // `exactOptionalPropertyTypes`); blob: book frames need a real origin.
  const source = useMemo(
    () => (serverUrl ? { html, baseUrl: serverUrl } : { html }),
    [html, serverUrl],
  );

  // Offline: send the book in ~1 MiB base64 chunks, the next only once the
  // page has acknowledged the last, so RN and the bridge hold one chunk at a
  // time. Each chunk is sliced off the file on disk into a temporary file and
  // read back. A newer stream (Reload, unmount) cancels the older one.
  const streamRef = useRef<{ id: number; next: (() => void) | null; seq: number }>({
    id: 0,
    next: null,
    seq: 0,
  });
  useEffect(() => {
    const ref = streamRef.current;
    return () => {
      ref.id += 1;
      ref.next = null;
    };
  }, [generation, bookPath]);
  const streamBook = useCallback(() => {
    if (!bookPath) return;
    const fs = ReactNativeBlobUtil.fs;
    const ref = streamRef.current;
    const id = ++ref.id;
    // Unique per stream: two readers (one closing, one opening) never share it.
    const tmp = `${fs.dirs.CacheDir}/bk-book-chunk-${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 8)}-${id}`;
    const inject = (js: string) => {
      if (ref.id === id) webRef.current?.injectJavaScript(js);
    };
    const fail = () => {
      ref.next = null;
      inject('window.__rdChunkFail && window.__rdChunkFail(); true;');
    };
    let offset = 0;
    let size = -1;
    ref.seq = 0;
    const sendNext = async (): Promise<void> => {
      if (ref.id !== id) return;
      try {
        if (size < 0) size = Number((await fs.stat(bookPath)).size) || 0;
        if (offset >= size) {
          ref.next = null;
          inject('window.__rdChunkEnd && window.__rdChunkEnd(); true;');
          return;
        }
        const end = Math.min(size, offset + BOOK_CHUNK_BYTES);
        await fs.slice(bookPath, tmp, offset, end);
        const b64 = await fs.readFile(tmp, 'base64');
        await fs.unlink(tmp).catch(() => undefined);
        if (ref.id !== id) return;
        offset = end;
        ref.seq += 1;
        ref.next = () => void sendNext();
        inject(
          `window.__rdChunk && window.__rdChunk(${ref.seq}, ${JSON.stringify(String(b64))}); true;`,
        );
      } catch {
        await fs.unlink(tmp).catch(() => undefined);
        fail();
      }
    };
    void sendNext();
  }, [bookPath]);

  const onMessage = useCallback(
    (e: WebViewMessageEvent) => {
      let msg: WebViewMsg;
      try {
        msg = JSON.parse(e.nativeEvent.data) as WebViewMsg;
      } catch {
        return;
      }
      if (msg.type === 'relocate') {
        const frac = Math.min(1, Math.max(0, msg.fraction));
        lastFracRef.current = frac;
        relocatedRef.current = true;
        if (nextProbeRef.current) {
          clearTimeout(nextProbeRef.current);
          nextProbeRef.current = null;
        }
        onFractionChange?.(frac);
        if (msg.location) onLocationChange?.(msg.location);
        onTocHref?.(msg.tocHref ?? null);
        commit(frac, { frac });
      } else if (msg.type === 'toc') {
        if (Array.isArray(msg.entries)) onToc?.(msg.entries);
      } else if (msg.type === 'tap') {
        if (msg.action === 'next') {
          webRef.current?.injectJavaScript(
            "window.__rdCmd && window.__rdCmd({ kind: 'next' }); true;",
          );
          if (nextProbeRef.current) clearTimeout(nextProbeRef.current);
          nextProbeRef.current = setTimeout(() => {
            nextProbeRef.current = null;
            if (finishedRef.current || lastFracRef.current < END_MIN_FRACTION) return;
            finishedRef.current = true;
            commit(1, { frac: 1 });
            onFinished?.();
          }, END_PROBE_MS);
        } else if (msg.action === 'prev')
          webRef.current?.injectJavaScript(
            "window.__rdCmd && window.__rdCmd({ kind: 'prev' }); true;",
          );
        else onToggleChrome();
      } else if (msg.type === 'ready') {
        readyRef.current = true;
        // The document was built with the stylesheet of its first render; the
        // saved settings (font, size, theme) may have loaded since, so apply
        // the current one now that foliate can take it.
        webRef.current?.injectJavaScript(
          `window.__rdCmd && window.__rdCmd({ kind: 'setStyles', css: ${JSON.stringify(cssRef.current)} }); true;`,
        );
      } else if (msg.type === 'needBytes') {
        streamBook();
      } else if (msg.type === 'link') {
        // A link out of the book: only http(s), and only after the user agrees.
        const url = webLink(msg.href);
        if (url) setLinkUrl(url);
      } else if (msg.type === 'chunkAck') {
        // The page kept the last chunk: send the next one.
        const ref = streamRef.current;
        if (msg.seq === ref.seq && ref.next) {
          const next = ref.next;
          ref.next = null;
          next();
        }
      } else if (msg.type === 'error') {
        // Download/parse failure (corrupt file, unsupported variant, offline
        // miss): surface a readable state instead of a blank page (parity with
        // the web FoliateSurface).
        setFailed(true);
      }
    },
    [
      commit,
      onFractionChange,
      onLocationChange,
      onToc,
      onToggleChrome,
      onTocHref,
      onFinished,
      streamBook,
    ],
  );

  return (
    <View testID="reader-mobi" style={{ flex: 1, backgroundColor: palette.page }}>
      {crashed ? (
        <View
          testID="reader-mobi-crashed"
          style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 16 }}
        >
          <Text style={{ color: palette.ink, textAlign: 'center' }}>
            The reader stopped, likely because the book is too large for the memory available.
          </Text>
          <Pressable
            testID="reader-mobi-reload"
            accessibilityRole="button"
            onPress={reload}
            style={{
              height: 40,
              borderRadius: 999,
              paddingHorizontal: 18,
              justifyContent: 'center',
              backgroundColor: palette.accent,
            }}
          >
            <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 14, color: palette.page }}>
              Reload
            </Text>
          </Pressable>
        </View>
      ) : failed ? (
        <View
          testID="reader-mobi-error"
          style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 }}
        >
          <Text style={{ color: palette.ink, textAlign: 'center' }}>
            This book couldn’t be opened. The file may be corrupt or an unsupported variant.
          </Text>
        </View>
      ) : (
        // Explicit object generic: react-native-webview 13.16.2+ defaults it
        // to undefined, which collapses WebViewProps & P to never.
        <WebView<object>
          key={generation}
          ref={webRef}
          // `originWhitelist` ['*'] lets the inline-HTML document issue the
          // cross-origin fetch to the app server for the raw ebook bytes.
          originWhitelist={['*']}
          source={source}
          // No file access: the page never reads files (offline, RN streams
          // the book to it), so a script in a book couldn't either.
          allowFileAccess={false}
          allowFileAccessFromFileURLs={false}
          allowUniversalAccessFromFileURLs={false}
          injectedJavaScriptBeforeContentLoaded={configJs}
          onShouldStartLoadWithRequest={onShouldStartLoad}
          // A window.open from the page never opens anything (iOS would load
          // it into this WebView otherwise).
          onOpenWindow={() => undefined}
          onLoadStart={onLoadStart}
          onLoadEnd={onLoadEnd}
          onMessage={onMessage}
          // The WebView's own process died (an OOM on a large illustrated
          // book): show a reload instead of a blank reader.
          onRenderProcessGone={onProcessGone}
          onContentProcessDidTerminate={onProcessGone}
          scrollEnabled={scrollMode}
          style={{ flex: 1, backgroundColor: palette.page }}
        />
      )}
      <ExternalLinkSheet url={linkUrl} onClose={() => setLinkUrl(null)} />
    </View>
  );
}
