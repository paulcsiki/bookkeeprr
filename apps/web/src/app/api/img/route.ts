import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { NextResponse } from 'next/server';
import { getImageCacheDir, imageCacheSetting } from '@/server/db/settings/library';
import {
  ALLOWED_IMAGE_HOSTS,
  isAllowlistedImageHost,
  isCfGatedImageHost,
  upstreamImageHeaders,
} from '@/server/images/allowlist';
import { clearanceForHost, invalidateClearance } from '@/server/images/cf-clearance';

export const dynamic = 'force-dynamic';

/** Map an upstream content-type (or fall back to the URL) to a file extension. */
function extFor(contentType: string, url: string): string {
  const ct = contentType.toLowerCase();
  if (ct.startsWith('image/jpeg') || ct.startsWith('image/jpg')) return '.jpg';
  if (ct.startsWith('image/png')) return '.png';
  if (ct.startsWith('image/webp')) return '.webp';
  if (ct.startsWith('image/avif')) return '.avif';
  if (ct.startsWith('image/gif')) return '.gif';
  const m = /\.(jpe?g|png|webp|avif|gif)(?:[?#]|$)/i.exec(url);
  if (m) return `.${m[1]!.toLowerCase().replace('jpeg', 'jpg')}`;
  return '.img';
}

const CACHE_CONTROL = 'public, max-age=604800, immutable';

/** Raster image types the proxy serves. Anything else (SVG, HTML, ...) is refused. */
const RASTER_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
];

function isRasterType(contentType: string): boolean {
  const ct = contentType.split(';')[0]!.trim().toLowerCase();
  return RASTER_TYPES.includes(ct);
}

/** Largest upstream body the proxy will read (covers are far smaller). */
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_REDIRECTS = 5;

/**
 * Headers on every image response: the bytes come from third-party hosts, so
 * the browser must never sniff them into something else or run anything if
 * the URL is opened directly.
 */
function imageHeaders(contentType: string): Record<string, string> {
  return {
    'content-type': contentType,
    'cache-control': CACHE_CONTROL,
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'; sandbox",
  };
}

/** A redirect may land on an allowlisted host or a subdomain of one. */
function isAllowedRedirectHost(host: string): boolean {
  if (isAllowlistedImageHost(host)) return true;
  for (const h of ALLOWED_IMAGE_HOSTS) if (host.endsWith(`.${h}`)) return true;
  return false;
}

/**
 * Fetch with redirects followed by hand so every hop is re-checked against
 * the allowlist (https only). Returns null when a hop is refused.
 */
async function fetchChecked(
  url: string,
  headersFor: (host: string) => Record<string, string>,
): Promise<Response | null> {
  let current = new URL(url);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetch(current.toString(), {
      headers: headersFor(current.host),
      redirect: 'manual',
    });
    if (res.status < 300 || res.status >= 400 || res.status === 304) return res;
    const location = res.headers.get('location');
    if (!location) return res;
    let next: URL;
    try {
      next = new URL(location, current);
    } catch {
      return null;
    }
    if (next.protocol !== 'https:' || !isAllowedRedirectHost(next.host)) return null;
    current = next;
  }
  return null;
}

/** Read the body, giving up (null) once it exceeds {@link MAX_IMAGE_BYTES}. */
async function readCapped(res: Response): Promise<Uint8Array | null> {
  const declared = Number(res.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > MAX_IMAGE_BYTES) return null;
  if (!res.body) return new Uint8Array(await res.arrayBuffer());
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_IMAGE_BYTES) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

/**
 * Fetch a Cloudflare-gated image directly using the clearance (cf_clearance
 * cookie + matching User-Agent) obtained for its host via FlareSolverr. The
 * clearance is UA- and IP-bound, so we send the solved UA verbatim instead of
 * the default bookkeeprr UA. On a 403 the clearance has gone stale: drop it and
 * re-solve once. Returns null when no clearance is available (FlareSolverr off
 * or solve failed) or a redirect is refused; the caller responds 502 and the
 * cover falls back to a tint.
 */
