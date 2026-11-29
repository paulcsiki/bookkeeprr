import { NextResponse } from 'next/server';
import { desc, eq, inArray } from 'drizzle-orm';
import { getDb } from '@/server/db/client';
import { downloads, indexers, releases, series, suwayomiLinks } from '@/server/db/schema';
import { proxiedCoverUrl } from '@/server/images/allowlist';
import { failureKind } from '@bookkeeprr/logic';
import { getTorrentClient, type TorrentClient, type TorrentInfo } from '@/server/torrent-clients';
import { fetchLiveTorrents } from '@/server/downloads/live-torrents';
import { DownloadsListQuery } from '@/server/openapi/schemas/downloads';

export const dynamic = 'force-dynamic';

const ACTIVE_STATUSES = new Set(['queued', 'downloading', 'importing']);

// A finished torrent has no ETA; the clients already map their "infinite"
// sentinels to null.
function normalizeEta(lt: TorrentInfo | undefined): number | null {
  if (!lt || lt.eta == null) return null;
  if (lt.progress >= 1) return null;
  return lt.eta;
}

/** The active torrent client, or null when none is configured or it fails to load. */
async function activeTorrentClient(): Promise<TorrentClient | null> {
  try {
    return await getTorrentClient();
  } catch {
    return null;
  }
}

export async function GET(req?: Request): Promise<Response> {
  const parsed = DownloadsListQuery.safeParse(
    req ? Object.fromEntries(new URL(req.url).searchParams) : {},
  );
  if (!parsed.success) {
    return NextResponse.json({ message: 'Invalid query' }, { status: 400 });
  }
  const { seriesId } = parsed.data;
  const rows = await getDb()
    .select({
      d_id: downloads.id,
      d_client: downloads.client,
      d_clientRef: downloads.clientRef,
      d_progress: downloads.progress,
      d_status: downloads.status,
      d_addedAt: downloads.addedAt,
      d_completedAt: downloads.completedAt,
      d_importedAt: downloads.importedAt,
      d_error: downloads.error,
      r_id: releases.id,
      r_title: releases.title,
      r_indexerGuid: releases.indexerGuid,
      r_seriesId: releases.seriesId,
      i_name: indexers.name,
      i_kind: indexers.kind,
      s_id: series.id,
      s_titleEnglish: series.titleEnglish,
      s_titleRomaji: series.titleRomaji,
      s_coverUrl: series.coverUrl,
      s_contentType: series.contentType,
    })
    .from(downloads)
    .leftJoin(releases, eq(downloads.releaseId, releases.id))
    .leftJoin(series, eq(releases.seriesId, series.id))
    .leftJoin(indexers, eq(releases.indexerId, indexers.id))
    // Filter before the cap so a series' older rows are not crowded out.
    .where(seriesId !== undefined ? eq(releases.seriesId, seriesId) : undefined)
    .orderBy(desc(downloads.addedAt))
    .limit(200);

  // Each row records the client that holds it. Only the active torrent client
  // can be asked for live stats, so rows held by a previous client (after a
  // qBittorrent <-> rTorrent switch) get none, even when the active client
  // happens to hold a torrent with the same hash.
  const client = await activeTorrentClient();
  const isLiveRow = (r: (typeof rows)[number]): boolean =>
    client !== null && r.d_client === client.kind;
  const activeHashes = rows
    .filter((r) => isLiveRow(r) && ACTIVE_STATUSES.has(r.d_status))
    .map((r) => r.d_clientRef)
    .filter((h): h is string => typeof h === 'string' && h.length > 0);
  const { live, status: torrentStatus } = await fetchLiveTorrents(client, activeHashes);

  // One query for the linked source name of every Suwayomi row's series.
  const suwayomiSeriesIds = [
    ...new Set(
      rows
        .filter((r) => r.d_client === 'suwayomi' && r.r_seriesId !== null)
        .map((r) => r.r_seriesId as number),
    ),
  ];
  const sourceNameBySeries = new Map<number, string>();
  if (suwayomiSeriesIds.length > 0) {
    const links = await getDb()
      .select({ seriesId: suwayomiLinks.seriesId, sourceName: suwayomiLinks.sourceName })
      .from(suwayomiLinks)
      .where(inArray(suwayomiLinks.seriesId, suwayomiSeriesIds));
    for (const l of links) sourceNameBySeries.set(l.seriesId, l.sourceName);
  }

  return NextResponse.json({
    // How the live-stats call to the torrent client went, so clients can say
    // when the progress shown is stale (the client is down).
    clients: { torrent: torrentStatus },
    downloads: rows.map((r) => {
      const lt = isLiveRow(r) ? live.get(r.d_clientRef.toLowerCase()) : undefined;
      return {
        id: r.d_id,
        client: r.d_client,
        clientRef: r.d_clientRef,
        // Deprecated alias of clientRef; the installed mobile app requires it.
        qbtHash: r.d_clientRef,
        status: r.d_status,
        addedAt: r.d_addedAt.toISOString(),
        completedAt: r.d_completedAt?.toISOString() ?? null,
        importedAt: r.d_importedAt?.toISOString() ?? null,
        error: r.d_error,
        errorKind: r.d_status === 'failed' ? failureKind(r.d_error) : null,
        // Torrent rows: live progress from the active torrent client when the
        // row belongs to it; otherwise (a previous client's row, or the client
        // is off or unreachable) the last progress the watcher stored.
        // Suwayomi: the progress persisted by the watcher (0..1).
        progress: r.d_client === 'suwayomi' ? r.d_progress : (lt?.progress ?? r.d_progress),
        downloadSpeed: lt?.downloadSpeed ?? null,
        eta: normalizeEta(lt),
        seeds: lt?.seeds ?? null,
        sizeBytes: lt?.sizeBytes ?? null,
        // Paused/stopped in the torrent client.
        paused: lt !== undefined && lt.progress < 1 && lt.status === 'paused',
        suwayomiSourceName:
          r.d_client === 'suwayomi' && r.r_seriesId !== null
            ? (sourceNameBySeries.get(r.r_seriesId) ?? null)
            : null,
        release:
          r.r_id !== null && r.r_title !== null && r.r_indexerGuid !== null
            ? {
                id: r.r_id,
                title: r.r_title,
                indexerGuid: r.r_indexerGuid,
                // Manual grabs / qbt-adopted torrents live under the singleton
                // "Manual" sentinel indexer (kind 'manual') — the UI badges them.
                indexerName: r.i_name,
                indexerKind: r.i_kind,
              }
            : null,
        series:
          r.s_id !== null
            ? {
                id: r.s_id,
                title: r.s_titleEnglish ?? r.s_titleRomaji ?? `Series #${r.s_id}`,
                // Route external CDN covers through the caching /api/img proxy so
                // the mobile client (which can't add the MangaDex Referer) can
                // load them. Root-relative; the client resolves it against its
                // server URL via resolveAssetUri.
                coverUrl: proxiedCoverUrl(r.s_coverUrl),
                contentType: r.s_contentType,
              }
            : null,
      };
    }),
  });
}
