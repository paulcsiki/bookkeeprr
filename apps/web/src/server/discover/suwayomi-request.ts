import { NextResponse } from 'next/server';
import type { ContentType } from '@/server/content-type';
import { requireAdmin } from '@/server/auth/require-admin';
import { suwayomiSetting, isSuwayomiConfigured, toConnection } from '@/server/db/settings/suwayomi';
import {
  listSources,
  withoutLocalSource,
  SuwayomiError,
  type SuwayomiConnection,
} from '@/server/integrations/suwayomi';
import { providerServes } from '@/server/discover/providers';

type InstalledSource = Awaited<ReturnType<typeof listSources>>[number];

export type SuwayomiRequestContext = {
  conn: SuwayomiConnection;
  settings: Awaited<ReturnType<typeof suwayomiSetting.get>>;
  /** Installed sources, Local source excluded. */
  sources: InstalledSource[];
  /** The validated source for `sourceId`, when one was given. */
  source?: InstalledSource;
};

/**
 * Shared preamble for every Discover route that talks to Suwayomi: admin only
 * (403), configured (409), content type served (400), and `sourceId` (when
 * given or required) must be an installed non-Local source (400).
 */
export async function prepareSuwayomiRequest(
  req: Request,
  opts: {
    contentType: ContentType | 'all';
    sourceId?: string | undefined;
    requireSource?: boolean;
  },
): Promise<{ ok: true; ctx: SuwayomiRequestContext } | { ok: false; response: NextResponse }> {
  const fail = (body: Record<string, string>, status: number) => ({
    ok: false as const,
    response: NextResponse.json(body, { status }),
  });

  const auth = await requireAdmin(req);
  if ('status' in auth) return fail({ message: auth.message }, auth.status);
  const settings = await suwayomiSetting.get();
  if (!isSuwayomiConfigured(settings)) return fail({ error: 'Suwayomi is not configured' }, 409);
  if (!providerServes('suwayomi', opts.contentType)) {
    return fail({ error: 'provider does not serve this content type' }, 400);
  }
  if (opts.requireSource && opts.sourceId === undefined) {
    return fail({ error: 'sourceId is required' }, 400);
  }
  const conn = toConnection(settings);
  let sources: InstalledSource[];
  try {
    sources = withoutLocalSource(await listSources(conn));
  } catch (err) {
    const message =
      err instanceof SuwayomiError
        ? err.message
        : `Suwayomi request failed: ${(err as Error).message}`;
    return fail({ error: message }, 502);
  }
  let source: InstalledSource | undefined;
  if (opts.sourceId !== undefined) {
    source = sources.find((s) => s.id === opts.sourceId);
    if (!source) return fail({ error: 'unknown Suwayomi source' }, 400);
  }
  return { ok: true, ctx: { conn, settings, sources, ...(source ? { source } : {}) } };
}
