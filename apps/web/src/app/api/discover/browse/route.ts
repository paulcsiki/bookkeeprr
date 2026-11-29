import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getBrowseRowsWithErrors } from '@/server/discover/browse';
import { CONTENT_TYPES } from '@/server/content-type';
import { METADATA_PROVIDERS, providerServes } from '@/server/discover/providers';
import { browseSuwayomiRows } from '@/server/discover/suwayomi';
import { prepareSuwayomiRequest } from '@/server/discover/suwayomi-request';
import { providerErrorMessage } from '@/server/discover/provider-errors';

export const dynamic = 'force-dynamic';

const QuerySchema = z.object({
  contentType: z.enum(CONTENT_TYPES).optional().default('manga'),
  provider: z
    .enum(['all', ...METADATA_PROVIDERS, 'suwayomi'])
    .optional()
    .default('all'),
  sourceId: z.string().min(1).optional(),
});

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const url = new URL(req.url);
    const parsed = QuerySchema.safeParse({
      contentType: url.searchParams.get('contentType') ?? undefined,
      provider: url.searchParams.get('provider') ?? undefined,
      sourceId: url.searchParams.get('sourceId') ?? undefined,
    });
    if (!parsed.success) {
      return NextResponse.json({ error: 'invalid query' }, { status: 400 });
    }
    const { contentType, provider, sourceId } = parsed.data;
    if (provider === 'all') {
      return NextResponse.json(await getBrowseRowsWithErrors(contentType));
    }
    if (!providerServes(provider, contentType)) {
      return NextResponse.json(
        { error: 'provider does not serve this content type' },
        { status: 400 },
      );
    }
    if (provider === 'suwayomi') {
      const prep = await prepareSuwayomiRequest(req, {
        contentType,
        sourceId,
        requireSource: true,
      });
      if (!prep.ok) return prep.response;
      const { conn, source } = prep.ctx;
      try {
        return NextResponse.json({
          rows: await browseSuwayomiRows(conn, source!),
          providerErrors: [],
        });
      } catch (err) {
        return NextResponse.json({ error: providerErrorMessage(err) }, { status: 502 });
      }
    }
    return NextResponse.json(await getBrowseRowsWithErrors(contentType, provider));
  } catch (err) {
    return NextResponse.json(
      { error: 'browse failed', detail: providerErrorMessage(err) },
      { status: 500 },
    );
  }
}
