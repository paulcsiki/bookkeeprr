import { NextResponse, type NextRequest } from 'next/server';
import { revalidatePath } from 'next/cache';
import type { z } from 'zod';
import { and, eq, inArray, isNotNull, or, sql, type SQL } from 'drizzle-orm';
import { getDb } from '@/server/db/client';
import { volumes, libraryFiles, series as seriesTable } from '@/server/db/schema';
import {
  insertSeries,
  updateSeries,
  listSeriesPaginated,
  getSeries,
  getSeriesHealth,
  getSeriesDiskSizes,
  getSeriesPrimaryFormats,
  getNewestReleases,
  getSeriesLastFileAt,
} from '@/server/db/series';
import { getSeriesReadStates } from '@/server/db/reading-progress';
import { requireUserId } from '@/server/auth/require-user';
import { enqueueJob } from '@/server/db/jobs';
import { getLibraryDir } from '@/server/content-type/paths';
import { recordAuditEvent } from '@/server/audit/record';
import { auditActor, auditContext } from '@/server/audit/request';
import { recordActivity } from '@/server/db/activity-events';
import { getSeriesBySlug, NovelUpdatesError } from '@/server/integrations/novelupdates';
import { metadataHydrateDescriptor } from '@/server/jobs/kinds/metadata-hydrate';
import { comicvineHydrateDescriptor } from '@/server/jobs/kinds/comicvine-hydrate';
import { malHydrateDescriptor } from '@/server/jobs/kinds/mal-hydrate';
import { novelUpdatesHydrateDescriptor } from '@/server/jobs/kinds/novel-updates-hydrate';
import { resolveAutoMonitoring } from '@/server/series/auto-monitoring';
import { SeriesCreateBody, SeriesListQuery } from '@/server/openapi/schemas/series';
import { assignMemberMoving, getBookSeries } from '@/server/db/book-series';
import { getGroup, groupPath, listGroups } from '@/server/db/library-groups';
import { googleBooksHydrateDescriptor } from '@/server/jobs/kinds/googlebooks-hydrate';
import { createSeriesFromMatch } from '@/server/importer/adopt';
import {
  sanitizeForFs,
  kickHydrate,
  enqueueReleaseSearchOnAdd,
  enqueueSuwayomiProposeIfEligible,
} from '@/server/importer/series-helpers';
import type { Candidate } from '@/server/importer/match-candidate';
import { requireAdmin } from '@/server/auth/require-admin';
import type { AdminContext } from '@/server/auth/require-admin';
import { linkOnCreate, type CreateLinkResult } from '@/server/suwayomi/create-link';
import { manualLinkInput } from '@/server/suwayomi/link-api';

export const dynamic = 'force-dynamic';

/** Attach the library-group display path to a single series row ('' when ungrouped). */
async function withGroupPath<T extends { groupId: number | null }>(
  row: T,
): Promise<T & { groupPath: string }> {
  const path = row.groupId == null ? '' : (await groupPath(row.groupId)).join(' / ');
  return { ...row, groupPath: path };
}

/**
 * Default root path for a series when the client didn't send one (the web add
 * forms no longer do): `<library dir>/<sanitized title>`, where the library dir
 * is the per-type library root override or `<mediaRoot>/<type folder>` - the
 * same directory imports place files under (GET /api/library/destination).
 */
async function deriveDefaultRoot(
  contentType: 'manga' | 'comic' | 'light_novel',
  title: string,
): Promise<string> {
  const dir = (await getLibraryDir(contentType)).replace(/\/+$/, '');
  return `${dir}/${sanitizeForFs(title || 'Untitled')}`;
}

