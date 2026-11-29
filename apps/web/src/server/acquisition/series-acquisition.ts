import { listChaptersBySeries } from '@/server/db/chapters';
import { listActiveDownloadsForSeries, type DownloadClientKind } from '@/server/db/downloads';
import { activeJobKindsForSeries, SERIES_ACTIVITY_KINDS } from '@/server/db/jobs';
import { listLibraryFilesBySeries } from '@/server/db/library-files';
import type {
  ChapterRow,
  DownloadRow,
  LibraryFileRow,
  ReleaseRow,
  VolumeRow,
} from '@/server/db/schema';
import { getSeries } from '@/server/db/series';
import { ensureFutureFloor } from '@/server/series/future-floor';
import { listVolumesBySeries } from '@/server/db/volumes';
import { fetchLiveTorrents } from '@/server/downloads/live-torrents';
import { getTorrentClient, type TorrentClient } from '@/server/torrent-clients';
import { buildChapterItems } from '@/app/(app)/library/[id]/view-model';

export type UnitState =
  | 'owned'
  | 'importing'
  | 'downloading'
  | 'queued'
  | 'searching'
  | 'missing'
  | 'upcoming'
  | 'unmonitored';

export type AcquisitionUnit = {
  unitId: number;
  kind: 'volume' | 'chapter';
  number: number;
  state: UnitState;
  progress: number | null;
  speedBps: number | null;
  etaSeconds: number | null;
  releaseTitle: string | null;
  client: DownloadClientKind | null;
  downloadId: number | null;
  updatedAt: string | null;
};

export type SeriesAcquisition = {
  seriesId: number;
  unitTargeting: 'exact' | 'series';
  /** Live downloads that name no unit (a series-wide grab); 0 when every grab is unit-exact. */
  seriesDownloads: number;
  /** The series' monitoring mode. */
  monitoring: string;
  /** Under `future`, units numbered at or below this are not monitored; null otherwise or until frozen. */
  futureFloor: number | null;
  jobs: { searching: boolean; importing: boolean; hydrating: boolean };
  units: AcquisitionUnit[];
  counts: { owned: number; total: number; inFlight: number };
};

export type LiveStat = { progress: number; speedBps: number; etaSeconds: number | null };

export type DeriveInput = {
  seriesId: number;
  granularity: 'volume' | 'chapter';
  monitoring: string;
  /** The series' `future` floor; absent or null means no automatic targets under `future`. */
  futureFloor?: number | null;
  units: {
    id: number;
    number: number;
    releaseDate: string | null;
    owned: boolean;
    volumeId?: number | null;
  }[];
  /** Chapters of a volume series, so a chapter download can mark its parent volume. */
  chapters?: { number: number; volumeId: number | null }[];
  /** Volumes of a chapter series, so a volume or volume-range release marks their chapters. */
  volumes?: { id: number; number: number }[];
  downloads: { download: DownloadRow; release: ReleaseRow }[];
  live: Map<string, LiveStat>;
  jobKinds: string[];
  now: Date;
};

const LIVE_STATUSES = ['queued', 'downloading', 'completed', 'importing'] as const;
const RANK: Record<string, number> = { importing: 3, downloading: 2, queued: 1 };
/** Hydrate and sync kinds: the series-activity kinds minus search and import. */
const ACTIVITY_KINDS_EXCEPT_IMPORT: readonly string[] = SERIES_ACTIVITY_KINDS.filter(
  (k) => k !== 'series_release_search' && k !== 'import',
);

type Row = { download: DownloadRow; release: ReleaseRow };

function unitStateOf(status: string): 'importing' | 'downloading' | 'queued' {
  if (status === 'completed' || status === 'importing') return 'importing';
  return status === 'downloading' ? 'downloading' : 'queued';
}

function better(a: Row, b: Row): boolean {
  const ra = RANK[unitStateOf(a.download.status)] ?? 0;
  const rb = RANK[unitStateOf(b.download.status)] ?? 0;
  if (ra !== rb) return ra > rb;
  return a.download.addedAt.getTime() > b.download.addedAt.getTime();
}

function liveRowsOnly(rows: Row[]): Row[] {
  return rows.filter((r) => (LIVE_STATUSES as readonly string[]).includes(r.download.status));
}

