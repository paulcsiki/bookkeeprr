// The foliate-js reader document for MOBI / AZW3.
//
// One inline document serves both cases. Online, the bootstrap fetches the
// book from the server with the scoped token. Offline, RN reads the
// downloaded file from disk and streams it to the page in acknowledged base64
// chunks, so the book never crosses the bridge as one string (ML-8) and the
// WebView needs no file access at all: a book is untrusted (torrents), and on
// Android file-from-file access can't be limited to one folder.
//
// Book content never runs scripts: the document's CSP admits only the two app
// scripts by hash, foliate's book frames (`blob:` documents) inherit it, and
// on Android those frames are also sandboxed without `allow-scripts`.

import { FOLIATE_BUNDLE_JS } from '../generated/foliate-bundle';
import { sha256Base64 } from './sha256';

/** What the bootstrap reads from `window.__RD_CFG`. */
export interface FoliateConfig {
  /** Online: the server download route (the scoped token is appended). */
  downloadUrl: string;
  resourceToken: string;
  /** Offline: RN streams the downloaded book to the page in chunks. */
  offline?: boolean | undefined;
  initialFraction: number;
  css: string;
  flow: 'paginated' | 'scrolled';
  /** foliate's header/footer margin (px), clear of the floating chrome. */
  margin: number;
  /** Tablets cap the paginator's columns (1 or 2); 0 leaves foliate's default. */
  columns: number;
}

/**
 * The bootstrap: waits for `window.__RD_CFG`, opens the book, resumes, and
 * bridges nav / settings / relocate over `window.ReactNativeWebView`.
 */
