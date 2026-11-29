import { NextResponse } from 'next/server';
import { zodErrorMessage } from '@/server/util/zod-error';
import { requireAdmin } from '@/server/auth/require-admin';
import {
  torrentClientSetting,
  type TorrentClientSettings,
} from '@/server/db/settings/torrent-client';
import { TorrentClientTestBody } from '@/server/openapi/schemas/settings';
import { createTorrentClient } from '@/server/torrent-clients';
import {
  resolveSecret,
  sameQbtEndpoint,
  sameRtorrentEndpoint,
} from '@/server/torrent-clients/secrets';

const REFUSED = 'Supply the credential to test a different host';

export async function POST(req: Request): Promise<Response> {
  const ctx = await requireAdmin(req);
  if ('status' in ctx) return NextResponse.json({ message: ctx.message }, { status: ctx.status });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'bad json' }, { status: 400 });
  }
  const parsed = TorrentClientTestBody.safeParse(body);
  if (!parsed.success)
    return NextResponse.json({ error: zodErrorMessage(parsed.error) }, { status: 400 });
  const input = parsed.data;

  const stored = await torrentClientSetting.get();
  let settings: TorrentClientSettings;
  if (input.kind === 'qbittorrent') {
    const { kind: _k, ...q } = input;
    const r = resolveSecret(
      q.password,
      stored.qbittorrent.password,
      sameQbtEndpoint({ ...q, password: '' }, stored.qbittorrent),
    );
    if ('reuseRefused' in r) return NextResponse.json({ error: REFUSED }, { status: 400 });
    settings = { ...stored, qbittorrent: { ...q, password: r.password } };
  } else {
    const { kind: _k, ...rt } = input;
    const r = resolveSecret(
      rt.password,
      stored.rtorrent.password,
      sameRtorrentEndpoint({ ...rt, password: '' }, stored.rtorrent),
    );
    if ('reuseRefused' in r) return NextResponse.json({ error: REFUSED }, { status: 400 });
    settings = { ...stored, rtorrent: { ...rt, password: r.password } };
  }

  try {
    const { version } = await createTorrentClient(settings, input.kind).test();
    return NextResponse.json({ ok: true, version });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 502 },
    );
  }
}