async function fetchCfGated(url: string, host: string): Promise<Response | null> {
  const clearance = await clearanceForHost(host);
  if (!clearance) return null;

  const withClearance =
    (c: { userAgent: string; cookie: string }) =>
    (h: string): Record<string, string> =>
      h === host
        ? { ...upstreamImageHeaders(h), 'user-agent': c.userAgent, cookie: c.cookie }
        : upstreamImageHeaders(h);
  const res = await fetchChecked(url, withClearance(clearance));
  if (!res || res.status !== 403) return res;

  // Stale clearance - invalidate, re-solve, retry once.
  invalidateClearance(host);
  const fresh = await clearanceForHost(host);
  if (!fresh) return res;
  return fetchChecked(url, withClearance(fresh));
}

function contentTypeForExt(ext: string): string {
  switch (ext) {
    case '.jpg':
      return 'image/jpeg';
    case '.png':
      return 'image/png';
    case '.webp':
      return 'image/webp';
    case '.avif':
      return 'image/avif';
    case '.gif':
      return 'image/gif';
    default:
      return 'application/octet-stream';
  }
}

/**
 * Image proxy for external cover art. Browsers load `/api/img?u=<url>`; the
 * server fetches the allowlisted upstream and streams it back. Used to dodge
 * MangaDex's hotlink placeholder (see {@link upstreamImageHeaders}) and to give
 * us a single point to control caching + headers for cover images.
 *
 * When the image cache setting is enabled, fetched bytes are persisted to disk
 * (content-addressed by sha256 of the URL) and served from disk on subsequent
 * requests without hitting the upstream.
 */
export async function GET(req: Request): Promise<Response> {
  const target = new URL(req.url).searchParams.get('u');
  if (!target) return new NextResponse('missing u', { status: 400 });

  let parsed: URL;
  try {
    parsed = new URL(target);
  } catch {
    return new NextResponse('bad url', { status: 400 });
  }
  if (parsed.protocol !== 'https:' || !isAllowlistedImageHost(parsed.host)) {
    return new NextResponse('forbidden host', { status: 403 });
  }

  const { enabled } = await imageCacheSetting.get();
  const hash = createHash('sha256').update(target).digest('hex');

  // Cache HIT: serve from disk without touching the upstream. The extension is
  // unknown without the upstream content-type, so probe the candidate exts.
  if (enabled) {
    const dir = await getImageCacheDir();
    for (const ext of ['.jpg', '.png', '.webp', '.avif', '.gif']) {
      const file = join(dir, hash + ext);
      try {
        const bytes = await readFile(file);
        return new NextResponse(new Uint8Array(bytes), {
          status: 200,
          headers: imageHeaders(contentTypeForExt(ext)),
        });
      } catch {
        // not this ext — keep probing
      }
    }
  }

  let upstream: Response;
  try {
    if (isCfGatedImageHost(parsed.host)) {
      const res = await fetchCfGated(parsed.toString(), parsed.host);
      if (!res) return new NextResponse('no cloudflare clearance', { status: 502 });
      upstream = res;
    } else {
      const res = await fetchChecked(parsed.toString(), upstreamImageHeaders);
      if (!res) return new NextResponse('redirect refused', { status: 502 });
      upstream = res;
    }
  } catch {
    return new NextResponse('upstream fetch failed', { status: 502 });
  }
  const contentType = upstream.headers.get('content-type') ?? '';
  if (!upstream.ok || !isRasterType(contentType)) {
    return new NextResponse('upstream error', { status: 502 });
  }

  let bytes: Uint8Array | null;
  try {
    bytes = await readCapped(upstream);
  } catch {
    return new NextResponse('upstream fetch failed', { status: 502 });
  }
  if (bytes === null) return new NextResponse('image too large', { status: 502 });

  // Cover URLs are content-addressed (the filename embeds a hash), so the bytes
  // never change for a given URL - cache hard at the browser + any CDN.
  if (enabled) {
    try {
      const dir = await getImageCacheDir();
      await mkdir(dir, { recursive: true });
      const file = join(dir, hash + extFor(contentType, target));
      // Atomic write: temp file + rename so a partial write is never observable.
      const tmp = `${file}.tmp-${randomBytes(6).toString('hex')}`;
      await writeFile(tmp, bytes);
      await rename(tmp, file);
    } catch (err) {
      // Degrade to pass-through: a cache-write failure must never drop the cover.
      console.warn('[api/img] failed to write cache file, serving pass-through', err);
    }
  }

  return new NextResponse(new Uint8Array(bytes), {
    status: 200,
    headers: imageHeaders(contentType),
  });
}
