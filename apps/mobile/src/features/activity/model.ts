// Pure view model for the phone Activity screen. No React here,
// so every state the design shows can be unit-tested from API rows.

import type { FailureKind } from '@bookkeeprr/logic';
import type { Download } from '@/api/schemas';
import type { JobListItem } from '@/api/hooks/useJobs';
import { FAILURE_ORDER, kindOf } from './failureKinds';
import { formatBytes, formatEta, formatSpeed } from './activityMeta';

export type ActivityView = 'queue' | 'blocked' | 'history' | 'tasks';

/** Queue row state (mock `QState`). */
export type QueueState = 'downloading' | 'queued' | 'paused' | 'stalling' | 'waiting' | 'importing';

const DAY_MS = 24 * 60 * 60 * 1000;

/** A `completed` row waits for its import; after a day it is history, not queue. */
function isWaiting(d: Download, now: number): boolean {
  if (d.status !== 'completed') return false;
  const at = Date.parse(d.completedAt ?? d.addedAt);
  return Number.isFinite(at) && now - at < DAY_MS;
}

export function isQueueRow(d: Download, now: number): boolean {
  return (
    d.status === 'queued' ||
    d.status === 'downloading' ||
    d.status === 'importing' ||
    isWaiting(d, now)
  );
}

export function isBlockedRow(d: Download): boolean {
  return d.status === 'failed';
}

/** Everything that is neither in flight nor blocked, unknown future statuses included. */
export function isHistoryRow(d: Download, now: number): boolean {
  return !isQueueRow(d, now) && !isBlockedRow(d);
}

export function queueState(d: Download, now: number): QueueState {
  if (d.status === 'importing') return 'importing';
  if (isWaiting(d, now)) return 'waiting';
  if (d.status === 'queued') return 'queued';
  if (d.paused) return 'paused';
  // Live signal only: the server's stall timer is not exposed.
  if (
    d.status === 'downloading' &&
    d.seeds === 0 &&
    (d.downloadSpeed ?? 0) === 0 &&
    d.progress != null &&
    d.progress < 1
  ) {
    return 'stalling';
  }
  return 'downloading';
}

export const isSuwayomi = (d: Download): boolean => d.client === 'suwayomi';

const CLIENT_NAME: Record<string, string> = {
  qbittorrent: 'qBittorrent',
  rtorrent: 'rTorrent',
  suwayomi: 'Suwayomi',
};

/** Display name of a download client kind; unknown or missing kinds read "download client". */
export function clientName(kind: string | null | undefined): string {
  return (kind && CLIENT_NAME[kind]) ?? 'download client';
}

/** Pause / resume applies to torrent rows (any torrent client) that are still transferring. */
export function canPause(d: Download, now: number): boolean {
  if (isSuwayomi(d)) return false;
  const s = queueState(d, now);
  return s === 'downloading' || s === 'paused' || s === 'stalling' || s === 'queued';
}

/**
 * Whether a queue row can be removed. Not while importing, and not while it
 * waits for its import: the download is complete, and removing it would delete
 * the finished files before bookkeeprr imports them (web offers no Clear there).
 */
export function canRemoveQueued(state: QueueState): boolean {
  return state !== 'importing' && state !== 'waiting';
}

export const QUEUE_LABEL: Record<QueueState, string> = {
  downloading: 'Downloading',
  queued: 'Queued',
  paused: 'Paused',
  stalling: 'Stalling',
  waiting: 'Ready to import',
  importing: 'Importing',
};

/** Mono meta line under a queue row's badges. */
export function queueMeta(d: Download, now: number): string {
  const s = queueState(d, now);
  if (s === 'importing') return 'Importing';
  if (s === 'waiting') return 'Downloaded. Import starts in a moment.';
  if (s === 'stalling') return 'No data right now · 0 seeders';
  if (s === 'paused') return 'Paused';
  if (s === 'queued' || d.progress == null) return d.release?.title ?? 'Waiting for the client';
  const parts: string[] = [];
  if (d.sizeBytes != null) {
    parts.push(`${formatBytes((d.progress ?? 0) * d.sizeBytes)} / ${formatBytes(d.sizeBytes)}`);
  }
  if (d.downloadSpeed) parts.push(formatSpeed(d.downloadSpeed));
  const eta = formatEta(d.eta);
  if (eta) parts.push(`${eta} left`);
  if (d.seeds != null) parts.push(`${d.seeds} seeders`);
  return parts.length ? parts.join(' · ') : (d.release?.title ?? '');
}