/** Attach the link-on-create outcome to the 201 body (absent when no link was sent). */
function withLink<T>(
  row: T,
  link: CreateLinkResult | undefined,
): T | (T & { suwayomiLink: CreateLinkResult }) {
  return link === undefined || row === null ? row : { ...row, suwayomiLink: link };
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const url = new URL(req.url);
  const params = SeriesListQuery.safeParse({
    page: url.searchParams.get('page') ?? undefined,
    limit: url.searchParams.get('limit') ?? undefined,
    sort: url.searchParams.get('sort') ?? undefined,
    q: url.searchParams.get('q') ?? undefined,
  });
  if (!params.success) {
    return NextResponse.json({ error: params.error.message }, { status: 400 });
  }
  const { rows, total } = await listSeriesPaginated(params.data);

  // Enrich each row with the list-summary fields the mobile app needs (title,
  // monitored, volume + downloaded counts) WITHOUT dropping the raw fields the
  // web (RerouteSheet) still reads. The mobile zod schema ignores extras.
  const ids = rows.map((r) => r.id);
  const volCount = new Map<number, number>();
  const ownedCount = new Map<number, number>();
  const chapterCount = new Map<number, number>();
  if (ids.length > 0) {
    const vc = await getDb()
      .select({ seriesId: volumes.seriesId, c: sql<number>`count(*)` })
      .from(volumes)
      .where(inArray(volumes.seriesId, ids))
      .groupBy(volumes.seriesId);
    for (const r of vc) volCount.set(r.seriesId, Number(r.c));
    const oc = await getDb()
      .select({
        seriesId: libraryFiles.seriesId,
        c: sql<number>`count(distinct ${libraryFiles.volumeId})`,
      })
      .from(libraryFiles)
      .where(inArray(libraryFiles.seriesId, ids))
      .groupBy(libraryFiles.seriesId);
    for (const r of oc) ownedCount.set(r.seriesId, Number(r.c));
    // Chapter files (manga/comics grabbed chapter by chapter) link to a
    // chapter, not a volume, so `downloaded` misses them.
    const cc = await getDb()
      .select({
        seriesId: libraryFiles.seriesId,
        c: sql<number>`count(distinct ${libraryFiles.chapterId})`,
      })
      .from(libraryFiles)
      .where(and(inArray(libraryFiles.seriesId, ids), isNotNull(libraryFiles.chapterId)))
      .groupBy(libraryFiles.seriesId);
    for (const r of cc) chapterCount.set(r.seriesId, Number(r.c));
  }

  // Per-series reading state (per user) + download health, for the library
  // Reading/Health filters. Best-effort: a missing user → all 'unread'.
  const userId = await requireUserId(req);
  const [readStates, health, diskSizes, primaryFormats, newest, lastFile] = await Promise.all([
    userId != null ? getSeriesReadStates(userId) : Promise.resolve(new Map()),
    getSeriesHealth(),
    getSeriesDiskSizes(ids),
    getSeriesPrimaryFormats(ids),
    getNewestReleases(ids),
    getSeriesLastFileAt(ids),
  ]);

  // Library-group display paths: one listGroups() query, in-memory path walk —
  // never a per-row groupPath() call (same idiom as GET /api/library/groups).
  const groups = await listGroups();
  const groupById = new Map(groups.map((g) => [g.id, g]));
  const pathOf = (id: number): string => {
    const parts: string[] = [];
    let cursor: number | null = id;
    while (cursor !== null) {
      const g = groupById.get(cursor);
      if (!g) break;
      parts.unshift(g.name);
      cursor = g.parentId;
    }
    return parts.join(' / ');
  };

  const enriched = rows.map((r) => ({
    ...r,
    title: r.titleEnglish ?? r.titleRomaji ?? r.titleNative ?? `Series #${r.id}`,
    monitored: r.monitoring !== 'none',
    volumes: volCount.get(r.id) ?? 0,
    downloaded: ownedCount.get(r.id) ?? 0,
    downloadedChapters: chapterCount.get(r.id) ?? 0,
    readState: readStates.get(r.id) ?? 'unread',
    health: health.get(r.id) ?? 'missing',
    primaryFormat: primaryFormats.get(r.id) ?? null,
    sizeBytes: diskSizes.get(r.id) ?? null,
    // "New this week" marker: last 7 days, server time; null when nothing landed.
    newestReleaseAt: newest.get(r.id)?.at.toISOString() ?? null,
    newestLabel: newest.get(r.id)?.label ?? null,
    lastFileAt: lastFile.get(r.id)?.toISOString() ?? null,
    groupPath: r.groupId == null ? '' : pathOf(r.groupId),
  }));

  return NextResponse.json({
    rows: enriched,
    total,
    page: params.data.page,
    limit: params.data.limit,
  });
}

