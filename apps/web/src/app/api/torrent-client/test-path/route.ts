import { stat } from 'node:fs/promises';
import { NextResponse } from 'next/server';
import { requireAdmin } from '@/server/auth/require-admin';
import { torrentClientSetting } from '@/server/db/settings/torrent-client';
import { TorrentClientTestPathBody } from '@/server/openapi/schemas/settings';
import { mapClientPath } from '@/server/torrent-clients';

export async function POST(req: Request): Promise<Response> {
  const ctx = await requireAdmin(req);
  if ('status' in ctx) return NextResponse.json({ message: ctx.message }, { status: ctx.status });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'bad json' }, { status: 400 });
  }
  const parsed = TorrentClientTestPathBody.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.message }, { status: 400 });

  const mappings = parsed.data.pathMappings ?? (await torrentClientSetting.get()).pathMappings;
  const mapped = mapClientPath(parsed.data.path, mappings);
  const exists = await stat(mapped).then(
    () => true,
    () => false,
  );
  return NextResponse.json({ mapped, exists });
}