/** Progress 0..100 for the bar (import and ready rows are complete). */
export function queuePct(d: Download, now: number): number {
  const s = queueState(d, now);
  if (s === 'waiting' || s === 'importing')
    return d.progress != null ? Math.round(d.progress * 100) || 100 : 100;
  return Math.max(0, Math.min(100, Math.round((d.progress ?? 0) * 100)));
}

export interface QueueSummary {
  /** Rows in the downloading state (not paused, queued or stalling). */
  downloading: number;
  importing: number;
  /** Bytes per second across all rows. */
  speed: number;
  /** Bytes still to fetch across rows with a known size. */
  left: number;
  /** Seconds until the last known ETA, or null. */
  doneIn: number | null;
}

export function queueSummary(rows: Download[], now: number): QueueSummary {
  let downloading = 0;
  let importing = 0;
  let speed = 0;
  let left = 0;
  let doneIn: number | null = null;
  for (const d of rows) {
    const s = queueState(d, now);
    if (s === 'downloading') downloading += 1;
    if (s === 'importing' || s === 'waiting') importing += 1;
    speed += d.downloadSpeed ?? 0;
    if (d.sizeBytes != null) left += Math.max(0, (1 - (d.progress ?? 0)) * d.sizeBytes);
    const eta = formatEta(d.eta) ? d.eta! : null;
    if (eta != null && s === 'downloading') doneIn = Math.max(doneIn ?? 0, eta);
  }
  return { downloading, importing, speed, left, doneIn };
}

/** Newest first, with a stable id tiebreak so the poll can't reshuffle rows. */
export function byNewest(a: Download, b: Download): number {
  return b.addedAt.localeCompare(a.addedAt) || b.id - a.id;
}

/** Queue order (mock): moving rows first, then stuck, importing, paused, waiting in line. */
const QUEUE_RANK: Record<QueueState, number> = {
  downloading: 0,
  stalling: 1,
  importing: 2,
  waiting: 3,
  paused: 4,
  queued: 5,
};

export interface Buckets {
  queue: Download[];
  blocked: Download[];
  history: Download[];
}

export function bucketize(rows: Download[], now: number, hidden?: ReadonlySet<number>): Buckets {
  const visible = hidden && hidden.size ? rows.filter((r) => !hidden.has(r.id)) : rows;
  const sorted = visible.slice().sort(byNewest);
  return {
    queue: sorted
      .filter((d) => isQueueRow(d, now))
      .sort((a, b) => QUEUE_RANK[queueState(a, now)] - QUEUE_RANK[queueState(b, now)]),
    blocked: sorted.filter(isBlockedRow),
    history: sorted.filter((d) => isHistoryRow(d, now)),
  };
}

// ----------------------------------------------------------------- blocked --

export const FAILURE_COPY: Record<
  FailureKind,
  { label: string; why: string; fix: string; tone: 'warn' | 'err' }
> = {
  stalled: {
    label: 'Stalled',
    why: 'No data arrived for several minutes, usually because nobody is seeding.',
    fix: 'Searching again retries. A release that stalls twice is skipped from then on.',
    tone: 'warn',
  },
  health_rejected: {
    label: 'Failed the file check',
    why: 'The download finished but the files were empty, damaged or the wrong format.',
    fix: 'This release is blocked. Searching again finds another.',
    tone: 'err',
  },
  missing: {
    label: 'Disappeared from the client',
    why: 'The torrent or chapter was removed outside bookkeeprr.',
    fix: 'Search again, or add it back in the client.',
    tone: 'warn',
  },
  client_failed: {
    label: 'Download client error',
    why: 'The download client reported an error for this item.',
    fix: 'Check the client, then search again.',
    tone: 'err',
  },
  other: {
    label: 'Import problem',
    why: 'The files downloaded but could not be imported.',
    fix: 'See the details, fix the cause, then search again.',
    tone: 'err',
  },
};

