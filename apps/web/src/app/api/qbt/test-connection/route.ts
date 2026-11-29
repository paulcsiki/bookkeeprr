import { NextResponse } from 'next/server';
import { zodErrorMessage } from '@/server/util/zod-error';
import { requireAdmin } from '@/server/auth/require-admin';
import { QbtTestConnectionBody } from '@/server/openapi/schemas/settings';
import { qbtConnectionSetting } from '@/server/db/settings/qbt';
import { resolveSecret, sameQbtEndpoint } from '@/server/torrent-clients/secrets';
import { torrentClientSetting } from '@/server/db/settings/torrent-client';
import { createTorrentClient } from '@/server/torrent-clients';

export async function POST(req: Request): Promise<Response> {
  const ctx = await requireAdmin(req);
  if ('status' in ctx) return NextResponse.json({ message: ctx.message }, { status: ctx.status });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'bad json' }, { status: 400 });
  }
  // password optional: the GET route masks the stored password to '' so the form
  // sends a blank password on a Test when the user didn't re-type it. Fall back
  // to the stored password when blank, but keep the other submitted fields.
  const parsed = QbtTestConnectionBody.safeParse(body);
  if (!parsed.success)
    return NextResponse.json({ error: zodErrorMessage(parsed.error) }, { status: 400 });

  // Blank/masked password reuses the stored one only for the stored endpoint.
  const stored = await qbtConnectionSetting.get();
  const r = resolveSecret(
    parsed.data.password,
    stored.password,
    sameQbtEndpoint({ ...parsed.data, password: '' }, stored),
  );
  if ('reuseRefused' in r) {
    return NextResponse.json(
      { error: 'Supply the credential to test a different host' },
      { status: 400 },
    );
  }
  const password = r.password;

  // Deprecated alias: delegates to the qBittorrent TorrentClient's test.
  const settings = await torrentClientSetting.get();
  try {
    await createTorrentClient(
      { ...settings, qbittorrent: { ...parsed.data, password } },
      'qbittorrent',
    ).test();
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 502 });
  }
}