const BOOTSTRAP_JS = `(function(){
  var post = function(m){ try { window.ReactNativeWebView.postMessage(JSON.stringify(m)); } catch(e){} };
  var view = null;

  // Tap zones over the whole surface: left 30% = prev, right 30% = next, middle
  // = toggle chrome. RTL flips prev/next (foliate exposes book.dir).
  function tapAt(x){
    var w = window.innerWidth; if (w <= 0) return;
    var rel = x / w;
    var rtl = view && view.book && view.book.dir === 'rtl';
    var action = rel < 0.3 ? (rtl ? 'next' : 'prev') : (rel > 0.7 ? (rtl ? 'prev' : 'next') : 'toggle');
    post({ type: 'tap', action: action });
  }
  document.addEventListener('click', function(e){ tapAt(e.clientX); }, true);

  // foliate draws each section in its own frame, whose clicks never reach this
  // document: listen in each section document too (links and a selection keep
  // their own meaning) and place the tap by the frame's position.
  function watchSection(doc){
    if (!doc || doc.__rdTap) return;
    doc.__rdTap = true;
    doc.addEventListener('click', function(e){
      if (e.defaultPrevented) return;
      var t = e.target;
      if (t && t.closest && t.closest('a[href]')) return;
      var sel = doc.getSelection && doc.getSelection();
      if (sel && !sel.isCollapsed) return;
      var frame = doc.defaultView && doc.defaultView.frameElement;
      var left = frame ? frame.getBoundingClientRect().left : 0;
      tapAt(left + e.clientX);
    });
  }

  // Commands pushed from RN via injectJavaScript -> window.__rdCmd(...).
  window.__rdCmd = function(cmd){
    if (!view) return;
    try {
      if (cmd.kind === 'next') view.next();
      else if (cmd.kind === 'prev') view.prev();
      else if (cmd.kind === 'goToFraction') view.goToFraction(Math.min(1, Math.max(0, cmd.frac)));
      else if (cmd.kind === 'goToHref') { if (cmd.href) view.goTo(cmd.href); }
      else if (cmd.kind === 'setStyles') { if (view.renderer && view.renderer.setStyles) view.renderer.setStyles(cmd.css); }
      else if (cmd.kind === 'setFlow') { if (view.renderer) view.renderer.setAttribute('flow', cmd.flow); }
      else if (cmd.kind === 'setColumns') { if (view.renderer) view.renderer.setAttribute('max-column-count', String(cmd.columns)); }
      else if (cmd.kind === 'setMargin') { if (view.renderer) view.renderer.setAttribute('margin', cmd.margin + 'px'); }
    } catch(e){}
  };

  // The config arrives before the scripts run (inline or injected); wait for
  // it briefly in case a platform injects it a little later.
  function config(){
    return new Promise(function(resolve, reject){
      var tries = 0;
      (function check(){
        if (window.__RD_CFG) return resolve(window.__RD_CFG);
        if (++tries > 200) return reject(new Error('no reader config'));
        setTimeout(check, 25);
      })();
    });
  }

  // Offline: RN reads the downloaded book from disk and sends it in base64
  // chunks, one at a time: each is decoded on its own (they are encoded
  // separately), kept as a Blob part, and acknowledged before the next comes,
  // so neither side holds more than one chunk of text.
  function readChunks(){
    return new Promise(function(resolve, reject){
      var parts = [];
      window.__rdChunk = function(seq, b64){
        var bin = atob(b64);
        var bytes = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        parts.push(bytes);
        post({ type: 'chunkAck', seq: seq });
      };
      window.__rdChunkEnd = function(){ resolve(new Blob(parts)); parts = []; };
      window.__rdChunkFail = function(){ reject(new Error('local read failed')); };
      post({ type: 'needBytes' });
    });
  }

  async function loadBytes(CFG){
    if (CFG.offline) return await readChunks();
    var url = CFG.downloadUrl;
    if (CFG.resourceToken) {
      url += (url.indexOf('?') === -1 ? '?' : '&') + 'token=' + encodeURIComponent(CFG.resourceToken);
    }
    var res = await fetch(url);
    if (!res.ok) throw new Error('download HTTP ' + res.status);
    return await res.blob();
  }

  (async function(){
    try {
      var CFG = await config();
      var blob = await loadBytes(CFG);
      var el = document.createElement('foliate-view');
      document.body.appendChild(el);
      view = el;
      el.addEventListener('load', function(e){ watchSection(e && e.detail && e.detail.doc); });
      // A link out of the book never opens here (foliate would window.open
      // it, which loads it into this reader): RN asks the user and opens
      // http(s) in the browser; every other scheme is refused there.
      el.addEventListener('external-link', function(e){
        e.preventDefault();
        var href = e && e.detail ? e.detail.href : null;
        if (href != null) post({ type: 'link', href: String(href) });
      });
      el.addEventListener('relocate', function(e){
        var d = e && e.detail ? e.detail : {};
        var f = d.fraction;
        if (typeof f === 'number') {
          var m = { type: 'relocate', fraction: f };
          // location: { current, next, total }, 0-based Kindle-style, present
          // immediately, drives the "{current+1} / {total}" rail readout.
          if (d.location && typeof d.location.total === 'number') m.location = d.location;
          // The TOC entry the reader is in, so the Contents sheet can mark it.
          if (d.tocItem && d.tocItem.href != null) m.tocHref = String(d.tocItem.href);
          post(m);
        }
      });
      await el.open(blob);
      // After open, book.toc is a nested [{ label, href, subitems? }]. Flatten
      // it (depth-tracked) and bridge it so RN can populate the Contents sheet.
      try {
        var toc = el.book && el.book.toc;
        if (toc && toc.length) {
          var entries = [];
          (function walk(items, depth){
            for (var i = 0; i < items.length; i++) {
              var it = items[i];
              if (it && it.label != null && it.href != null) {
                entries.push({ label: String(it.label).trim(), href: String(it.href), depth: depth });
              }
              if (it && it.subitems && it.subitems.length) walk(it.subitems, depth + 1);
            }
          })(toc, 0);
          if (entries.length) post({ type: 'toc', entries: entries });
        }
      } catch (e2) {}
      el.renderer.setAttribute('flow', CFG.flow);
      if (CFG.margin) el.renderer.setAttribute('margin', CFG.margin + 'px');
      if (CFG.columns) el.renderer.setAttribute('max-column-count', String(CFG.columns));
      if (el.renderer.setStyles) el.renderer.setStyles(CFG.css);
      var seed = CFG.initialFraction;
      if (seed > 0) await el.goToFraction(Math.min(1, Math.max(0, seed)));
      else await el.renderer.next();
      post({ type: 'ready' });
    } catch (err) {
      post({ type: 'error', message: String(err && err.message || err) });
    }
  })();
})();`;