const HEALTH_REASON: Record<string, string> = {
  'empty-epub': 'The EPUB is empty',
  missing: 'Expected files are missing from the download',
  corrupt: 'The files are damaged',
};

/** One readable sentence for a failed row (the raw error stays under Details). */
export function failureReason(d: Download): string {
  const e = d.error ?? '';
  const kind = kindOf(d);
  const stalled = /^stalled-(\d+)m$/.exec(e);
  if (stalled) return `No data for ${stalled[1]} minutes`;
  if (kind === 'health_rejected') {
    const code = /\(([a-z-]+)\)\s*$/.exec(e)?.[1];
    return (code && HEALTH_REASON[code]) ?? 'The files failed the check';
  }
  if (kind === 'missing') return 'Removed from the download client';
  if (/^suwayomi download failed after (\d+) tries$/.test(e)) {
    return `Suwayomi gave up after ${/(\d+)/.exec(e)![1]} tries`;
  }
  // `qbittorrent-failed` is the persisted code for any torrent client's failure.
  if (/^qbittorrent-failed$/.test(e)) {
    return `${d.client && d.client !== 'suwayomi' ? clientName(d.client) : 'The torrent client'} reported an error`;
  }
  if (/^suwayomi-failed$/.test(e)) return 'Suwayomi reported an error';
  // `qbt-state:<state>` / `<client>-state:<state>`: the client's own state name.
  const state = /^([a-z]+)-state:(.+)$/.exec(e);
  if (state) {
    const kind = state[1] === 'qbt' ? 'qbittorrent' : state[1]!;
    return `${clientName(kind) === 'download client' ? 'The torrent client' : clientName(kind)} reported "${state[2]}"`;
  }
  const failed = /^([a-z]+)-failed$/.exec(e);
  if (failed && failed[1] !== 'suwayomi') {
    const name = clientName(failed[1]);
    return `${name === 'download client' ? 'The torrent client' : name} reported an error`;
  }
  if (!e) return 'Failed';
  return e.charAt(0).toUpperCase() + e.slice(1);
}

/** Failed rows grouped by kind in the fixed display order, empty groups dropped. */
export function failureGroups(rows: Download[]): { kind: FailureKind; rows: Download[] }[] {
  return FAILURE_ORDER.map((kind) => ({
    kind,
    rows: rows.filter((r) => kindOf(r) === kind),
  })).filter((g) => g.rows.length > 0);
}

// ----------------------------------------------------------------- history --

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

