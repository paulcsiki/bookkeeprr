import { NextResponse } from 'next/server';
import { grabRelease } from '@/server/grabber';
import { findReleaseByIndexerGuid, upsertReleaseByGuid } from '@/server/db/releases';
import type { ReleaseRow } from '@/server/db/schema';
import { listDownloadsForReleaseIds } from '@/server/db/downloads';
import { authenticateForGate, requireAdmin } from '@/server/auth/require-admin';
import { offeredResultCaller, offeredResultFor } from '@/server/search/offered-results';
import { recordAuditEvent } from '@/server/audit/record';
import { auditActor, auditContext } from '@/server/audit/request';
import { mapGrabErrorToHttp } from '@/app/api/_grab-helpers';
import { InteractiveGrabBody } from '@/server/openapi/schemas/search';

/** Download states after which a release row may be rewritten (a retry). */
const SETTLED = new Set(['failed', 'superseded']);

/** True while a download of this release is in flight or done: its row must not change. */
async function hasActiveDownload(release: ReleaseRow): Promise<boolean> {
  const rows = await listDownloadsForReleaseIds([release.id]);
  return rows.some((d) => !SETTLED.has(d.status));
}

export async function POST(req: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'bad json' }, { status: 400 });
  }

  const parsedBody = InteractiveGrabBody.safeParse(body);
  if (!parsedBody.success) {
    return NextResponse.json({ error: parsedBody.error.message }, { status: 400 });
  }

  const auth = await authenticateForGate(req);
  if (auth.kind !== 'authenticated') {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  const { seriesId, item } = parsedBody.data;
  let admin: boolean | null = null;
  const isAdmin = async (): Promise<boolean> => {
    admin ??= !('status' in (await requireAdmin(req)));
    return admin;
  };
  const forbidden = (message: string): Response => NextResponse.json({ message }, { status: 403 });

  // What this caller's search of this series offered (see offered-results.ts):
  // the series, title and parsed target come from there, never from the
  // request. Without one, a release the indexers already stored with that
  // link is grabbed as stored. Anything else is a hand-made magnet/torrent,
  // which is admin-only (like POST /api/series/{id}/manual-grab).
  const offered = offeredResultFor(
    offeredResultCaller(auth.actor),
    seriesId,
    item.indexerId,
    item.guid,
    item.link,
  );
  const existing = await findReleaseByIndexerGuid(item.indexerId, item.guid);
  const storedMatch = existing !== null && existing.link === item.link;
  if (offered === null && !storedMatch && !(await isAdmin())) {
    return forbidden('Only admins can grab a link that no search returned');
  }

  // A release already filed under another series stays there for members:
  // re-pointing it would misfile (or cancel) someone else's download.
  if (
    existing !== null &&
    existing.seriesId !== null &&
    existing.seriesId !== seriesId &&
    !(await isAdmin())
  ) {
    return forbidden('This release belongs to another series. Only admins can move it.');
  }

  let releaseId: number;
  if (existing !== null && (await hasActiveDownload(existing))) {
    // In flight: never rewrite the row; the grabber refuses the duplicate.
    releaseId = existing.id;
  } else if (offered !== null) {
    releaseId = await upsertReleaseByGuid({
      indexerId: offered.indexerId,
      indexerGuid: offered.guid,
      seriesId: offered.seriesId,
      title: offered.title,
      link: offered.link,
      targetKind: offered.targetKind,
      targetLow: offered.targetLow,
      targetHigh: offered.targetHigh,
      groupName: offered.group,
      language: offered.language,
      sizeBytes: offered.sizeBytes,
      seeders: offered.seeders,
      leechers: offered.leechers,
      publishedAt: offered.publishedAt,
      score: offered.score,
    });
  } else if (storedMatch && !(await isAdmin())) {
    // As stored; only a release no series claims yet is filed under this one.
    releaseId =
      existing.seriesId === seriesId
        ? existing.id
        : await upsertReleaseByGuid({
            indexerId: existing.indexerId,
            indexerGuid: existing.indexerGuid,
            seriesId,
            title: existing.title,
            link: existing.link,
            targetKind: existing.targetKind,
            targetLow: existing.targetLow,
            targetHigh: existing.targetHigh,
            groupName: existing.groupName,
            language: existing.language,
            sizeBytes: existing.sizeBytes,
            seeders: existing.seeders,
            leechers: existing.leechers,
            publishedAt: existing.publishedAt,
            score: existing.score,
            trusted: existing.trusted,
            remake: existing.remake,
          });
  } else {
    // An admin's hand-made (or re-filed) grab: their description stands.
    const { parsed, score } = parsedBody.data;
    releaseId = await upsertReleaseByGuid({
      indexerId: item.indexerId,
      indexerGuid: item.guid,
      seriesId,
      title: item.title,
      link: item.link,
      targetKind: parsed.targetKind,
      targetLow: parsed.targetLow,
      targetHigh: parsed.targetHigh,
      groupName: parsed.group,
      language: parsed.language,
      sizeBytes: item.sizeBytes,
      seeders: item.seeders,
      leechers: item.leechers,
      publishedAt: new Date(item.publishedAt),
      score: score ?? null,
    });
  }

  const result = await grabRelease(releaseId, undefined, { force: parsedBody.data.force === true });
  if (result.ok) {
    const actor = await auditActor(req);
    await recordAuditEvent({
      actor,
      action: 'release.grab',
      target: { kind: 'release', id: String(releaseId) },
      context: auditContext(req),
    });
    return NextResponse.json(
      { downloadId: result.result.downloadId, qbtHash: result.result.qbtHash, status: 'queued' },
      { status: 201 },
    );
  }
  return mapGrabErrorToHttp(result.error);
}