export function deriveUnitStates(input: DeriveInput): SeriesAcquisition {
  const { granularity, now } = input;
  const rows = liveRowsOnly(input.downloads);
  const volumeSeries = granularity === 'volume';
  const futureFloor = input.futureFloor ?? null;

  const chapterToVolume = new Map<number, number | null>();
  for (const c of input.chapters ?? []) chapterToVolume.set(c.number, c.volumeId);
  // Chapter series: volume id -> volume number, so volume and volume-range
  // targets resolve to the chapters inside those volumes.
  const volumeNumberOf = new Map<number, number>();
  for (const v of input.volumes ?? []) volumeNumberOf.set(v.id, v.number);

  const seriesDownloads = rows.filter(
    (r) => r.release.targetKind === 'batch' && r.release.targetLow === null,
  ).length;
  const unitTargeting: 'exact' | 'series' = seriesDownloads > 0 ? 'series' : 'exact';

  function covers(r: Row, u: DeriveInput['units'][number]): boolean {
    const { targetKind: kind, targetLow: low, targetHigh: high } = r.release;
    if (low === null) return false;
    const hi = high ?? low;
    if (volumeSeries) {
      if (kind === 'batch') return u.number >= low && u.number <= hi;
      if (kind === 'volume') return u.number >= low && u.number <= hi;
      // chapter target: any chapter in range whose parent volume is this unit
      for (const [num, volId] of chapterToVolume) {
        if (num >= low && num <= hi && volId === u.id) return true;
      }
      return false;
    }
    if (kind === 'chapter') return u.number >= low && u.number <= hi;
    // volume or volume-range batch on a chapter series: the chapters of those volumes
    if (u.volumeId == null) return false;
    const vol = volumeNumberOf.get(u.volumeId);
    return vol !== undefined && vol >= low && vol <= hi;
  }

  const units: AcquisitionUnit[] = input.units.map((u) => {
    const base: AcquisitionUnit = {
      unitId: u.id,
      kind: granularity,
      number: u.number,
      state: 'missing',
      progress: null,
      speedBps: null,
      etaSeconds: null,
      releaseTitle: null,
      client: null,
      downloadId: null,
      updatedAt: null,
    };
    if (u.owned) return { ...base, state: 'owned' };

    let best: Row | null = null;
    for (const r of rows) {
      if (covers(r, u) && (best === null || better(r, best))) best = r;
    }
    if (best) {
      const state = unitStateOf(best.download.status);
      const live = best.download.clientRef
        ? input.live.get(best.download.clientRef.toLowerCase())
        : undefined;
      let progress: number | null = null;
      if (state === 'importing') progress = 1;
      else if (state === 'downloading') {
        progress =
          live?.progress ??
          best.download.progress ??
          (best.release.sizeBytes > 0
            ? Math.min(1, best.download.bytesDownloaded / best.release.sizeBytes)
            : null);
      }
      const touched = Math.max(
        best.download.addedAt.getTime(),
        best.download.lastProgressAt?.getTime() ?? 0,
      );
      return {
        ...base,
        state,
        progress,
        speedBps: state === 'downloading' && live ? live.speedBps : null,
        etaSeconds: state === 'downloading' && live ? live.etaSeconds : null,
        releaseTitle: best.release.title,
        client: best.download.client,
        downloadId: best.download.id,
        updatedAt: new Date(touched).toISOString(),
      };
    }
    if (u.releaseDate !== null && new Date(u.releaseDate).getTime() > now.getTime()) {
      return { ...base, state: 'upcoming' };
    }
    if (input.monitoring === 'none') return { ...base, state: 'unmonitored' };
    if (input.monitoring === 'future' && (futureFloor === null || u.number <= futureFloor)) {
      return { ...base, state: 'unmonitored' };
    }
    if (input.jobKinds.includes('series_release_search')) return { ...base, state: 'searching' };
    return base;
  });

  return {
    seriesId: input.seriesId,
    unitTargeting,
    seriesDownloads,
    monitoring: input.monitoring,
    futureFloor: input.monitoring === 'future' ? futureFloor : null,
    jobs: {
      searching: input.jobKinds.includes('series_release_search'),
      importing:
        input.jobKinds.includes('import') ||
        rows.some((r) => unitStateOf(r.download.status) === 'importing'),
      hydrating: input.jobKinds.some((k) => ACTIVITY_KINDS_EXCEPT_IMPORT.includes(k)),
    },
    units,
    counts: {
      owned: units.filter((u) => u.state === 'owned').length,
      total: units.length,
      inFlight: new Set(rows.map((r) => r.download.id)).size,
    },
  };
}