/** "Today", "Yesterday" or "Nov 17" for a timestamp, in the device time zone. */
export function dayLabel(ms: number, now: number): string {
  if (dayKey(ms) === dayKey(now)) return 'Today';
  if (dayKey(ms) === dayKey(now - DAY_MS)) return 'Yesterday';
  const d = new Date(ms);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

export const historyTime = (d: Download): number =>
  Date.parse(d.importedAt ?? d.completedAt ?? d.addedAt);

/** History rows grouped by day, newest day first, rows newest first. */
export function historyDays(rows: Download[], now: number): { day: string; rows: Download[] }[] {
  const sorted = rows.slice().sort((a, b) => historyTime(b) - historyTime(a) || b.id - a.id);
  const out: { day: string; rows: Download[] }[] = [];
  for (const r of sorted) {
    const t = historyTime(r);
    const day = Number.isFinite(t) ? dayLabel(t, now) : 'Earlier';
    const last = out[out.length - 1];
    if (last && last.day === day) last.rows.push(r);
    else out.push({ day, rows: [r] });
  }
  return out;
}

/** "10:42" in the device time zone. */
export function clockTime(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Note under a history row. */
export function historyNote(d: Download): string {
  if (d.status === 'superseded') {
    return d.error ? 'Searched again for another release' : 'A better release was imported instead';
  }
  return d.release?.title ?? '';
}

// -------------------------------------------------------------------- time --

/** "Just now", "4 min ago", "2 hours ago", "Yesterday", "3 days ago". */
export function relativeTime(iso: string | null | undefined, now: number): string {
  if (!iso) return '';
  const ms = now - Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const m = Math.round(ms / 60_000);
  if (m < 1) return 'Just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return h === 1 ? '1 hour ago' : `${h} hours ago`;
  const days = Math.round(h / 24);
  return days === 1 ? 'Yesterday' : `${days} days ago`;
}

/** "~2 min" / "~1 h 5 min" for the queue summary's Done in. */
export function doneInLabel(seconds: number | null): string {
  if (seconds == null) return '-';
  if (seconds < 60) return '<1 min';
  const m = Math.round(seconds / 60);
  if (m < 60) return `~${m} min`;
  return `~${Math.floor(m / 60)} h ${m % 60} min`;
}

// ------------------------------------------------------------------- tasks --

const TASK_NAME: Record<string, string> = {
  library_rename_all: 'Rename all',
  library_scan: 'Library scan',
  library_health_scan: 'Library health scan',
  metadata_hydrate: 'Refresh metadata',
  mangadex_volume_hydrate: 'Volume covers and dates',
  mangadex_chapter_sync: 'Sync chapters',
  novel_updates_chapter_sync: 'Sync chapters',
  novel_updates_hydrate: 'Refresh metadata',
  googlebooks_hydrate: 'Refresh metadata',
  ebook_hydrate: 'Refresh metadata',
  audiobook_hydrate: 'Refresh metadata',
  comicvine_hydrate: 'Refresh metadata',
  mal_hydrate: 'Refresh metadata',
  series_release_search: 'Search for releases',
  missing_search: 'Search for missing',
  release_match_replay: 'Replay matcher',
  prowlarr_sync: 'Sync with Prowlarr',
  import: 'Import download',
  qbt_adopt: 'Adopt torrents',
  housekeeping: 'Housekeeping',
  book_series_detect: 'Find collections',
  suwayomi_link_propose: 'Suggest Suwayomi links',
  volume_bundle: 'Bundle chapters into volumes',
  library_file: 'Process library file',
};

const TASK_DETAIL: Record<string, string> = {
  library_rename_all: 'Moving files to match the naming templates',
  library_scan: 'Looking for new files in the library folders',
  library_health_scan: 'Checking every file in the library',
  metadata_hydrate: 'Covers, titles and volume dates',
  series_release_search: 'Asking the indexers for new releases',
  missing_search: 'Looking for volumes that are not on disk',
  release_match_replay: 'Re-checking past grabs against the matcher',
  prowlarr_sync: 'Copying indexers from Prowlarr',
  import: 'Checking and moving downloaded files into the library',
  housekeeping: 'Pruning old history and cached releases',
};

/** Human name for a job kind; unknown kinds get their slug in sentence case. */
export function taskName(kind: string): string {
  const known = TASK_NAME[kind];
  if (known) return known;
  const words = kind.replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export const taskDetail = (kind: string): string | null => TASK_DETAIL[kind] ?? null;

export type TaskTone = 'running' | 'waiting' | 'done' | 'failed' | 'cancelled' | 'interrupted';

export function taskTone(status: string): TaskTone {
  switch (status) {
    case 'running':
      return 'running';
    case 'pending':
      return 'waiting';
    case 'completed':
      return 'done';
    case 'failed':
      return 'failed';
    case 'interrupted':
      return 'interrupted';
    default:
      return 'cancelled';
  }
}

export const TASK_LABEL: Record<TaskTone, string> = {
  running: 'Running',
  waiting: 'Waiting',
  done: 'Done',
  failed: 'Failed',
  cancelled: 'Cancelled',
  interrupted: 'Interrupted',
};

/** Running + waiting tasks (the Tasks tab count). */
export const activeTasks = (jobs: JobListItem[]): number =>
  jobs.filter((j) => j.status === 'running' || j.status === 'pending').length;
