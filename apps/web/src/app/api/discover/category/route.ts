import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getBrowseCategory } from '@/server/discover/browse';
import { CONTENT_TYPES } from '@/server/content-type';
import { suwayomiCategoryPage } from '@/server/discover/suwayomi';
import { prepareSuwayomiRequest } from '@/server/discover/suwayomi-request';
import { providerErrorMessage } from '@/server/discover/provider-errors';

export const dynamic = 'force-dynamic';

const QuerySchema = z.object({
  contentType: z.enum(CONTENT_TYPES),
  row: z.string().min(1),
  page: z.coerce.number().int().min(1).default(1),
  sourceId: z.string().min(1).optional(),
});

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const url = new URL(req.url);
    const parsed = QuerySchema.safeParse({
      contentType: url.searchParams.get('contentType') ?? undefined,
      row: url.searchParams.get('row') ?? undefined,
      page: url.searchParams.get('page') ?? undefined,
      sourceId: url.searchParams.get('sourceId') ?? undefined,
    });
    if (!parsed.success) {
      return NextResponse.json({ error: 'invalid query' }, { status: 400 });
    }
    const { contentType, row, page, sourceId } = parsed.data;
    if (row === 'suwayomi-popular' || row === 'suwayomi-latest') {
      const prep = await prepareSuwayomiRequest(req, {
        contentType,
        sourceId,
        requireSource: true,
      });
      if (!prep.ok) return prep.response;
      const { conn, source } = prep.ctx;
      try {
        return NextResponse.json(await suwayomiCategoryPage(conn, source!.id, row, page, source!));
      } catch (err) {
        return NextResponse.json({ error: providerErrorMessage(err) }, { status: 502 });
      }
    }
    const { items, hasMore } = await getBrowseCategory(contentType, row, page);
    return NextResponse.json({ items, hasMore });
  } catch (err) {
    return NextResponse.json(
      { error: 'category failed', detail: providerErrorMessage(err) },
      { status: 500 },
    );
  }
}
