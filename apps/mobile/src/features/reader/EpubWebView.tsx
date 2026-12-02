import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLayout } from '@/responsive/useLayout';
import { readerChromeInsets } from './lib/chrome-insets';
import { WebView } from 'react-native-webview';
import type { WebViewMessageEvent } from 'react-native-webview';
import { useAuth } from '@/auth/AuthContext';
import { toFileUri, useOfflineSource, useReaderDownloads } from '@/state/readerDownloadsStore';
import { useIsOnline } from '@/state/connectivityStore';
import { ExternalLinkSheet } from './ExternalLinkSheet';
import { routeEpubLink } from './lib/reader-links';
import { fonts } from '@/theme/typography';
import { resolveOffline, spineEntryPath } from './lib/offline-download';
import { IMAGE_PAGE, epubPlaceholderXhtml, svgWrapperPath } from './lib/epub-csp';
import { epubEntryPath } from '@bookkeeprr/logic';
import { sameDocument } from './lib/reader-links';
import { useReadingProgress, type SyncState } from '@/api/hooks/useReadingProgress';
import { parseReadableKey, type ReaderManifest, type SpineItem } from '@/api/schemas';
import type { ReaderPalette } from '@/theme/reader-themes';
import { useReaderTheme } from './ReaderThemeContext';
import { spineToPosition } from './lib/position';
import { epubLocator, epubSeed } from './lib/loc';
import { useResizeReinject } from './lib/useResizeReinject';
import { fontFaceInjectJs, textFontRuleCss, type ReaderTextFont } from './lib/reader-font';

/** Derive the libraryFileId a `page:file:<id>` readableKey addresses. */
function fileIdOf(readableKey: string): number {
  const parsed = parseReadableKey(readableKey);
  return parsed.kind === 'page' ? parsed.fileId : -1;
}

/**
 * The `file://` URI of a spine item in an offline copy, or null when its href
 * doesn't name a safe entry inside the book's `epub/` folder (an encoded
 * `%2e%2e` walking out of it): the reader then uses the server. An SVG item
 * opens through its wrapper page, which shows it as an image (no scripts).
 */
export function offlineSpineUri(
  rootDir: string,
  opfDir: string | undefined,
  href: string,
): string | null {
  const path = spineEntryPath(opfDir, href);
  if (path === null) return null;
  const shown = IMAGE_PAGE.test(path) ? svgWrapperPath(path) : path;
  return `${toFileUri(rootDir)}/${shown.split('/').map(encodeURIComponent).join('/')}`;
}

/**
 * Build the resource URL for a spine item's html.
 *
 * `resourceToken` (the manifest's `epubResourceToken`) is appended as a
 * `?token=` query param IN ADDITION to the Authorization header carried by
 * `source.headers`. The header authenticates the main document, but
 * `react-native-webview` does NOT forward it to the sub-resource requests
 * (linked CSS, <img>, fonts) the rendered HTML triggers — those would 401 and
 * the EPUB would render unstyled. The injected JS (see `buildInjectedJs`)
 * propagates this token to every same-origin sub-resource.
 *
 * IMPORTANT: this is the SHORT-LIVED, `{fileId,userId}`-scoped token from the
 * manifest — NOT the long-lived account bearer. We never put the account bearer
 * in a URL (it leaks into logs / caches / history). When the manifest omits the
 * token (older server), no `?token=` is added; the main doc still loads via the
 * header, and sub-resources may render unstyled (acceptable degradation).
 */
function resourceUrl(
  serverUrl: string,
  fileId: number,
  opfDir: string | undefined,
  href: string,
  resourceToken: string,
): string {
  // The route serves literal archive names: send the href decoded and
  // resolved (`ch%201.xhtml` names the entry `ch 1.xhtml`).
  const entry = spineEntryPath(opfDir, href) ?? epubEntryPath(opfDir, href.split('#')[0] ?? '');
  const base = `${serverUrl}/api/reader/epub/${fileId}/resource?path=${encodeURIComponent(entry)}`;
  return resourceToken ? `${base}&token=${encodeURIComponent(resourceToken)}` : base;
}

/**
 * A message posted from the WebView back to RN: either the measured page count
 * for the current spine item, or a tap-zone navigation request.
 */
type WebViewMsg =
  | { type: 'pageCount'; count: number }
  | { type: 'tap'; action: 'prev' | 'next' | 'toggle' }
  | { type: 'fontReady' }
  | { type: 'link'; href: string }
  | { type: 'fragmentPage'; page: number };

