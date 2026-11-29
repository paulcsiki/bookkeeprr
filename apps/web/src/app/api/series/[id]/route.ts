import { type NextRequest, NextResponse } from 'next/server';
import { countMisplacedFiles } from '@/server/importer/misplaced';
import { asc, eq } from 'drizzle-orm';
import { getDb } from '@/server/db/client';
import { libraryFiles } from '@/server/db/schema';
import { getMembershipForTitle } from '@/server/db/book-series';
import { deleteSeries, getSeries, updateSeries } from '@/server/db/series';
import { listVolumesBySeries } from '@/server/db/volumes';
import { getVolumeReadStates } from '@/server/db/reading-progress';
import { requireUserId } from '@/server/auth/require-user';
import { requireSeriesManager } from '@/server/auth/require-series-manager';
import { proxiedCoverUrl } from '@/server/images/allowlist';
import { recordAuditEvent } from '@/server/audit/record';
import { auditActor, auditContext } from '@/server/audit/request';
import { SeriesDeleteQuery, SeriesPatchBody } from '@/server/openapi/schemas/series';
import {
  deleteSeriesFilesAndTorrents,
  SeriesFileDeletionError,
  type DeleteSeriesFilesResult,
} from '@/server/series/delete-files';
import { getGroup, groupPath, moveSeriesToGroup } from '@/server/db/library-groups';
import { recordActivity } from '@/server/db/activity-events';
import { activeJobKindsForSeries } from '@/server/db/jobs';
import { enqueueSeriesSearch } from '@/server/downloads/retry';
import { enqueueSuwayomiProposeIfEligible } from '@/server/importer/series-helpers';
import { listActiveDownloadsForSeries } from '@/server/db/downloads';
import { listLibraryFilesBySeries } from '@/server/db/library-files';
import { getAllNamingTemplates } from '@/server/db/settings/naming';
import { deriveCurrentSeriesDir } from '@/server/importer/series-dir';
import { isSuwayomiConfigured, suwayomiSetting } from '@/server/db/settings/suwayomi';
import { downloadingNumbers, toActiveDownload } from '@/app/(app)/library/[id]/view-model';

export const dynamic = 'force-dynamic';

/** Library-group display path for a series row ('' when ungrouped). */
async function groupPathOf(groupId: number | null): Promise<string> {
  return groupId == null ? '' : (await groupPath(groupId)).join(' / ');
}

type Ctx = { params: Promise<{ id: string }> };

