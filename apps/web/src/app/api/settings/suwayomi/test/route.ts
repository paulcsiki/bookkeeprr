import { NextResponse } from 'next/server';
import { SuwayomiTestBody } from '@/server/openapi/schemas/settings';
import { suwayomiSetting, toConnection } from '@/server/db/settings/suwayomi';
import {
  getServerInfo,
  listSources,
  PAGE_FETCH_MODE,
  SuwayomiError,
  withoutLocalSource,
  type SuwayomiConnection,
} from '@/server/integrations/suwayomi';
import { requireAdmin } from '@/server/auth/require-admin';

export const dynamic = 'force-dynamic';

function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/**
 * Probe a Suwayomi-Server: version (with the minimum-version check), an
 * authenticated settings read (proves the credentials) and the source count.
 * Omitted body fields fall back to the stored settings, so the form can test
 * unsaved values without re-typing the masked password.
 */
export async function POST(req: Request): Promise<Response> {
  const ctx = await requireAdmin(req);
  if ('status' in ctx) return NextResponse.json({ message: ctx.message }, { status: ctx.status });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const parsed = SuwayomiTestBody.safeParse(body ?? {});
  if (!parsed.success) return NextResponse.json({ error: parsed.error.message }, { status: 400 });

  const stored = toConnection(await suwayomiSetting.get());
  const baseUrl = parsed.data.baseUrl ?? stored.baseUrl;
  if (baseUrl === '') {
    return NextResponse.json({ ok: false, error: 'No Suwayomi URL configured' }, { status: 502 });
  }
  const submittedPw = parsed.data.password ?? '';
  const useStoredPw = submittedPw === '' || submittedPw === '****';
  // Never hand the stored password to a server other than the stored one.
  const sameOrigin = originOf(baseUrl) !== null && originOf(baseUrl) === originOf(stored.baseUrl);
  const conn: SuwayomiConnection = {
    baseUrl,
    authMode: parsed.data.authMode ?? stored.authMode,
    username: parsed.data.username ?? stored.username,
    password: useStoredPw ? (sameOrigin ? stored.password : '') : submittedPw,
  };

  try {
    const info = await getServerInfo(conn);
    const sources = withoutLocalSource(await listSources(conn));
    return NextResponse.json({
      ok: true,
      version: info.version,
      sourceCount: sources.length,
      downloadAsCbz: info.downloadAsCbz,
      ...(PAGE_FETCH_MODE === 'cbz' && !info.downloadAsCbz
        ? { warning: 'enable-download-as-cbz' as const }
        : {}),
    });
  } catch (err) {
    const message =
      err instanceof SuwayomiError
        ? err.message
        : `Suwayomi test failed: ${(err as Error).message}`;
    return NextResponse.json({ ok: false, error: message }, { status: 502 });
  }
}