/**
 * The units of a chapter series. Ownership is the Chapters tab rule
 * (`buildChapterItems`): the chapter's own file, a volume file that holds it
 * (bundle-aware), or the `ownedThroughChapter` floor.
 */
export function chapterUnitsFor(input: {
  chapters: readonly ChapterRow[];
  volumes: readonly VolumeRow[];
  files: readonly LibraryFileRow[];
  ownedThroughChapter: number | null;
}): DeriveInput['units'] {
  const items = buildChapterItems(input);
  const present = new Map(items.map((i) => [i.id, i.present]));
  return [...input.chapters]
    .sort((a, b) => a.numberSort - b.numberSort)
    .map((c) => ({
      id: c.id,
      number: c.numberSort,
      releaseDate: c.releaseDate ? c.releaseDate.toISOString() : null,
      owned: present.get(c.id) ?? false,
      volumeId: c.volumeId,
    }));
}

export async function getSeriesAcquisition(
  seriesId: number,
  opts: { now?: Date } = {},
): Promise<SeriesAcquisition | null> {
  const found = await getSeries(seriesId);
  if (!found) return null;
  const s = await ensureFutureFloor(found);
  const granularity = s.granularity === 'chapter' ? 'chapter' : 'volume';

  const [files, downloadRows, jobKinds] = await Promise.all([
    listLibraryFilesBySeries(seriesId),
    listActiveDownloadsForSeries(seriesId, [...LIVE_STATUSES]),
    activeJobKindsForSeries(seriesId),
  ]);

  let units: DeriveInput['units'];
  let chapters: DeriveInput['chapters'];
  let volumes: DeriveInput['volumes'];
  if (granularity === 'volume') {
    const vols = await listVolumesBySeries(seriesId);
    const owned = new Set(files.filter((f) => f.chapterId === null).map((f) => f.volumeId));
    units = vols.map((v) => ({
      id: v.id,
      number: v.number,
      releaseDate: v.releaseDate ? v.releaseDate.toISOString() : null,
      owned: owned.has(v.id),
    }));
    chapters = (await listChaptersBySeries(seriesId)).map((c) => ({
      number: c.numberSort,
      volumeId: c.volumeId,
    }));
  } else {
    const [chs, vols] = await Promise.all([
      listChaptersBySeries(seriesId),
      listVolumesBySeries(seriesId),
    ]);
    units = chapterUnitsFor({
      chapters: chs,
      volumes: vols,
      files,
      ownedThroughChapter: s.ownedThroughChapter,
    });
    volumes = vols.map((v) => ({ id: v.id, number: v.number }));
  }

  // Live stats are best-effort: only the active client can be asked, and any
  // failure leaves the DB-derived state intact.
  const live = new Map<string, LiveStat>();
  try {
    const client: TorrentClient | null = await getTorrentClient();
    if (client !== null) {
      const hashes = downloadRows
        .filter((r) => r.download.client === client.kind && r.download.status === 'downloading')
        .map((r) => r.download.clientRef)
        .filter((h) => h.length > 0);
      const { live: torrents } = await fetchLiveTorrents(client, hashes);
      for (const [hash, t] of torrents) {
        live.set(hash, {
          progress: t.progress,
          speedBps: t.downloadSpeed,
          etaSeconds: t.progress >= 1 ? null : t.eta,
        });
      }
    }
  } catch {
    live.clear();
  }

  return deriveUnitStates({
    seriesId,
    granularity,
    monitoring: s.monitoring,
    futureFloor: s.futureFloor,
    units,
    chapters,
    volumes,
    downloads: downloadRows,
    live,
    jobKinds,
    now: opts.now ?? new Date(),
  });
}