/**
 * The library series a create collided with on a unique provider id (the
 * columns with a unique index), or null when none can be identified.
 */
async function findConflictingSeriesId(
  body: z.infer<typeof SeriesCreateBody>,
): Promise<number | null> {
  const conds = [];
  const b = body as Record<string, unknown>;
  const num = (k: string): number | null => (typeof b[k] === 'number' ? (b[k] as number) : null);
  const str = (k: string): string | null =>
    typeof b[k] === 'string' && (b[k] as string).length > 0 ? (b[k] as string) : null;
  const anilistId = num('anilistId');
  const malId = num('malId');
  const comicvineId = num('comicvineId');
  const olid = body.contentType === 'ebook' ? str('olid') : null;
  const asin = body.contentType === 'audiobook' ? str('asin') : null;
  if (anilistId != null) conds.push(eq(seriesTable.anilistId, anilistId));
  if (malId != null) conds.push(eq(seriesTable.malId, malId));
  if (comicvineId != null) conds.push(eq(seriesTable.comicvineId, comicvineId));
  if (olid != null) conds.push(eq(seriesTable.openlibraryId, olid));
  if (asin != null) conds.push(eq(seriesTable.asin, asin));
  if (conds.length === 0) return null;
  const [row] = await getDb()
    .select({ id: seriesTable.id })
    .from(seriesTable)
    .where(or(...conds))
    .orderBy(seriesTable.id)
    .limit(1);
  return row?.id ?? null;
}

/**
 * A library series this create would duplicate on an identity that has no
 * unique index (existing data may already hold duplicates, so these are
 * checked before insert instead): the MangaDex id of a manga, the NovelUpdates
 * slug of a light novel, the Google Books volume of an ebook (`gb:` ids), and
 * title + author for an audiobook sent without an ASIN.
 */
async function findPreInsertDuplicate(
  body: z.infer<typeof SeriesCreateBody>,
): Promise<number | null> {
  const first = async (where: SQL | undefined): Promise<number | null> => {
    const [row] = await getDb()
      .select({ id: seriesTable.id })
      .from(seriesTable)
      .where(where)
      .orderBy(seriesTable.id)
      .limit(1);
    return row?.id ?? null;
  };
  if (body.contentType === 'manga') {
    const mangadexId = 'mangadexId' in body ? body.mangadexId : null;
    if (mangadexId) {
      return first(
        and(eq(seriesTable.contentType, 'manga'), eq(seriesTable.mangadexId, mangadexId)),
      );
    }
    return null;
  }
  if (body.contentType === 'light_novel') {
    if (!body.novelUpdatesSlug) return null;
    return first(
      and(
        eq(seriesTable.contentType, 'light_novel'),
        eq(seriesTable.novelUpdatesSlug, body.novelUpdatesSlug),
      ),
    );
  }
  if (body.contentType === 'ebook') {
    if (!body.olid.startsWith('gb:')) return null;
    return first(
      and(
        eq(seriesTable.contentType, 'ebook'),
        eq(seriesTable.googleBooksVolumeId, body.olid.slice(3)),
      ),
    );
  }
  if (body.contentType === 'audiobook') {
    if (body.asin) return null;
    const title = body.title.trim().toLowerCase();
    const author = (body.author ?? '').trim().toLowerCase();
    return first(
      and(
        eq(seriesTable.contentType, 'audiobook'),
        sql`lower(trim(${seriesTable.titleEnglish})) = ${title}`,
        sql`lower(trim(coalesce(${seriesTable.author}, ''))) = ${author}`,
      ),
    );
  }
  return null;
}

type BookSeriesJoin = {
  id: number;
  name: string;
  position: null;
  linkSource: 'manual';
  moved: { fromBookSeriesId: number }[];
};