/** The script that hands the bootstrap its config (injected, not inline). */
export function foliateConfigJs(cfg: FoliateConfig): string {
  return `window.__RD_CFG = window.__RD_CFG || ${JSON.stringify(cfg)}; true;`;
}

/** foliate's own iframe sandbox, and the one Android gets (no book scripts). */
const FOLIATE_SANDBOX = 'allow-same-origin allow-scripts';
const NO_SCRIPT_SANDBOX = 'allow-same-origin';

/**
 * The foliate bundle as the document embeds it. `sandboxScripts: false` drops
 * `allow-scripts` from the iframes foliate renders book sections in, so a
 * script in a book can't run there at all (Chromium). WebKit needs
 * `allow-scripts` for the reader's own event listeners in those frames (WebKit
 * bug 218086, see foliate-js's README), so iOS keeps it and relies on the CSP.
 */
export function foliateBundle(sandboxScripts: boolean): string {
  const js = FOLIATE_BUNDLE_JS.replace(/\r/g, '');
  return sandboxScripts
    ? js
    : js
        .split(`'${FOLIATE_SANDBOX}'`)
        .join(`'${NO_SCRIPT_SANDBOX}'`)
        .split(`"${FOLIATE_SANDBOX}"`)
        .join(`"${NO_SCRIPT_SANDBOX}"`);
}

/** The bootstrap script text (as hashed by the CSP). */
export const FOLIATE_BOOTSTRAP_JS = BOOTSTRAP_JS.replace(/\r/g, '');

/**
 * The document's policy. Only the two app scripts run (by hash), so no script
 * in a book runs: foliate's book frames are `blob:` documents, which inherit
 * this policy. Book content may load styles, images, fonts and media from
 * `blob:`/`data:`; the only network the page may reach is the server the book
 * is fetched from online (`connect`), nothing at all offline.
 */
export function foliateCsp(scriptHashes: string[], connect: string | null): string {
  const scripts = scriptHashes.map((h) => `'sha256-${h}'`).join(' ');
  return [
    "default-src 'none'",
    `script-src ${scripts}`,
    "style-src 'unsafe-inline' blob: data:",
    'img-src blob: data:',
    'font-src blob: data:',
    'media-src blob: data:',
    'frame-src blob:',
    'child-src blob:',
    `connect-src blob: data:${connect ? ` ${connect}` : ''}`,
    "base-uri 'none'",
    "form-action 'none'",
    "object-src 'none'",
  ].join('; ');
}

const built = new Map<string, string>();

/**
 * The reader document: the foliate bundle (which registers `<foliate-view>`)
 * and the bootstrap, under `foliateCsp`. The config is injected by RN before
 * the scripts run (and again on load as a backup); the bootstrap waits for it.
 * `connect` is the server origin online, null offline.
 */
export function buildFoliateHtml(opts: {
  sandboxScripts: boolean;
  connect: string | null;
}): string {
  const key = `${opts.sandboxScripts ? 1 : 0}|${opts.connect ?? ''}`;
  const hit = built.get(key);
  if (hit !== undefined) return hit;
  const bundle = foliateBundle(opts.sandboxScripts);
  const csp = foliateCsp([sha256Base64(bundle), sha256Base64(FOLIATE_BOOTSTRAP_JS)], opts.connect);
  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="${csp}" />
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
<meta name="referrer" content="no-referrer" />
<style>
  html, body { margin: 0; padding: 0; height: 100%; overflow: hidden; }
  foliate-view { display: block; width: 100%; height: 100vh; }
</style>
<script>${bundle}</script>
</head>
<body>
<script>${FOLIATE_BOOTSTRAP_JS}</script>
</body>
</html>`;
  built.set(key, html);
  return html;
}

/** Bytes per chunk of the offline book stream: 1 MiB, a multiple of 3. */
export const BOOK_CHUNK_BYTES = 3 * 349_525;
