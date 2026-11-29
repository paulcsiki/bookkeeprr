import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVICE = 'bookkeeprr';

const here = fileURLToPath(new URL('.', import.meta.url));
const SEED_SCRIPT = resolve(here, '../fixtures/acquisition-seed.cjs');
const REMOTE_SCRIPT = '/app/apps/web/acquisition-seed.cjs';

export type AcquisitionSeed = {
  seriesId: number;
  volumeIds: number[];
  releaseTitles: string[];
  downloadIds: number[];
  jobId: number;
  otherSeriesId: number;
  otherReleaseTitle: string;
  otherDownloadId: number;
};

function docker(args: string[]): string {
  return execFileSync('docker', args, { encoding: 'utf8' });
}

/** The running bookkeeprr container, by its compose service label (see activity-seed.ts). */
function containerId(): string {
  const id = docker([
    'ps',
    '--filter',
    `label=com.docker.compose.service=${SERVICE}`,
    '--format',
    '{{.ID}}',
  ])
    .trim()
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .pop();
  if (!id) throw new Error(`acquisition-seed: could not resolve the ${SERVICE} container id`);
  return id;
}

let staged: string | null = null;

/** Run one seed op inside the container and return its JSON output. */
function run<T>(op: Record<string, unknown>): T {
  const cid = containerId();
  if (staged !== cid) {
    docker(['cp', SEED_SCRIPT, `${cid}:${REMOTE_SCRIPT}`]);
    staged = cid;
  }
  const stdout = docker([
    'exec',
    '-w',
    '/app/apps/web',
    cid,
    'node',
    'acquisition-seed.cjs',
    JSON.stringify(op),
  ]);
  const jsonLine = stdout
    .trim()
    .split('\n')
    .reverse()
    .find((l) => l.trim().startsWith('{'));
  if (!jsonLine) throw new Error(`acquisition-seed: no JSON in seed output:\n${stdout}`);
  return JSON.parse(jsonLine) as T;
}

/**
 * Seed a 3-volume manga series: volumes 1 and 2 with queued downloads, volume 3
 * searching. Plus another series with a queued download. Must run after the
 * first-run admin exists (it initialises the DB + a default quality profile).
 */
export function seedAcquisitionJourney(): AcquisitionSeed {
  return run<AcquisitionSeed>({ op: 'init' });
}

/** Move one download row to `status` (and `progress`, 0..1). */
export function setDownload(
  id: number,
  status: 'queued' | 'downloading' | 'completed' | 'importing',
  progress: number | null = null,
): void {
  run({ op: 'download', id, status, progress });
}

/** Link a library file to the volume and mark its download imported. */
export function linkFile(seriesId: number, volumeId: number, downloadId: number): void {
  run({ op: 'own', seriesId, volumeId, downloadId });
}

/** Give volumes release dates (volume number -> `YYYY-MM-DD`) so the calendar lists them. */
export function seedVolumeDates(seriesId: number, dates: Record<number, string>): void {
  run<{ ok: true }>({ op: 'dates', seriesId, dates });
}

/** Plain series rows (no volumes), one per title, in order. Returns their ids. */
export function seedBulkSeries(titles: string[], contentType = 'manga'): number[] {
  return run<{ ids: number[] }>({ op: 'bulk', titles, contentType }).ids;
}

/** A series whose volume 1 is backed by a file already in /media (see seedReaderFixtures). */
export function seedSeriesWithFile(
  title: string,
  contentType: string,
  file: string,
): { seriesId: number; volumeId: number } {
  return run<{ seriesId: number; volumeId: number }>({ op: 'file', title, contentType, file });
}

export type ForceGrabSeed = {
  seriesId: number;
  ownReleaseId: number;
  ownDownloadId: number;
  blockedReleaseId: number;
  otherDownloadId: number;
};

/** Releases for the "Grab anyway" cases; see the `forcegrab` op. */
export function seedForceGrab(): ForceGrabSeed {
  return run<ForceGrabSeed>({ op: 'forcegrab' });
}

/** A `future`-monitored series: volumes 1-3 are unmonitored backlog (floor 3), volume 4 is new. */
export function seedFutureSeries(title?: string): { seriesId: number; volumeIds: number[] } {
  return run<{ seriesId: number; volumeIds: number[] }>({ op: 'future', title });
}

export type SeriesGrabs = {
  /** Per search job: status, result and error (for failure messages). */
  results: { status: string; result: string | null; error: string | null }[];
  /** The series' releases with their targets and grab-failure state. */
  rel: Record<string, unknown>[];
  downloads: number;
  releases: number;
  /** Release-search jobs for the series, any status. */
  searches: number;
  /** Release-search jobs that completed. */
  searchesDone: number;
};

/** What the series has acquired so far: downloads, releases and search jobs. */
export function seriesGrabs(seriesId: number): SeriesGrabs {
  return run<SeriesGrabs>({ op: 'grabs', seriesId });
}

/** Enqueue a release search the worker can claim immediately. */
export function enqueueSearch(seriesId: number): void {
  run({ op: 'search', seriesId });
}
