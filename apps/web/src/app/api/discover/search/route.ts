import { NextResponse } from 'next/server';
import { z } from 'zod';
import { CONTENT_TYPES, type ContentType } from '@/server/content-type';
import { searchDiscover } from '@/server/discover/search';
import { searchProvidersSetting } from '@/server/db/settings/search-providers';
import { searchSuwayomi } from '@/server/discover/suwayomi';
import { prepareSuwayomiRequest } from '@/server/discover/suwayomi-request';
import { METADATA_PROVIDERS, providerServes, restrictProviders } from '@/server/discover/providers';
import {
  providerErrorMessage,
  redactErrorMap,
  type DiscoverProviderError,
} from '@/server/discover/provider-errors';

export type { DiscoverResult, DiscoverProviderError } from '@/server/discover/search';
export type { NotConfiguredProvider } from '@/server/discover/not-configured';

export const dynamic = 'force-dynamic';

const DISCOVER_CONTENT_TYPES = ['all', ...CONTENT_TYPES] as const;

const SearchQuery = z.object({
  q: z.string().min(1),
  contentType: z.enum(DISCOVER_CONTENT_TYPES).optional().default('all'),
  provider: z
    .enum(['all', ...METADATA_PROVIDERS, 'suwayomi'])
    .optional()
    .default('all'),
  sourceId: z.string().min(1).optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
});

export async function GET(req: Request): Promise<NextResponse> {
  const url = new URL(req.url);
  const rawParams = {
    q: url.searchParams.get('q') ?? undefined,
    contentType: url.searchParams.get('contentType') ?? undefined,
    provider: url.searchParams.get('provider') ?? undefined,
    sourceId: url.searchParams.get('sourceId') ?? undefined,
    page: url.searchParams.get('page') ?? undefined,
  };

  const parsed = SearchQuery.safeParse(rawParams);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'invalid query', detail: parsed.error.message },
      { status: 400 },
    );
  }

  const { q, contentType, provider, sourceId, page } = parsed.data;
  const startMs = Date.now();

  // Loaded once per request and threaded through every fan-out path so a
  // toggled-off provider's fn is never reached.
  let providers = await searchProvidersSetting.get();

  if (provider === 'suwayomi') {
    const prep = await prepareSuwayomiRequest(req, { contentType, sourceId });
    if (!prep.ok) return prep.response;
    const { conn, settings, sources } = prep.ctx;
    const out = await searchSuwayomi({
      conn,
      q,
      page,
      sourceId,
      preferred: settings.preferredSources,
      sources,
    });
    // Per-source failures, named by source (the `errors` map keys them by id).
    const providerErrors: DiscoverProviderError[] = Object.entries(out.errors).map(
      ([key, message]) => {
        const id = key.replace(/^suwayomi:/, '');
        const name = sources.find((s) => s.id === id)?.displayName ?? id;
        return {
          provider: 'suwayomi',
          contentType: null,
          message: `${name}: ${providerErrorMessage(message)}`,
        };
      },
    );
    return NextResponse.json({
      results: out.results,
      tookMs: Date.now() - startMs,
      providerErrors,
      ...(Object.keys(out.errors).length > 0 ? { errors: redactErrorMap(out.errors) } : {}),
      ...(out.hasNextPage !== undefined ? { hasNextPage: out.hasNextPage } : {}),
    });
  }
  if (provider !== 'all') {
    if (!providerServes(provider, contentType)) {
      return NextResponse.json(
        { error: 'provider does not serve this content type' },
        { status: 400 },
      );
    }
    if (!providers[provider]) {
      return NextResponse.json({ error: 'provider disabled' }, { status: 400 });
    }
    providers = restrictProviders(providers, provider);
  }

  const { results, errors, providerErrors, notConfigured } = await searchDiscover(
    q,
    contentType as ContentType | 'all',
    providers,
  );
  const tookMs = Date.now() - startMs;
  return NextResponse.json({
    results,
    tookMs,
    providerErrors,
    notConfigured,
    ...(Object.keys(errors).length > 0 ? { errors: redactErrorMap(errors) } : {}),
  });
}