/**
 * Build the `injectedJavaScript` that paginates the spine item and reports back.
 *
 * RN's WebView is a separate document with no access to the RN reader palette,
 * so — exactly like the web `EpubIframe` fix — we inject the resolved palette
 * colors as LITERALS into a `<style>`, set up CSS multi-column pagination (or a
 * scroll fallback), measure the page count, wire tap zones, and `postMessage`
 * page count + taps back. Re-injecting (via the `injectJavaScript` ref) on a
 * theme/font change re-applies the literals.
 *
 * It also rewrites same-origin sub-resource URLs (`<link href>`, `<img src>`) to
 * carry `?token=<scoped-token>` so they authenticate — the WebView does not
 * forward the Authorization header to sub-resource requests. The token is the
 * short-lived, `{fileId,userId}`-scoped `epubResourceToken` from the manifest,
 * never the account bearer. A `<meta name="referrer" content="no-referrer">` is
 * injected so the token-bearing URL is not leaked via the Referer header.
 */
export function buildInjectedJs(opts: {
  palette: ReaderPalette;
  fontScale: number;
  lineHeight: number;
  page: number;
  scrollMode: boolean;
  resourceToken: string;
  /** Space kept clear under the floating top / bottom chrome (px). */
  padTop?: number;
  padBottom?: number;
  /** Paged columns per page: 2 on wide tablet windows (a spread), else 1. */
  columns?: 1 | 2;
  /** The text font; `book` keeps the book's own fonts. */
  font?: ReaderTextFont;
}): string {
  const { palette, fontScale, lineHeight, page, scrollMode, resourceToken } = opts;
  const columns = opts.columns === 2 ? 2 : 1;
  const padTop = Math.round(opts.padTop ?? 24);
  const padBottom = Math.round(opts.padBottom ?? 24);
  // Color literals — mirrors the web injection (RN has no CSS vars to cross the
  // document boundary, so the resolved palette is baked in).
  const ink = palette.ink;
  const pageBg = palette.page;
  const accent = palette.accent;
  const fontSize = Math.round(17 * fontScale);
  const gap = 48;

  return `(function(){
    // Sub-resource auth: react-native-webview only attaches the Authorization
    // header to the main document, NOT to linked CSS / <img> / fonts. Those hit
    // the same /resource route, so rewrite every same-origin sub-resource URL to
    // carry the SHORT-LIVED, {fileId,userId}-scoped token as a ?token= query
    // param. This is NOT the account bearer (never put that in a URL).
    // Pin a no-referrer policy (once) so the token-bearing URL is not leaked via
    // the Referer header.
    if(!window.__rdAuth){
      window.__rdAuth=true;
      try{
        var mr=document.createElement('meta');
        mr.setAttribute('name','referrer');
        mr.setAttribute('content','no-referrer');
        (document.head||document.documentElement).appendChild(mr);
      }catch(e){}
    }
    // The rewrite runs on EVERY injection, not once: the load-time script and
    // a later injection (onLoadEnd, a settings change) may carry different
    // tokens after a manifest refresh, and the newest must win. A URL already
    // carrying the current token is left alone so nothing refetches for no
    // reason.
    var tok=${JSON.stringify(resourceToken)};
    if(window.location.protocol!=='file:'){
      var cur;
      try{ cur=new URL(window.location.href); }catch(e){ cur=null; }
      var docPath=cur&&cur.pathname.slice(-9)==='/resource'?cur.searchParams.get('path'):null;
      var docDir=docPath&&docPath.indexOf('/')!==-1?docPath.slice(0,docPath.lastIndexOf('/')):'';
      var joinRel=function(base, rel){
        var raw=(base?base+'/'+rel:rel).split('/');
        var out=[];
        for(var k=0;k<raw.length;k++){
          var seg=raw[k];
          if(!seg||seg==='.') continue;
          try{ seg=decodeURIComponent(seg); }catch(e){}
          if(seg==='..') out.pop();
          else out.push(seg);
        }
        return out.join('/');
      };
      var rewriteUrl=function(url){
        if(!url||url.charAt(0)==='#') return url;
        if(cur&&docPath!==null&&url.charAt(0)!=='/'&&!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(url)){
          var hi=url.indexOf('#');
          var rp=hi===-1?url:url.slice(0,hi);
          var fg=hi===-1?'':url.slice(hi);
          if(rp){
            var ru=new URL(cur.pathname, cur.origin);
            ru.searchParams.set('path', joinRel(docDir, rp));
            if(tok) ru.searchParams.set('token', tok);
            return ru.href+fg;
          }
        }
        if(!tok||!cur) return url;
        try{
          var u=new URL(url, window.location.href);
          if(u.origin!==cur.origin) return url;
          if(u.searchParams.get('token')===tok) return url;
          u.searchParams.set('token', tok);
          return u.href;
        }catch(e){ return url; }
      };
      var notifyAsset=function(){
        try{ window.ReactNativeWebView.postMessage(JSON.stringify({type:'fontReady'})); }catch(e){}
      };
      var retok=function(el, attr){
        var v=el.getAttribute(attr);
        if(!v) return;
        var next=rewriteUrl(v);
        if(next!==v){
          if(el.addEventListener) el.addEventListener('load', notifyAsset, {once:true});
          el.setAttribute(attr, next);
        }
      };
      var links=document.querySelectorAll('link[href]');
      for(var i=0;i<links.length;i++) retok(links[i], 'href');
      var imgs=document.querySelectorAll('img[src]');
      for(var j=0;j<imgs.length;j++) retok(imgs[j], 'src');
      var svgImgs=document.querySelectorAll('image');
      var xns='http://www.w3.org/1999/xlink';
      for(var m=0;m<svgImgs.length;m++){
        retok(svgImgs[m], 'href');
        var xv=(svgImgs[m].getAttributeNS&&svgImgs[m].getAttributeNS(xns,'href'))||svgImgs[m].getAttribute('xlink:href');
        if(xv){
          var xn=rewriteUrl(xv);
          if(xn!==xv){
            if(svgImgs[m].setAttributeNS) svgImgs[m].setAttributeNS(xns,'xlink:href',xn);
            else svgImgs[m].setAttribute('xlink:href',xn);
            if(!svgImgs[m].getAttribute('href')) svgImgs[m].setAttribute('href',xn);
          }
        }
      }
    }
    var ink=${JSON.stringify(ink)};
    var pageBg=${JSON.stringify(pageBg)};
    var accent=${JSON.stringify(accent)};
    var fontSize=${fontSize};
    var lineH=${Number.isFinite(lineHeight) ? lineHeight : 1.6};
    var fontRule=${JSON.stringify(textFontRuleCss(opts.font ?? 'book'))};
    var gap=${gap};
    var paged=${scrollMode ? 'false' : 'true'};
    var page=${page};
    // Lay the chapter out at the device width (EPUB chapters rarely carry a
    // viewport meta, so the WebView would otherwise use a ~980px desktop
    // layout and scale it down to unreadably small text).
    var hostEl=document.head||document.documentElement;
    if(!document.getElementById('rd-viewport')){
      var mv=document.createElement('meta');
      mv.id='rd-viewport';
      mv.setAttribute('name','viewport');
      mv.setAttribute('content','width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no');
      hostEl.appendChild(mv);
    }
    var s=document.getElementById('rd-inject');
    if(!s){ s=document.createElement('style'); s.id='rd-inject'; hostEl.appendChild(s); }
    var vw=window.innerWidth, vh=window.innerHeight;
    var common='html,body{margin:0 !important;}'
      +'body{font-size:'+fontSize+'px !important;line-height:'+lineH+';color:'+ink+' !important;background:'+pageBg+' !important;box-sizing:border-box;-webkit-text-size-adjust:100%;}'
      +'p,li,blockquote,dd{line-height:'+lineH+';}'
      +'img,svg,video{max-width:100%;height:auto;}'
      +'a{color:'+accent+';}'
      +'h1,h2,h3,h4,h5,h6,p,li,span,div,blockquote,dd,dt,td,th{color:inherit;}'
      +fontRule;
    if(paged){
      var twoCols=${columns === 2 ? 'true' : 'false'};
      // The content box (device width less the 24px side padding) holds one
      // column, or two and a gap, so a page turn moves one content width plus
      // a gap: exactly the device width. The column width is set to fit the
      // box, never wider: a wider column is clamped to the box and the strip
      // then steps by less than a page turn moves (text cut at the left edge).
      var contentW=vw-48;
      var colW=twoCols?Math.max(80,Math.floor((contentW-gap)/2)):contentW;
      s.textContent=common
        +'html,body{height:'+vh+'px;overflow:hidden;}'
        +'body{column-width:'+colW+'px;column-gap:'+gap+'px;column-fill:auto;height:'+vh+'px;padding:${padTop}px 24px ${padBottom}px !important;}';
      void document.body.offsetWidth;
      var step=contentW+gap;
      var count=Math.max(1,Math.ceil((document.body.scrollWidth-24+gap)/step-0.1));
      // Place the chapter on its page by scrolling the body (see pageTurnJs).
      document.body.style.transform='';
      document.body.scrollLeft=page*step;
      window.ReactNativeWebView.postMessage(JSON.stringify({type:'pageCount',count:count}));
    } else {
      s.textContent=common
        +'html,body{height:auto;}'
        +'body{max-width:680px;margin:0 auto;padding:${padTop}px 24px ${padBottom}px;overflow-x:hidden;}';
      window.ReactNativeWebView.postMessage(JSON.stringify({type:'pageCount',count:1}));
    }
    if(!window.__rdLinks){
      window.__rdLinks=true;
      // A link never navigates this page: the reader routes it (a jump inside
      // the book, or a confirmed open in the browser for http(s)).
      document.addEventListener('click',function(e){
        var t=e.target, a=null;
        while(t && t!==document){ if(t.tagName && /^a$/i.test(t.localName||t.tagName) && t.getAttribute && (t.getAttribute('href')||t.getAttributeNS&&t.getAttributeNS('http://www.w3.org/1999/xlink','href'))){ a=t; break; } t=t.parentNode; }
        if(!a) return;
        e.preventDefault(); e.stopImmediatePropagation();
        var h=a.getAttribute('href')||a.getAttributeNS('http://www.w3.org/1999/xlink','href')||'';
        window.ReactNativeWebView.postMessage(JSON.stringify({type:'link',href:h}));
      },true);
    }
    if(!window.__rdTap){
      window.__rdTap=true;
      document.addEventListener('click',function(e){
        var w=window.innerWidth; if(w<=0) return;
        var rel=e.clientX/w;
        var action=rel<0.3?'prev':(rel>0.7?'next':'toggle');
        window.ReactNativeWebView.postMessage(JSON.stringify({type:'tap',action:action}));
      });
    }
    true;
  })();`;
}

