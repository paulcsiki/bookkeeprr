import { NextResponse } from 'next/server';
import { requireAdmin } from '@/server/auth/require-admin';
import { getSeries } from '@/server/db/series';
import { isSuwayomiConfigured, suwayomiSetting } from '@/server/db/settings/suwayomi';
import { searchProvidersSetting } from '@/server/db/settings/search-providers';
import { findLinkByManga } from '@/server/db/suwayomi-links';
import { restrictProviders } from '@/server/discover/providers';
import { matchLibrary, type LibraryMatch } from '@/server/discover/library-match';
import { searchDiscover, type DiscoverResult } from '@/server/discover/search';
import { SuwayomiMatchQuery } from '@/server/openapi/schemas/suwayomi';

export const dynamic = 'force-dynamic';

const MAX_CANDIDATES = 8;

/**
 * Metadata candidates for a Suwayomi manga being added: the matching metadata
 * providers searched by title, each marked with the library series it already
 * is, plus the series this manga is already linked to. Admin only.
 */
export async function GET(req: Request): Promise<Response> {
  const admin = await requireAdmin(req);
  if ('status' in admin) {
    return NextResponse.json({ message: admin.message }, { status: admin.status });
  }
  const parsed = SuwayomiMatchQuery.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'invalid query', detail: parsed.error.message },
      { status: 400 },
    );
  }
  const { contentType, q, sourceId, mangaId } = parsed.data;
  if (!isSuwayomiConfigured(await suwayomiSetting.get())) {
    return NextResponse.json({ error: 'Suwayomi is not configured' }, { status: 409 });
  }

  const settings = await searchProvidersSetting.get();
  const providers = restrictProviders(
    settings,
    contentType === 'comic' ? 'comicvine' : ['anilist', 'mal', 'mangadex'],
  );
  const { results } = await searchDiscover(q, contentType, providers);

  const candidates: { result: DiscoverResult; library: LibraryMatch | null }[] = await Promise.all(
    results.slice(0, MAX_CANDIDATES).map(async (result) => ({
      result,
      library: await matchLibrary({
        contentType,
        title: result.title,
        anilistId: result.sources?.anilist ?? null,
        malId: result.sources?.mal ?? null,
        mangadexId: result.sources?.mangadex ?? null,
        comicvineId: result.sources?.comicvine ?? null,
      }),
    })),
  );

  let linkedSeries: { seriesId: number; title: string } | null = null;
  if (sourceId !== undefined && mangaId !== undefined) {
    const link = await findLinkByManga(sourceId, mangaId);
    if (link) {
      const s = await getSeries(link.seriesId);
      linkedSeries = {
        seriesId: link.seriesId,
        title: s?.titleEnglish ?? s?.titleRomaji ?? s?.titleNative ?? link.mangaTitle,
      };
    }
  }
  return NextResponse.json({ candidates, linkedSeries });
}
