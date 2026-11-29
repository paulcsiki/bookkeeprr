import { publicUrlSetting } from '@/server/db/settings/public-url';

function firstValue(h: string | null): string | null {
  if (h === null) return null;
  const v = h.split(',')[0]?.trim() ?? '';
  return v === '' ? null : v;
}

/**
 * The externally visible origin (no trailing slash). Order: configured public
 * URL, then X-Forwarded-Proto (default http) + X-Forwarded-Host (falling back
 * to Host, since nginx's common setup forwards only the proto), then the
 * request URL's own origin.
 */
export async function resolvePublicOrigin(req: Request): Promise<string> {
  const configured = (await publicUrlSetting.get()).url;
  if (configured !== null) {
    try {
      return new URL(configured).origin;
    } catch {
      // fall through to header-based detection
    }
  }
  const proto = firstValue(req.headers.get('x-forwarded-proto'));
  const host =
    firstValue(req.headers.get('x-forwarded-host')) ?? firstValue(req.headers.get('host'));
  if (host !== null) return `${proto ?? 'http'}://${host}`;
  return new URL(req.url).origin;
}

export function mcpResourceUrl(origin: string): string {
  return `${origin}/api/mcp`;
}
