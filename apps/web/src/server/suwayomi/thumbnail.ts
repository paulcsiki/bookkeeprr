import { NextResponse } from 'next/server';
import { toConnection, type SuwayomiSettings } from '@/server/db/settings/suwayomi';
import { fetchBinaryWithType } from '@/server/integrations/suwayomi';

/** The only Suwayomi path a thumbnail may be read from. */
export const THUMBNAIL_PATH = /^\/api\/v1\/manga\/\d+\/thumbnail$/;

/**
 * Resolve `u` (a path or an absolute URL) against the configured Suwayomi base
 * URL and accept only a manga thumbnail on that same origin. Returns the
 * absolute URL without its query string, or null.
 */
export function resolveThumbnail(u: string, baseUrl: string): string | null {
  try {
    const base = new URL(`${baseUrl.replace(/\/+$/, '')}/`);
    const parsed = new URL(u, base);
    if (parsed.origin !== base.origin) return null;
    if (!THUMBNAIL_PATH.test(parsed.pathname)) return null;
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return null;
  }
}

/**
 * Fetch a resolved thumbnail (see `resolveThumbnail`) with the stored Suwayomi
 * credentials and stream it back: image/* only, no sniffing, sandboxed, cached
 * privately for a day. 502 when Suwayomi fails or does not return an image.
 */
export async function streamThumbnail(
  settings: SuwayomiSettings,
  target: string,
): Promise<Response> {
  try {
    const { bytes, contentType } = await fetchBinaryWithType(
      toConnection(settings),
      target,
      // A redirect must stay on a thumbnail path too (same origin is enforced by the fetcher).
      { allowRedirect: (next) => THUMBNAIL_PATH.test(next.pathname) },
    );
    if (!contentType || !contentType.toLowerCase().startsWith('image/')) {
      return NextResponse.json({ error: 'Suwayomi did not return an image' }, { status: 502 });
    }
    return new Response(bytes as BodyInit, {
      status: 200,
      headers: {
        'content-type': contentType,
        'cache-control': 'private, max-age=86400',
        // A hostile source may serve SVG: stop sniffing and block script if the
        // image URL is opened directly on this origin.
        'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'none'; sandbox",
      },
    });
  } catch {
    // SuwayomiError messages can carry the upstream URL; never echo them.
    return NextResponse.json({ error: 'Suwayomi thumbnail request failed' }, { status: 502 });
  }
}