async function resolveId(ctx: Ctx): Promise<number | null> {
  const { id } = await ctx.params;
  const n = Number(id);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export async function GET(req: NextRequest, ctx: Ctx): Promise<NextResponse> {
  const id = await resolveId(ctx);
  if (id === null) return NextResponse.json({ error: 'invalid id' }, { status: 400 });
  const row = await getSeries(id);
  if (!row) return NextResponse.json({ error: 'not found' }, { status: 404 });

  // Per-volume read state (finished / reading / unread) for the current user, so
  // the client can mark which volumes have been read.
  const userId = await requireUserId(req);
  const readStates = userId !== null ? await getVolumeReadStates(userId, id) : new Map();

  // Enrich to the mobile SeriesDetail shape (summary fields + volumesList),
  // keeping the raw fields the web reads. Owned = a volume that has a file.
  const vols = await listVolumesBySeries(id);
  const ownedRows = await getDb()
    .select({
      volumeId: libraryFiles.volumeId,
      chapterId: libraryFiles.chapterId,
      fileId: libraryFiles.id,
      path: libraryFiles.path,
      sizeBytes: libraryFiles.sizeBytes,
    })
    .from(libraryFiles)
    .where(eq(libraryFiles.seriesId, id))
    .orderBy(asc(libraryFiles.id));
  const owned = new Set(ownedRows.map((r) => r.volumeId).filter((v): v is number => v !== null));
  // First library file per volume, so the client can open a "Read now" reader
  // for an owned volume (paged readers key off the file id).
  const fileByVolume = new Map<number, number>();
  // Every volume-level file (not chapter files), so a unit with several files
  // (multi-track audiobook parts, EPUB plus PDF) can be re-routed whole.
  const filesByVolume = new Map<
    number,
    { id: number; format: string | null; sizeBytes: number }[]
  >();
  for (const r of ownedRows) {
    if (r.volumeId !== null && !fileByVolume.has(r.volumeId))
      fileByVolume.set(r.volumeId, r.fileId);
    if (r.volumeId !== null && r.chapterId === null) {
      const list = filesByVolume.get(r.volumeId) ?? [];
      list.push({
        id: r.fileId,
        format: /\.([a-z0-9]{2,5})$/i.exec(r.path)?.[1]?.toUpperCase() ?? null,
        sizeBytes: r.sizeBytes,
      });
      filesByVolume.set(r.volumeId, list);
    }
  }
  // In-flight downloads, so volumes being fetched read "downloading" (with a
  // percent when known) instead of "wanted".
  const active = await listActiveDownloadsForSeries(id, [
    'queued',
    'downloading',
    'completed',
    'importing',
  ]);
  const downloadingVols = downloadingNumbers(active.map(toActiveDownload), 'volume');
  const nowMs = Date.now();
  const volumesList = vols.map((v) => {
    // Per-volume cover lives in metadataJson.coverUrl (filled by the hydrate
    // jobs). Route external CDN covers through the caching /api/img proxy so the
    // mobile client — which can't add the MangaDex Referer — can load them. The
    // path is root-relative; the client resolves it against its server URL.
    let coverUrl: string | null = null;
    try {
      const meta = JSON.parse(v.metadataJson) as Record<string, unknown>;
      if (typeof meta?.coverUrl === 'string') coverUrl = proxiedCoverUrl(meta.coverUrl);
    } catch {
      /* malformed metadata -> no cover */
    }
    // imported (has a file) > downloading (an active grab covers it) >
    // unaired (release date in the future) > wanted.
    const status = owned.has(v.id)
      ? ('imported' as const)
      : downloadingVols.has(v.number)
        ? ('downloading' as const)
        : v.releaseDate && v.releaseDate.getTime() > nowMs
          ? ('unaired' as const)
          : ('wanted' as const);
    return {
      id: v.id,
      number: v.number,
      title: v.title,
      status,
      downloadPct: status === 'downloading' ? (downloadingVols.get(v.number) ?? null) : null,
      publishedAt: v.releaseDate ? v.releaseDate.toISOString() : null,
      coverUrl,
      libraryFileId: fileByVolume.get(v.id) ?? null,
      libraryFiles: filesByVolume.get(v.id) ?? [],
      read: (readStates.get(v.id) ?? 'unread') as 'unread' | 'reading' | 'finished',
    };
  });

  const activeKinds = await activeJobKindsForSeries(id);
  const hydrating = activeKinds.length > 0;

  // File summary + where the files actually live (rootPath can be stale when
  // files were adopted in place; same derivation as the web Settings tab).
  const files = await listLibraryFilesBySeries(id);
  const exts: string[] = [];
  for (const f of files) {
    const e = /\.([a-z0-9]{2,5})$/i.exec(f.path)?.[1]?.toUpperCase();
    if (e && !exts.includes(e)) exts.push(e);
  }
  const templates = await getAllNamingTemplates(row.contentType);
  const currentDir = deriveCurrentSeriesDir(
    files.map((f) => f.path),
    templates.volume_subfolder.trim().length > 0,
    row.rootPath,
  );
  const suwayomiConfigured = isSuwayomiConfigured(await suwayomiSetting.get());
  // Collection membership exists for ebooks and audiobooks only.
  const bookSeries =
    row.contentType === 'ebook' || row.contentType === 'audiobook'
      ? await getMembershipForTitle(id)
      : undefined;

  return NextResponse.json({
    ...row,
    title: row.titleEnglish ?? row.titleRomaji ?? row.titleNative ?? `Series #${row.id}`,
    monitored: row.monitoring !== 'none',
    volumes: vols.length,
    downloaded: owned.size,
    groupPath: await groupPathOf(row.groupId),
    volumesList,
    hydrating,
    files: {
      count: files.length,
      sizeBytes: files.reduce((n, f) => n + (f.sizeBytes ?? 0), 0),
      format: exts.length === 0 ? null : exts.slice(0, 2).join(' / '),
    },
    currentDir,
    suwayomiConfigured,
    ...(bookSeries !== undefined ? { bookSeries } : {}),
  });
}

/**
 * Changing or deleting a series is for admins and for the member who added the
 * series (series added before that was tracked stay admin only). Deleting with
 * `deleteFiles` removes files from disk. 401 = not signed in, 403 = any other
 * member (clients must not sign out on it).
 */
async function managerGate(req: Request, ctx: Ctx): Promise<NextResponse | null> {
  const id = await resolveId(ctx);
  const gate = await requireSeriesManager(req, id ?? 0);
  if ('status' in gate) {
    return NextResponse.json({ message: gate.message }, { status: gate.status });
  }
  return null;
}

export async function PATCH(req: Request, ctx: Ctx): Promise<NextResponse> {
  const denied = await managerGate(req, ctx);
  if (denied) return denied;
  const id = await resolveId(ctx);
  if (id === null) return NextResponse.json({ error: 'invalid id' }, { status: 400 });

  let parsed;
  try {
    const body = await req.json();
    parsed = SeriesPatchBody.parse(body);
  } catch (err) {
    return NextResponse.json(
      { error: 'invalid payload', detail: err instanceof Error ? err.message : String(err) },
      { status: 400 },
    );
  }

  // `groupId` is a move, not a column update — split it off and validate the
  // target group BEFORE applying any field updates (no partial application on
  // a 422). `null` ungroups; an unknown id is rejected.
  const { groupId, ...fields } = parsed;
  if (groupId !== undefined && groupId !== null && (await getGroup(groupId)) === null) {
    return NextResponse.json(
      { error: 'invalid groupId', detail: `library group ${groupId} does not exist` },
      { status: 422 },
    );
  }

  const before = await getSeries(id);
  // Single books (ebook, audiobook) only have All / None: "missing" is the same
  // as all and "future" can never match a finished single item.
  if (
    fields.monitoring !== undefined &&
    (before?.contentType === 'ebook' || before?.contentType === 'audiobook')
  ) {
    if (fields.monitoring === 'missing') fields.monitoring = 'all';
    else if (fields.monitoring === 'future') fields.monitoring = 'none';
  }
  // A hand-picked monitoring mode replaces any earlier automatic switch.
  await updateSeries(
    id,
    fields.monitoring !== undefined ? { ...fields, monitoringAutoDisabledAt: null } : fields,
  );
  let row = await getSeries(id);
  if (!row) return NextResponse.json({ error: 'not found' }, { status: 404 });

  // Monitoring turned on: look for a Suwayomi link (manga/comic, when configured).
  if (before?.monitoring === 'none' && row.monitoring !== 'none') {
    await enqueueSuwayomiProposeIfEligible(id, row.contentType, row.monitoring);
  }

  // Any monitoring change (e.g. Monitor all on a `future` series) queues the
  // release search so newly monitored units are picked up; deduped when one is pending.
  if (before && before.monitoring !== row.monitoring && row.monitoring !== 'none') {
    await enqueueSeriesSearch(id);
  }

  const actor = await auditActor(req);
  const auditCtx = auditContext(req);
  if (Object.keys(fields).length > 0) {
    await recordAuditEvent({
      actor,
      action: 'series.update',
      target: { kind: 'series', id: String(id) },
      metadata: { fields: Object.keys(fields) },
      context: auditCtx,
    });
  }

  if (groupId !== undefined && groupId !== row.groupId) {
    await moveSeriesToGroup(id, groupId);
    const toPath = await groupPathOf(groupId);
    const title = row.titleEnglish ?? row.titleRomaji ?? row.titleNative;
    await recordAuditEvent({
      actor,
      action: 'series.move_group',
      target: { kind: 'series', id: String(id) },
      metadata: { title, fromGroupId: row.groupId, toGroupId: groupId, toGroupPath: toPath },
      context: auditCtx,
    });
    // Activity feed: best-effort, attributed to the acting user when known.
    await recordActivity({
      userId: actor.kind === 'user' ? actor.userId : null,
      kind: 'moved',
      seriesId: id,
      meta: { title, groupId, groupPath: toPath },
    });
    row = (await getSeries(id)) ?? row;
  }

  // A title or group change can leave files in a folder the templates no
  // longer produce: report how many a rename would move (nothing moves here).
  const namingTouched =
    (groupId !== undefined && groupId !== before?.groupId) ||
    (fields.titleEnglish !== undefined && fields.titleEnglish !== before?.titleEnglish) ||
    (fields.titleRomaji !== undefined && fields.titleRomaji !== before?.titleRomaji) ||
    (fields.titleNative !== undefined && fields.titleNative !== before?.titleNative);
  const misplaced = namingTouched ? { misplacedFiles: await countMisplacedFiles([id]) } : {};

  return NextResponse.json({
    ...row,
    groupPath: await groupPathOf(row.groupId),
    ...misplaced,
  });
}

export async function DELETE(req: Request, ctx: Ctx): Promise<NextResponse> {
  const denied = await managerGate(req, ctx);
  if (denied) return denied;
  const id = await resolveId(ctx);
  if (id === null) return NextResponse.json({ error: 'invalid id' }, { status: 400 });

  const parsedQuery = SeriesDeleteQuery.safeParse(
    Object.fromEntries(new URL(req.url).searchParams),
  );
  if (!parsedQuery.success) {
    return NextResponse.json(
      { error: 'invalid query', detail: parsedQuery.error.message },
      { status: 400 },
    );
  }
  const deleteFiles = parsedQuery.data.deleteFiles === 'true';

  const existing = await getSeries(id);

  // Disk + torrents go FIRST: a failure must leave the series intact so the
  // user can retry; deleting the DB rows first would orphan untracked files.
  let disk: DeleteSeriesFilesResult = { filesDeleted: 0, torrentsDeleted: 0, errors: [] };
  if (deleteFiles && existing) {
    try {
      disk = await deleteSeriesFilesAndTorrents(id);
    } catch (err) {
      if (err instanceof SeriesFileDeletionError) {
        return NextResponse.json(
          { error: 'file deletion failed', detail: err.failures.join('; ') },
          { status: 500 },
        );
      }
      throw err;
    }
  }

  await deleteSeries(id);
  await recordAuditEvent({
    actor: await auditActor(req),
    action: 'series.delete',
    target: { kind: 'series', id: String(id) },
    metadata: {
      title: existing?.titleEnglish ?? null,
      contentType: existing?.contentType ?? null,
      deleteFiles,
      filesDeleted: disk.filesDeleted,
      torrentsDeleted: disk.torrentsDeleted,
      ...(disk.errors.length > 0 ? { errors: disk.errors } : {}),
    },
    context: auditContext(req),
  });
  return new NextResponse(null, { status: 204 });
}
