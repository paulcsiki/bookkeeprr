import { NextResponse } from 'next/server';
import type { ContentType } from '@/server/content-type';
import { requireAdmin } from '@/server/auth/require-admin';
import { comicVineApiKeySetting, isComicVineConfigured } from '@/server/db/settings/comicvine';
import { flaresolverrSetting, isFlaresolverrConfigured } from '@/server/db/settings/flaresolverr';
import { isMalConfigured, malClientIdSetting } from '@/server/db/settings/mal';
import { searchProvidersSetting } from '@/server/db/settings/search-providers';
import { isSuwayomiConfigured, suwayomiSetting, toConnection } from '@/server/db/settings/suwayomi';
import { listSources, SuwayomiError, withoutLocalSource } from '@/server/integrations/suwayomi';
import {
  PROVIDER_CONTENT_TYPES,
  type DiscoverProvider,
  type MetadataProvider,
} from '@/server/discover/providers';

export const dynamic = 'force-dynamic';

export interface DiscoverSource {
  id: DiscoverProvider;
  label: string;
  configured: boolean;
  /** The Search Providers setting; a disabled provider is skipped by search. */
  enabled: boolean;
  contentTypes: ContentType[];
}

export type SuwayomiDiscoverSource = {
  id: string;
  displayName: string;
  lang: string;
  isNsfw: boolean;
  supportsLatest: boolean;
  /** Index in the saved preferred list; null when not preferred. */
  preferredRank: number | null;
};

const LABELS: Record<MetadataProvider, string> = {
  anilist: 'AniList',
  mal: 'MyAnimeList',
  mangadex: 'MangaDex',
  comicvine: 'ComicVine',
  openlibrary: 'OpenLibrary',
  audnex: 'Audnex',
  novelupdates: 'NovelUpdates',
};

async function suwayomiSources(
  req: Request,
): Promise<{ sources: SuwayomiDiscoverSource[]; error?: string } | undefined> {
  const admin = await requireAdmin(req);
  if ('status' in admin) return undefined;
  const settings = await suwayomiSetting.get();
  if (!isSuwayomiConfigured(settings)) return undefined;
  try {
    const sources = withoutLocalSource(await listSources(toConnection(settings)));
    return {
      sources: sources.map((s) => {
        const rank = settings.preferredSources.findIndex((p) => p.id === s.id);
        return {
          id: s.id,
          displayName: s.displayName,
          lang: s.lang,
          isNsfw: s.isNsfw,
          supportsLatest: s.supportsLatest,
          preferredRank: rank === -1 ? null : rank,
        };
      }),
    };
  } catch (err) {
    const error =
      err instanceof SuwayomiError
        ? err.message
        : `Suwayomi request failed: ${(err as Error).message}`;
    return { sources: [], error };
  }
}

export async function GET(req: Request): Promise<NextResponse> {
  const [comicVineApiKey, malClientId, flaresolverr, providers] = await Promise.all([
    comicVineApiKeySetting.get(),
    malClientIdSetting.get(),
    flaresolverrSetting.get(),
    searchProvidersSetting.get(),
  ]);
  const configured: Record<MetadataProvider, boolean> = {
    anilist: true,
    mal: isMalConfigured(malClientId),
    mangadex: true,
    comicvine: isComicVineConfigured(comicVineApiKey),
    openlibrary: true,
    audnex: true,
    novelupdates: isFlaresolverrConfigured(flaresolverr),
  };
  const sources: DiscoverSource[] = (Object.keys(LABELS) as MetadataProvider[]).map((id) => ({
    id,
    label: LABELS[id],
    configured: configured[id],
    enabled: providers[id],
    contentTypes: PROVIDER_CONTENT_TYPES[id],
  }));
  const suwayomi = await suwayomiSources(req);
  return NextResponse.json({ sources, ...(suwayomi ? { suwayomi } : {}) });
}