/**
 * Move the column strip to `page`. The body is the scroll container of its
 * columns (overflow hidden, so only code scrolls it): scrolling it keeps
 * WKWebView painting the page. Sliding the body with a CSS transform left
 * every column outside the first unpainted (a blank page) when a chapter
 * opened on a later page, until a relayout (a settings change) repainted it.
 */
export function pageTurnJs(page: number): string {
  return `(function(){var vw=window.innerWidth;document.body.scrollLeft=${page}*(vw);})();true;`;
}

export interface EpubWebViewProps {
  manifest: ReaderManifest;
  /** Toggle the reader chrome (taps in the middle zone). */
  onToggleChrome: () => void;
  /** Scroll-mode fallback (vertical scroll instead of paged columns). */
  scrollMode: boolean;
  /** Font scale, mirrors the Display sheet text size (0.8..1.6 of 17px). */
  fontScale: number;
  /** Line height, 1.3..2.2 (the Display sheet's line spacing). */
  lineHeight?: number | undefined;
  /** Paged columns per page (tablets set two on wide windows). Default 1. */
  columns?: 1 | 2 | undefined;
  /** Text font (Display sheet); `book` (default) keeps the book's own fonts. */
  font?: ReaderTextFont | undefined;
  /** Reports the spine index currently rendered (for TOC / progress labels). */
  onSpineChange?: ((idx: number) => void) | undefined;
  /** Reports the page within the item and the item's page count. */
  onPageChange?: ((page: number, pageCount: number) => void) | undefined;
  /**
   * A jump request from the parent (contents entry, bookmark, scrubber). When
   * it changes to a non-null value the WebView loads that spine item at that
   * page. The parent resets it to `null` after; re-sending the same target
   * requires a null in between.
   */
  requestedSpineIdx?: number | null | undefined;
  /** Page within the requested spine item (default 0). */
  requestedPage?: number | undefined;
  /**
   * The reader moved past the last page of the last spine item. Position 1 has
   * been committed.
   */
  onFinished?: (() => void) | undefined;
  /** Reports the progress sync state (for the save indicator). */
  onSyncState?: ((s: SyncState) => void) | undefined;
}