export async function POST(req: Request): Promise<NextResponse> {
  let parsed: z.infer<typeof SeriesCreateBody>;
  let rawBody: unknown;
  try {
    rawBody = await req.json();
    parsed = SeriesCreateBody.parse(rawBody);
  } catch (err) {
    return NextResponse.json(
      { error: 'invalid payload', detail: err instanceof Error ? err.message : String(err) },
      { status: 400 },
    );
  }

  // Library-group assignment is common to every content-type branch — validate
  // it up front so no branch can insert a series pointing at a missing group.
  if (parsed.groupId !== undefined && (await getGroup(parsed.groupId)) === null) {
    return NextResponse.json(
      { error: 'invalid groupId', detail: `library group ${parsed.groupId} does not exist` },
      { status: 422 },
    );
  }

  // `bookSeriesId` (ebook and audiobook only; the other bodies strip it, so it
  // is read off the raw body) joins the new title to a collection: admin only,
  // validated before anything is inserted.
  const bookSeriesId = 'bookSeriesId' in parsed ? parsed.bookSeriesId : undefined;
  if (
    bookSeriesId === undefined &&
    parsed.contentType !== 'ebook' &&
    parsed.contentType !== 'audiobook' &&
    (rawBody as { bookSeriesId?: unknown } | null)?.bookSeriesId !== undefined
  ) {
    return NextResponse.json(
      {
        error: 'invalid payload',
        detail: 'bookSeriesId is only valid for ebook and audiobook',
      },
      { status: 400 },
    );
  }
  if (bookSeriesId !== undefined) {
    const admin = await requireAdmin(req);
    if ('status' in admin) {
      return NextResponse.json({ message: admin.message }, { status: admin.status });
    }
    const target = await getBookSeries(bookSeriesId);
    if (!target) {
      return NextResponse.json(
        { error: `book series ${bookSeriesId} does not exist`, code: 'book-series-not-found' },
        { status: 404 },
      );
    }
    if (target.bookSeries.contentType !== parsed.contentType) {
      return NextResponse.json(
        {
          error: 'the collection holds another content type',
          code: 'book-series-content-type-mismatch',
        },
        { status: 422 },
      );
    }
  }
  /** Join the new title to the requested collection (the members route's move semantics). */
  const joinBookSeries = async (seriesId: number): Promise<{ bookSeries?: BookSeriesJoin }> => {
    if (bookSeriesId === undefined) return {};
    const { movedFrom } = await assignMemberMoving(bookSeriesId, seriesId, null);
    const detail = await getBookSeries(bookSeriesId);
    await recordAuditEvent({
      actor,
      action: 'book_series.member_add',
      target: { kind: 'book_series', id: String(bookSeriesId) },
      metadata: { seriesId, position: null, movedFrom },
      context: ctx,
    });
    return {
      bookSeries: {
        id: bookSeriesId,
        name: detail?.bookSeries.name ?? '',
        position: null,
        linkSource: 'manual' as const,
        moved: movedFrom.map((fromBookSeriesId) => ({ fromBookSeriesId })),
      },
    };
  };

  // `auto` resolves now from what the body says about publication (a finished
  // or cancelled series, or a known single volume, monitors everything; any
  // other watches for new units). The marker lets metadata that arrives later
  // settle it again; stored monitoring is always concrete.
  const autoMonitoring = parsed.monitoring === 'auto';
  const facts = {
    contentType: parsed.contentType,
    status: 'status' in parsed && parsed.status ? parsed.status : ('releasing' as const),
    totalVolumes:
      parsed.contentType === 'audiobook' ||
      (parsed.contentType === 'ebook' && parsed.flow === 'single')
        ? 1
        : 'totalVolumes' in parsed
          ? (parsed.totalVolumes ?? null)
          : null,
  };
  const monitoring =
    parsed.monitoring === 'auto' ? resolveAutoMonitoring(facts) : parsed.monitoring;
  const markAuto = autoMonitoring && monitoring === 'future';

  // `suwayomiLink` (manga and comic bodies only; other arms strip it) is
  // admin-only. Gate and validate it before anything is inserted.
  const suwayomiLink = 'suwayomiLink' in parsed ? parsed.suwayomiLink : undefined;
  let linkAdmin: AdminContext | null = null;
  if (suwayomiLink !== undefined) {
    const admin = await requireAdmin(req);
    if ('status' in admin) {
      return NextResponse.json({ message: admin.message }, { status: admin.status });
    }
    const mapped = manualLinkInput(suwayomiLink);
    if ('error' in mapped) {
      return NextResponse.json({ error: 'invalid payload', detail: mapped.error }, { status: 400 });
    }
    linkAdmin = admin;
  }
  /** Link on create, or queue the automatic proposal when no link was sent. */
  const linkOrPropose = async (
    id: number,
    contentType: 'manga' | 'comic',
    monitoring: Parameters<typeof enqueueSuwayomiProposeIfEligible>[2],
  ): Promise<CreateLinkResult | undefined> => {
    if (suwayomiLink !== undefined && linkAdmin !== null) {
      return linkOnCreate(req, linkAdmin, id, suwayomiLink);
    }
    await enqueueSuwayomiProposeIfEligible(id, contentType, monitoring);
    return undefined;
  };

  // Identities without a unique index are checked up front (409 + existing id).
  const duplicateId = await findPreInsertDuplicate(parsed);
  if (duplicateId != null) {
    return NextResponse.json(
      {
        error: 'series already exists',
        detail: 'a series with the same identity is already in the library',
        id: duplicateId,
      },
      { status: 409 },
    );
  }

  // The Library and series pages are server-rendered; bust their cache so a
  // newly created series shows up without a manual hard reload. revalidatePath
  // needs Next's request store, which is absent when the handler is invoked
  // directly (e.g. unit tests) — treat it as a best-effort cache hint.
  const created = (body: unknown): NextResponse => {
    try {
      revalidatePath('/library');
    } catch {
      // No request scope (test/edge invocation) — creation still succeeds.
    }
    return NextResponse.json(body, { status: 201 });
  };

  const actor = await auditActor(req);
  const ctx = auditContext(req);
  const recordCreate = async (id: number, title: string | null): Promise<void> => {
    // The adding user may manage this series like an admin (PATCH / DELETE /
    // refresh metadata); system and API-key callers leave it null (admin only).
    if (actor.kind === 'user') await updateSeries(id, { addedByUserId: actor.userId });
    await recordAuditEvent({
      actor,
      action: 'series.create',
      target: { kind: 'series', id: String(id) },
      metadata: { contentType: parsed.contentType, title },
      context: ctx,
    });
    // Activity feed: attribute the add to the acting user (null for anonymous /
    // system callers). Best-effort — never breaks series creation.
    await recordActivity({
      userId: actor.kind === 'user' ? actor.userId : null,
      kind: 'added',
      seriesId: id,
      meta: { title, contentType: parsed.contentType },
    });
  };

  try {
    if (parsed.contentType === 'comic') {
      const id = await insertSeries({
        contentType: 'comic',
        anilistId: null,
        comicvineId: parsed.comicvineId,
        publisher: parsed.publisher ?? null,
        startYear: parsed.startYear ?? null,
        titleEnglish: parsed.titleEnglish,
        status: parsed.status,
        rootPath: parsed.rootPath ?? (await deriveDefaultRoot('comic', parsed.titleEnglish)),
        qualityProfileId: parsed.qualityProfileId,
        description: parsed.description ?? null,
        coverUrl: parsed.coverUrl ?? null,
        monitoring,
        monitoringAuto: markAuto,
        granularity: 'chapter',
        groupId: parsed.groupId ?? null,
      });
      await enqueueJob('comicvine_hydrate', { seriesId: id });
      kickHydrate(comicvineHydrateDescriptor);
      await enqueueReleaseSearchOnAdd(id, monitoring);
      const link = await linkOrPropose(id, 'comic', monitoring);
      await recordCreate(id, parsed.titleEnglish);
      const row = await getSeries(id);
      return created(withLink(row ? await withGroupPath(row) : row, link));
    } else if (parsed.contentType === 'light_novel') {
      // NovelUpdates-only novels (no anilistId) hydrate title/cover/description
      // from the NU series page at create time so the row isn't a bare typed
      // title. A scrape failure is non-fatal — the series is still created with
      // the supplied fields and the background NU hydrate job will retry.
      //
      // NOTE: do NOT store NU aliases as extraSearchTerms. The indexer query
      // template is `{title} {extra}`, which AND-appends every extra term — so a
      // list of foreign-language aliases (Korean/Japanese/Chinese) over-constrains
      // the release search to zero matches. The English/romaji title finds the
      // releases; alias-based search would need a separate alt-query mechanism.
      const nuOnly = parsed.anilistId == null && parsed.novelUpdatesSlug != null;
      let titleEnglish = parsed.titleEnglish;
      let titleRomaji = parsed.titleRomaji ?? null;
      let coverUrl = parsed.coverUrl ?? null;
      let description = parsed.description ?? null;
      let author = parsed.author ?? null;
      if (nuOnly) {
        try {
          const detail = await getSeriesBySlug(parsed.novelUpdatesSlug!);
          titleEnglish = detail.title || titleEnglish;
          titleRomaji = titleRomaji ?? (detail.title || null);
          coverUrl = coverUrl ?? detail.coverUrl;
          description = description ?? detail.description;
          author = author ?? detail.author;
        } catch (err) {
          if (!(err instanceof NovelUpdatesError)) throw err;
          // soft-fail: keep the typed title; the hydrate job will fill the rest.
        }
      }
      const id = await insertSeries({
        contentType: 'light_novel',
        anilistId: parsed.anilistId ?? null,
        author,
        titleEnglish,
        titleRomaji,
        titleNative: parsed.titleNative ?? null,
        status: parsed.status,
        rootPath: parsed.rootPath ?? (await deriveDefaultRoot('light_novel', titleEnglish)),
        qualityProfileId: parsed.qualityProfileId,
        coverUrl,
        description,
        totalVolumes: parsed.totalVolumes ?? null,
        totalChapters: parsed.totalChapters ?? null,
        monitoring,
        monitoringAuto: markAuto,
        granularity: 'volume',
        novelUpdatesSlug: parsed.novelUpdatesSlug ?? null,
        groupId: parsed.groupId ?? null,
      });
      // AniList-anchored novels seed volumes via metadata_hydrate. NU-only novels
      // have no AniList id to hydrate from; metadata_hydrate now re-hydrates them
      // from the NU client (and seeds no volumes — those auto-create on import).
      await enqueueJob('metadata_hydrate', { seriesId: id });
      await enqueueJob('googlebooks_hydrate', { seriesId: id });
      // If a NovelUpdates slug is present, also enqueue the NU hydrate job (fills
      // novelUpdatesId / author / aliases and enables chapter sync).
      if (parsed.novelUpdatesSlug) {
        await enqueueJob('novel_updates_hydrate', { seriesId: id });
        kickHydrate(
          metadataHydrateDescriptor,
          novelUpdatesHydrateDescriptor,
          googleBooksHydrateDescriptor,
        );
      } else {
        kickHydrate(metadataHydrateDescriptor, googleBooksHydrateDescriptor);
      }
      await enqueueReleaseSearchOnAdd(id, monitoring);
      await recordCreate(id, titleEnglish);
      return created({ id });
    } else if (parsed.contentType === 'ebook') {
      const candidate: Candidate = {
        sourceId: parsed.olid,
        title: parsed.title,
        author: parsed.author ?? null,
        year: parsed.year ?? null,
        isbn: parsed.isbn ?? null,
        coverUrl: parsed.coverUrl ?? null,
        source: 'openlibrary',
      };
      const totalVolumes = parsed.flow === 'single' ? 1 : parsed.totalVolumes;
      // Coerce the full MonitoringEnum to the binary all/none that createSeriesFromMatch uses.
      // ebook monitoring is always 'all' or 'none'; 'future'/'missing' are manga/comic patterns.
      const monitoringBinary: 'all' | 'none' = monitoring === 'none' ? 'none' : 'all';
      const id = await createSeriesFromMatch(candidate, 'ebook', {
        qualityProfileId: parsed.qualityProfileId,
        monitoring: monitoringBinary,
        description: parsed.description ?? null,
        totalVolumes: totalVolumes ?? null,
        groupId: parsed.groupId ?? null,
      });
      await recordCreate(id, parsed.title);
      const join = await joinBookSeries(id);
      const row = await getSeries(id);
      return created(row ? { ...(await withGroupPath(row)), ...join } : row);
    } else if (parsed.contentType === 'audiobook') {
      // Audiobooks have no provider ID in this path; sourceId/source are not
      // used in the audiobook branch of createSeriesFromMatch.
      const candidate: Candidate = {
        sourceId: '',
        title: parsed.title,
        author: parsed.author ?? null,
        year: parsed.year ?? null,
        isbn: null,
        coverUrl: parsed.coverUrl ?? null,
        source: 'openlibrary',
      };
      const monitoringBinary: 'all' | 'none' = monitoring === 'none' ? 'none' : 'all';
      const id = await createSeriesFromMatch(candidate, 'audiobook', {
        qualityProfileId: parsed.qualityProfileId,
        monitoring: monitoringBinary,
        description: parsed.description ?? null,
        asin: parsed.asin ?? null,
        narrator: parsed.narrator ?? null,
        runtimeMinutes: parsed.runtimeMinutes ?? null,
        groupId: parsed.groupId ?? null,
      });
      // The release search lives here rather than in createSeriesFromMatch's
      // audiobook branch: the importer shares that path for files already on disk.
      await enqueueReleaseSearchOnAdd(id, monitoringBinary);
      await recordCreate(id, parsed.title);
      const join = await joinBookSeries(id);
      const row = await getSeries(id);
      return created(row ? { ...(await withGroupPath(row)), ...join } : row);
    } else {
      // Manga and other content types — existing path
      const id = await insertSeries({
        contentType: parsed.contentType,
        anilistId: parsed.anilistId ?? null,
        malId: parsed.malId ?? null,
        mangadexId: parsed.mangadexId ?? null,
        titleEnglish: parsed.titleEnglish ?? null,
        titleRomaji: parsed.titleRomaji ?? null,
        titleNative: parsed.titleNative ?? null,
        status: parsed.status,
        coverUrl: parsed.coverUrl ?? null,
        description: parsed.description ?? null,
        totalVolumes: parsed.totalVolumes ?? null,
        totalChapters: parsed.totalChapters ?? null,
        rootPath:
          parsed.rootPath ?? (await deriveDefaultRoot('manga', parsed.titleEnglish ?? 'Untitled')),
        monitoring,
        monitoringAuto: markAuto,
        granularity: parsed.granularity,
        qualityProfileId: parsed.qualityProfileId,
        extraSearchTermsJson: parsed.extraSearchTermsJson,
        groupId: parsed.groupId ?? null,
      });
      // Hydration routing: an AniList id (with or without a cross-linked MAL id)
      // uses the AniList-backed metadata_hydrate path. A MAL-only add (no
      // anilistId but a malId) uses mal_hydrate. Anything else (MangaDex-only or
      // title-only) goes through metadata_hydrate, which hands manga off to the
      // MangaDex jobs.
      if (parsed.anilistId != null) {
        await enqueueJob('metadata_hydrate', { seriesId: id });
        kickHydrate(metadataHydrateDescriptor);
      } else if (parsed.malId != null) {
        await enqueueJob('mal_hydrate', { seriesId: id });
        kickHydrate(malHydrateDescriptor);
      } else {
        await enqueueJob('metadata_hydrate', { seriesId: id });
        kickHydrate(metadataHydrateDescriptor);
      }
      await enqueueReleaseSearchOnAdd(id, monitoring);
      const link = await linkOrPropose(id, parsed.contentType, monitoring);
      await recordCreate(id, parsed.titleEnglish ?? null);
      const row = await getSeries(id);
      return created(withLink(row ? await withGroupPath(row) : row, link));
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/UNIQUE constraint failed/i.test(message)) {
      const existingId = await findConflictingSeriesId(parsed).catch(() => null);
      return NextResponse.json(
        {
          error: 'series already exists',
          detail: message,
          ...(existingId != null ? { id: existingId } : {}),
        },
        { status: 409 },
      );
    }
    if (/FOREIGN KEY constraint failed/i.test(message)) {
      return NextResponse.json(
        { error: 'invalid foreign key (likely qualityProfileId)', detail: message },
        { status: 422 },
      );
    }
    throw err;
  }
}