/**
 * Renders one EPUB spine item in a `react-native-webview`, paginated with CSS
 * multi-column via `injectedJavaScript`. The palette colors are injected as
 * literals (RN has no CSS vars), and re-injected via `injectJavaScript` when the
 * theme / font / scroll-mode changes. `onMessage` updates the page count + the
 * current page and commits progress (`{ spineIdx, pageInItem }` locator mapped
 * through `spineToPosition`). Page-boundary turns advance/retreat the spine.
 *
 * Native rendering + the injected pagination are device/CI-verified; jest mocks
 * the WebView to a View that surfaces `source` / `injectedJavaScript` / props.
 */
export function EpubWebView({
  manifest,
  onToggleChrome,
  scrollMode,
  fontScale,
  lineHeight = 1.6,
  columns = 1,
  font = 'book',
  onSpineChange,
  onPageChange,
  requestedSpineIdx,
  requestedPage = 0,
  onFinished,
  onSyncState,
}: EpubWebViewProps) {
  const { palette } = useReaderTheme();
  const insets = useSafeAreaInsets();
  // Keep the first and last lines clear of the floating top bar and the
  // bottom action bar's resting edge.
  const { isTablet } = useLayout();
  const { top: padTop, bottom: padBottom } = readerChromeInsets(isTablet, insets);
  const { state } = useAuth();
  // The account bearer authenticates the MAIN document via the Authorization
  // header only — it is never placed in a URL.
  const token = state.status === 'authenticated' ? state.creds.token : '';
  const serverUrl = state.status === 'authenticated' ? state.creds.serverUrl : '';
  // The short-lived, {fileId,userId}-scoped token for sub-resource ?token= auth.
  // Absent from older servers; we degrade gracefully (no ?token=).
  // `source` reads it through a ref: a manifest refetch mints a new token, and
  // a changed token must not reload the open chapter (scroll mode would lose
  // its place). The injected script DOES depend on it: a changed
  // `injectedJavaScript` prop doesn't reload the document, it only applies to
  // the next load, so every chapter loaded after a refresh rewrites its
  // sub-resources with the current token (the page index often doesn't change
  // across a chapter turn, so nothing else would rebuild the script).
  // An offline copy loads from `file://`: relative sub-resources resolve on
  // disk, so no token rewriting. A missing local file falls back once to the
  // server (`skipOffline`), like the comics and PDF readers.
  const offlinePaths = useOfflineSource(manifest.readableKey);
  const [skipOffline, setSkipOffline] = useState(false);
  const offlineRoot = skipOffline ? null : (offlinePaths?.[0] ?? null);
  const offlineDir = offlineRoot ? resolveOffline(offlineRoot) : null;
  // The account bearer is read the same way: a token refresh (P-12) must not
  // reload the open chapter, and the next chapter load sends the new bearer.
  const tokenRef = useRef(token);
  tokenRef.current = token;

  const fileId = useMemo(() => fileIdOf(manifest.readableKey), [manifest.readableKey]);
  const spine: SpineItem[] = useMemo(() => manifest.spine ?? [], [manifest.spine]);
  const spineCount = Math.max(1, spine.length);

  const { progress, commit, syncState } = useReadingProgress(
    manifest.readableKey,
    {
      seriesId: manifest.seriesId,
      volumeId: manifest.volumeId ?? null,
      contentType: manifest.contentType,
    },
    manifest.progress,
  );

  // Seed the spine index + page-in-item from the resume locator. `epubSeed`
  // floors a fractional web `pageInItem`, ignores `scrollFrac`, and falls back
  // to the 0..1 position when there is no EPUB locator (handoff, start over).
  const seed = epubSeed(progress?.locator, progress?.position ?? 0, spineCount);
  const seedSpineIdx = seed.spineIdx;
  const seedPage = seed.pageInItem;

  useEffect(() => {
    onSyncState?.(syncState);
  }, [syncState, onSyncState]);

  const [spineIdx, setSpineIdx] = useState(seedSpineIdx);
  const [page, setPage] = useState(seedPage);
  const [pageCount, setPageCount] = useState(1);

  const webRef = useRef<WebView<object>>(null);

  const current = spine[spineIdx];
  const href = current?.href ?? '';

  // A spine href that doesn't name a safe entry of the copy reads online. A
  // page the download couldn't prepare (saved as a placeholder) reads from
  // the server while online, and shows the placeholder offline.
  const chapterEntry = spineEntryPath(manifest.opfDir, href);
  const skippedEntries = useReaderDownloads(
    (st) => st.downloads[manifest.readableKey]?.skippedEntries,
  );
  const online = useIsOnline();
  // A left-to-server page whose server load failed shows its placeholder for
  // the rest of the session; the rest of the copy stays offline.
  const [serverFailed, setServerFailed] = useState<ReadonlySet<string>>(() => new Set());
  const skippedHere =
    chapterEntry !== null &&
    (skippedEntries?.includes(chapterEntry) ?? false) &&
    online &&
    !serverFailed.has(chapterEntry);
  const offlineUri =
    offlineDir && !skippedHere ? offlineSpineUri(offlineDir, manifest.opfDir, href) : null;
  // A chapter whose href names no safe entry is skipped on its own: it reads
  // from the server while online and says so offline; the rest of the copy
  // stays offline.
  const unreadableOffline = offlineDir !== null && chapterEntry === null && !online;
  // The scoped token goes only to server pages (never into file:// URLs).
  const resourceToken = offlineUri !== null ? '' : (manifest.epubResourceToken ?? '');
  const resourceTokenRef = useRef(resourceToken);
  resourceTokenRef.current = resourceToken;
  const source = useMemo(
    (): { uri: string; headers?: Record<string, string> } | { html: string } =>
      unreadableOffline
        ? { html: epubPlaceholderXhtml() }
        : offlineUri !== null
          ? { uri: offlineUri }
          : {
              uri: resourceUrl(serverUrl, fileId, manifest.opfDir, href, resourceTokenRef.current),
              headers: { Authorization: `Bearer ${tokenRef.current}` },
            },
    [unreadableOffline, offlineUri, serverUrl, fileId, manifest.opfDir, href],
  );
  const sourceUrl = 'uri' in source ? source.uri : 'about:blank';
  // A missing local file turns the copy off (the server has the book); a
  // skipped page whose server load failed falls back to its placeholder,
  // for that page only.
  const onLoadError = useCallback(() => {
    if (offlineUri !== null) {
      setSkipOffline(true);
      return;
    }
    if (offlineDir && skippedHere && chapterEntry !== null) {
      setServerFailed((prev) => new Set(prev).add(chapterEntry));
    }
  }, [offlineUri, offlineDir, skippedHere, chapterEntry]);
  // Online and offline, the WebView stays on the book page the reader chose:
  // a link, refresh or form in the book can't open another file (another
  // book, an SVG document that could run scripts), another server page or
  // the web. Links are routed by the reader instead (`routeLink`).
  const onShouldStartLoad = useCallback(
    (req: { url: string; isTopFrame?: boolean }) =>
      req.isTopFrame !== false && (req.url === 'about:blank' || sameDocument(req.url, sourceUrl)),
    [sourceUrl],
  );
  const [linkUrl, setLinkUrl] = useState<string | null>(null);
  // Each spine item's archive entry, to resolve in-book links to chapters.
  const spineEntries = useMemo(
    () => spine.map((item) => spineEntryPath(manifest.opfDir, item.href)),
    [spine, manifest.opfDir],
  );
  // A footnote / anchor to show once the target chapter is laid out.
  const pendingFragmentRef = useRef<string | null>(null);

  // The WebView's own process died (memory pressure on a big illustrated
  // book): show Reload instead of a blank page. Reload remounts at the
  // CURRENT spine item and page (state and refs), not the first-mount seed.
  const [crashed, setCrashed] = useState(false);
  const [generation, setGeneration] = useState(0);
  const onProcessGone = useCallback(() => setCrashed(true), []);

  const injectedJavaScript = useMemo(
    () =>
      buildInjectedJs({
        palette,
        fontScale,
        lineHeight,
        page,
        scrollMode,
        resourceToken,
        padTop,
        padBottom,
        columns,
        font,
      }),
    [
      palette,
      fontScale,
      lineHeight,
      page,
      scrollMode,
      resourceToken,
      padTop,
      padBottom,
      columns,
      font,
    ],
  );

  // Track whether the current document has finished loading so the re-theme
  // effect only injects against a live WebView. Reset whenever the source URI
  // changes (a new spine item reloads the document).
  const loadedRef = useRef(false);
  // Read `page` through a ref inside the re-theme effect so a theme/font change
  // re-injects with the CURRENT page WITHOUT the effect re-firing on every page
  // turn (which would reset the visible column to whatever stale value closed
  // over). Page turns already re-inject via the `injectedJavaScript` prop change.
  const pageRef = useRef(page);
  pageRef.current = page;

  // Re-inject the literal-palette style on a theme/font/scroll-mode change so a
  // setting switch re-applies immediately (the source itself doesn't reload).
  const reinject = useCallback(() => {
    webRef.current?.injectJavaScript(
      buildInjectedJs({
        palette,
        fontScale,
        lineHeight,
        page: pageRef.current,
        scrollMode,
        resourceToken: resourceTokenRef.current,
        padTop,
        padBottom,
        columns,
        font,
      }),
    );
  }, [palette, fontScale, lineHeight, scrollMode, padTop, padBottom, columns, font]);

  // The chosen font's @font-face (Geist, Geist Mono or OpenDyslexic as data:
  // URLs, so it works offline). Installed once per document, apart from the per-page script, so
  // the large rule isn't rebuilt on every page turn. The document posts
  // `fontReady` when the face has loaded and the pages are measured again.
  const injectFontFace = useCallback(() => {
    webRef.current?.injectJavaScript(fontFaceInjectJs(font));
  }, [font]);

  // onLoadEnd handler: mark loaded, then run the initial injection.
  const onLoadEnd = useCallback(() => {
    loadedRef.current = true;
    if (font !== 'book') injectFontFace();
    reinject();
  }, [reinject, injectFontFace, font]);

  // A column-count change (a foldable folding or unfolding, a tablet rotating)
  // re-flows the chapter: a page holds `columns` columns, so the same page
  // index would land somewhere else. Rescale it to keep the reading place
  // (one-column page 10 is two-column page 5). Runs before the re-inject below
  // so the injected script already carries the new page.
  const prevColumnsRef = useRef(columns);
  useEffect(() => {
    const prev = prevColumnsRef.current;
    if (prev === columns) return;
    prevColumnsRef.current = columns;
    const scaled = Math.floor((pageRef.current * prev) / columns);
    pageRef.current = scaled;
    setPage(scaled);
  }, [columns]);

  // A theme / font / scroll-mode switch recolors the live EPUB surface without
  // waiting for a reload. Guarded on `loadedRef` so we never inject into a
  // not-yet-loaded document. `page` is intentionally read via `pageRef` (see
  // above) so this does not re-fire on page turns.
  useEffect(() => {
    if (loadedRef.current) reinject();
  }, [palette, fontScale, lineHeight, scrollMode, columns, reinject]);

  // A resize that keeps the column count (Split View / Stage Manager divider,
  // split-screen) changes the WebView's size without changing any dependency
  // above: lay the chapter out again at the new size, keeping the page.
  const win = useWindowDimensions();
  useResizeReinject(win.width, win.height, () => loadedRef.current, reinject);

  // A font switch installs (or removes) the face in the live document; the
  // re-inject above already swapped the font-family rule.
  const fontRef = useRef(font);
  useEffect(() => {
    if (fontRef.current === font) return;
    fontRef.current = font;
    if (loadedRef.current) injectFontFace();
  }, [font, injectFontFace]);

  // A page turn within the item moves the column strip in the live document
  // (a changed `injectedJavaScript` prop only runs on the next load).
  useEffect(() => {
    if (!loadedRef.current || scrollMode) return;
    webRef.current?.injectJavaScript(pageTurnJs(page));
  }, [page, scrollMode, columns]);

  const commitAt = useCallback(
    (sIdx: number, pInItem: number, count: number) => {
      const pos = spineToPosition(sIdx, pInItem, count, spineCount);
      // Integers only: mobile never writes a fractional pageInItem or scrollFrac.
      commit(pos, epubLocator(sIdx, pInItem));
    },
    [commit, spineCount],
  );

  // Paging back into the previous item lands on its LAST page once that
  // item's page count arrives.
  const landAtEndRef = useRef(false);
  // A jump into an item at a page beyond page 0 applies once its count arrives.
  const pendingPageRef = useRef<number | null>(seedPage > 0 ? seedPage : null);

  const reload = useCallback(() => {
    // The remounted document re-measures, then lands on the page we were on.
    pendingPageRef.current = pageRef.current > 0 ? pageRef.current : null;
    loadedRef.current = false;
    setCrashed(false);
    setGeneration((g) => g + 1);
  }, []);

  const goPage = useCallback(
    (next: number) => {
      if (next < 0) {
        // Page back past the start → previous spine item (land on its last page,
        // resolved once its page count arrives).
        if (spineIdx > 0) {
          const prev = spineIdx - 1;
          landAtEndRef.current = true;
          setSpineIdx(prev);
          setPage(0);
          onSpineChange?.(prev);
          commitAt(prev, 0, 1);
        }
        return;
      }
      if (next >= pageCount) {
        // Page forward past the end → next spine item, or the end of the book.
        if (spineIdx < spineCount - 1) {
          const nxt = spineIdx + 1;
          setSpineIdx(nxt);
          setPage(0);
          onSpineChange?.(nxt);
          commitAt(nxt, 0, 1);
        } else {
          commit(1, epubLocator(spineIdx, Math.max(0, pageCount - 1)));
          onFinished?.();
        }
        return;
      }
      setPage(next);
      commitAt(spineIdx, next, pageCount);
    },
    [spineIdx, spineCount, pageCount, commitAt, onSpineChange, commit, onFinished],
  );

  // A new spine item reloads the document, so the loaded flag must reset until
  // the next onLoadEnd. Keyed on the resource href that drives `source.uri`.
  useEffect(() => {
    loadedRef.current = false;
  }, [href]);

  // React to a parent TOC jump: load the requested spine item, reset to its
  // first page, report the change, and commit progress. Only acts on an
  // in-range index that differs from the current one (so re-rendering with the
  // same value is a no-op). Deliberately keyed on `requestedSpineIdx` alone so a
  // new jump request is what fires it — the current `spineIdx`/`commitAt` are
  // read through refs to avoid re-running on every page turn / commit identity
  // change.
  const jumpRef = useRef({ spineIdx, page, commitAt, onSpineChange, requestedPage });
  jumpRef.current = { spineIdx, page, commitAt, onSpineChange, requestedPage };
  useEffect(() => {
    if (requestedSpineIdx == null) return;
    const target = Math.min(Math.max(0, requestedSpineIdx), spineCount - 1);
    const {
      spineIdx: curIdx,
      page: curPage,
      commitAt: commitNow,
      onSpineChange: report,
      requestedPage: wantPage,
    } = jumpRef.current;
    const wanted = Math.max(0, Math.floor(wantPage));
    if (target === curIdx) {
      if (wanted !== curPage) {
        setPage(wanted);
        commitNow(target, wanted, 1);
      }
      // Acknowledge so the parent clears the request (a later jump to the
      // same item still registers as a change).
      report?.(target);
      return;
    }
    pendingPageRef.current = wanted > 0 ? wanted : null;
    setSpineIdx(target);
    setPage(0);
    report?.(target);
    commitNow(target, wanted, 1);
  }, [requestedSpineIdx, spineCount]);

  // Tell the parent where we are (rail, bookmarks).
  useEffect(() => {
    onPageChange?.(page, pageCount);
  }, [page, pageCount, onPageChange]);

  // Find a footnote / anchor in the laid-out chapter and report its page.
  const showFragment = useCallback(
    (fragment: string) => {
      webRef.current?.injectJavaScript(`(function(){
        var f=${JSON.stringify(fragment)};
        var el=document.getElementById(f)||(document.getElementsByName(f)||[])[0];
        if(!el) return;
        if(${scrollMode ? 'true' : 'false'}){ el.scrollIntoView(); return; }
        var vw=window.innerWidth, step=vw;
        var x=el.getBoundingClientRect().left+${pageRef.current}*step;
        window.ReactNativeWebView.postMessage(JSON.stringify({type:'fragmentPage',page:Math.max(0,Math.floor(x/step))}));
      })();true;`);
    },
    [scrollMode, columns],
  );

  // A link tapped in the chapter: another chapter or footnote is a jump; an
  // http(s) address opens in the browser once the user agrees; anything else
  // (data:, javascript:, file:, links to non-chapter files) does nothing.
  const routeLink = useCallback(
    (linkHref: string) => {
      const route = routeEpubLink(
        linkHref,
        // A refused chapter still resolves its links where the server would.
        chapterEntry ?? epubEntryPath(manifest.opfDir, href.split('#')[0] ?? ''),
        spineEntries,
      );
      if (route.kind === 'web') {
        setLinkUrl(route.url);
        return;
      }
      if (route.kind !== 'internal') return;
      if (route.spineIdx === spineIdx) {
        if (route.fragment) showFragment(route.fragment);
        return;
      }
      pendingFragmentRef.current = route.fragment;
      setSpineIdx(route.spineIdx);
      setPage(0);
      onSpineChange?.(route.spineIdx);
      commitAt(route.spineIdx, 0, 1);
    },
    [
      chapterEntry,
      manifest.opfDir,
      href,
      spineEntries,
      spineIdx,
      showFragment,
      onSpineChange,
      commitAt,
    ],
  );

  const onMessage = useCallback(
    (e: WebViewMessageEvent) => {
      let msg: WebViewMsg;
      try {
        msg = JSON.parse(e.nativeEvent.data) as WebViewMsg;
      } catch {
        return;
      }
      if (msg.type === 'pageCount') {
        const count = Math.max(1, msg.count);
        setPageCount(count);
        if (landAtEndRef.current) {
          landAtEndRef.current = false;
          setPage(count - 1);
        } else if (pendingPageRef.current !== null) {
          setPage(Math.min(pendingPageRef.current, count - 1));
          pendingPageRef.current = null;
        } else {
          // A resumed page past this layout's count (bigger font) clamps.
          setPage((p) => Math.min(p, count - 1));
        }
        if (pendingFragmentRef.current) {
          const fragment = pendingFragmentRef.current;
          pendingFragmentRef.current = null;
          showFragment(fragment);
        }
      } else if (msg.type === 'link') {
        routeLink(msg.href);
      } else if (msg.type === 'fragmentPage') {
        const p = Math.max(0, Math.min(Math.floor(msg.page), pageCount - 1));
        setPage(p);
        commitAt(spineIdx, p, pageCount);
      } else if (msg.type === 'fontReady') {
        // The face loaded after the first measure: lay the pages out again.
        reinject();
      } else if (msg.type === 'tap') {
        if (msg.action === 'next') goPage(page + 1);
        else if (msg.action === 'prev') goPage(page - 1);
        else onToggleChrome();
      }
    },
    [
      goPage,
      page,
      onToggleChrome,
      reinject,
      showFragment,
      routeLink,
      pageCount,
      spineIdx,
      commitAt,
    ],
  );

  return (
    <View testID="reader-epub" style={{ flex: 1, backgroundColor: palette.page }}>
      {/* Explicit object generic: react-native-webview 13.16.2+ defaults it to
          undefined, which collapses WebViewProps & P to never. */}
      {crashed ? (
        <View
          testID="reader-epub-crashed"
          style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 16 }}
        >
          <Text style={{ fontFamily: fonts.sans.regular, color: palette.ink, textAlign: 'center' }}>
            The reader stopped, likely because the book needs more memory than is available.
          </Text>
          <Pressable
            testID="reader-epub-reload"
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
      ) : (
        <WebView<object>
          key={generation}
          ref={webRef}
          source={source}
          injectedJavaScript={injectedJavaScript}
          onMessage={onMessage}
          onLoadEnd={onLoadEnd}
          onError={onLoadError}
          onHttpError={onLoadError}
          onRenderProcessGone={onProcessGone}
          onContentProcessDidTerminate={onProcessGone}
          scrollEnabled={scrollMode}
          style={{ flex: 1, backgroundColor: palette.page }}
          onShouldStartLoadWithRequest={onShouldStartLoad}
          // window.open from a book never opens anything.
          onOpenWindow={() => undefined}
          {...(offlineUri !== null
            ? {
                // An offline copy is a folder of files: allow file:// loads
                // for this book only (iOS read access is its epub/ folder;
                // Android allows file loads but no cross-file XHR).
                originWhitelist: ['file://*', 'http://*', 'https://*'],
                allowFileAccess: true,
                allowFileAccessFromFileURLs: false,
                allowUniversalAccessFromFileURLs: false,
                ...(Platform.OS === 'ios'
                  ? { allowingReadAccessToURL: toFileUri(offlineDir ?? '') }
                  : {}),
              }
            : {})}
        />
      )}
      <ExternalLinkSheet url={linkUrl} onClose={() => setLinkUrl(null)} />
    </View>
  );
}
