// Pure shaping for the Downloads manager ("Downloads on this phone"). Merges the
// two sources of truth into series groups:
//   - finished copies from the disk scan (`useOfflineDownloads().items`), and
//   - unfinished work from the download store (queued / downloading / paused /
//     error), which joins its series group by series id, else series name.
// No hooks, no I/O: unit tested directly.

import type { ContentType } from '@/api/schemas';
import type { OfflineItem } from '@/features/reader/lib/useOfflineDownloads';
import type { DownloadEntry, DownloadMap } from '@/state/readerDownloadsStore';
import { restoreReadableKey } from '@/features/system/offlineContent';

export type UnitState = 'done' | 'downloading' | 'paused' | 'waiting-wifi' | 'queued' | 'failed';
export type DownloadSort = 'recent' | 'largest';

export interface DownloadUnit {
  /** Selection / React key. Disk copies: the safe-key dirname; work in progress: the store key. */
  key: string;
  /** Canonical readable key (`page:file:42` / `audio:vol:7`). */
  readableKey: string;
  /** Where it lives: `disk` = finished copy, `store` = in-flight download. */
  source: 'disk' | 'store';
  label: string;
  bytes: number;
  state: UnitState;
  /** 0..100 while not done. */
  pct?: number | undefined;
  /** Epoch ms of the download (0 when unknown / in progress). */
  downloadedAt: number;
  /** Why the last attempt of an unfinished download stopped, if it failed. */
  failReason?: string | undefined;
  /** A finished EPUB's pages left to the server (not saved offline). */
  skippedPages?: number | undefined;
}

export interface DownloadGroup {
  id: string;
  title: string;
  type: ContentType;
  coverUrl: string | null;
  seriesId: number | null;
  units: DownloadUnit[];
  bytes: number;
  /** Most recent activity, for the "Recently downloaded" sort. */
  latest: number;
}

/** Human size: KB under 1 MB, whole MB (one decimal under 10), GB with one decimal. */
export function fmtBytes(bytes: number): string {
  if (bytes <= 0) return '0 MB';
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.max(1, Math.round(kb))} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb >= 10 ? Math.round(mb) : mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(1)} GB`;
}

/** Display state of an unfinished store entry. `blocked` = Wi-Fi only and on mobile data. */
export function unitStateOf(e: DownloadEntry, blocked: boolean): UnitState {
  switch (e.state) {
    case 'done':
      return 'done';
    case 'downloading':
      return 'downloading';
    case 'paused':
      return 'paused';
    case 'queued':
      return blocked ? 'waiting-wifi' : 'queued';
    case 'error':
      return e.failReason === 'wifi-required' ? 'waiting-wifi' : 'failed';
  }
}

/** Label fallback for a one-item group whose item title is just the series name. */
const SINGLE_LABEL: Record<ContentType, string> = {
  manga: 'Volume',
  comic: 'Issue',
  novel: 'Book',
  ebook: 'eBook',
  audio: 'Audiobook',
};

const firstNumber = (s: string): number => {
  const m = /(\d+(?:\.\d+)?)/.exec(s);
  return m ? Number(m[1]) : Number.POSITIVE_INFINITY;
};

const safe = (k: string) => k.replace(/[^A-Za-z0-9._-]+/g, '_');

/**
 * Build the series groups. Store entries that are `done` are ignored (the disk
 * scan is the truth for finished copies); an unfinished store entry whose copy
 * is also on disk (a re-download) replaces the disk row.
 */
export function buildDownloadGroups(
  items: readonly OfflineItem[],
  downloads: DownloadMap,
  blocked: boolean,
): DownloadGroup[] {
  const groups = new Map<string, DownloadGroup>();
  const bySeriesName = new Map<string, string>();
  const unitGroup = new Map<string, string>(); // safe key -> group id

  for (const it of items) {
    const id = it.seriesId != null ? `s:${it.seriesId}` : `k:${it.readableKey}`;
    const g: DownloadGroup = groups.get(id) ?? {
      id,
      title: it.seriesName,
      type: it.contentType,
      coverUrl: it.coverUrl,
      seriesId: it.seriesId,
      units: [],
      bytes: 0,
      latest: 0,
    };
    for (const v of it.volumes) {
      g.units.push({
        key: v.readableKey,
        readableKey: restoreReadableKey(v.readableKey),
        source: 'disk',
        label: v.title === it.seriesName ? SINGLE_LABEL[it.contentType] : v.title,
        bytes: v.bytes,
        state: 'done',
        downloadedAt: v.downloadedAt,
        ...(v.skippedPages ? { skippedPages: v.skippedPages } : {}),
      });
      unitGroup.set(v.readableKey, id);
    }
    groups.set(id, g);
    if (!bySeriesName.has(it.seriesName)) bySeriesName.set(it.seriesName, id);
  }

  for (const [key, e] of Object.entries(downloads)) {
    if (e.state === 'done') continue;
    const sk = safe(key);
    const name = e.seriesName ?? e.title ?? 'Downloading';
    let id = unitGroup.get(sk);
    if (id === undefined && e.seriesId != null && groups.has(`s:${e.seriesId}`)) {
      id = `s:${e.seriesId}`;
    }
    if (id === undefined && e.seriesName) id = bySeriesName.get(e.seriesName);
    if (id === undefined) {
      id = e.seriesId != null ? `s:${e.seriesId}` : `n:${name}`;
      groups.set(id, {
        id,
        title: name,
        type: e.contentType ?? 'manga',
        coverUrl: e.coverUrl ?? null,
        seriesId: e.seriesId ?? null,
        units: [],
        bytes: 0,
        latest: 0,
      });
      bySeriesName.set(name, id);
    }
    const g = groups.get(id)!;
    // A re-download of a copy already on disk: show the live row instead.
    g.units = g.units.filter((u) => u.key !== sk);
    const raw = e.volumeLabel ?? e.title ?? name;
    g.units.push({
      key,
      readableKey: key,
      source: 'store',
      label: raw === g.title ? SINGLE_LABEL[g.type] : raw,
      bytes: e.bytes,
      state: unitStateOf(e, blocked),
      ...(e.failReason !== undefined ? { failReason: e.failReason } : {}),
      pct: Math.round(e.pct),
      downloadedAt: 0,
    });
  }

  const out: DownloadGroup[] = [];
  for (const g of groups.values()) {
    if (g.units.length === 0) continue;
    g.units.sort(
      (a, b) => firstNumber(a.label) - firstNumber(b.label) || a.label.localeCompare(b.label),
    );
    g.bytes = g.units.reduce((s, u) => s + u.bytes, 0);
    g.latest = g.units.some((u) => u.state !== 'done')
      ? Number.POSITIVE_INFINITY
      : Math.max(0, ...g.units.map((u) => u.downloadedAt));
    out.push(g);
  }
  return out;
}

/** Order groups: newest first (work in progress on top), or largest first. */
export function sortGroups(groups: readonly DownloadGroup[], sort: DownloadSort): DownloadGroup[] {
  const arr = [...groups];
  if (sort === 'largest') arr.sort((a, b) => b.bytes - a.bytes || a.title.localeCompare(b.title));
  else arr.sort((a, b) => b.latest - a.latest || a.title.localeCompare(b.title));
  return arr;
}

export interface StorageSummary {
  usedBytes: number;
  byType: Record<ContentType, number>;
  titles: number;
  files: number;
  inProgress: number;
}

/** Totals for the storage card: finished copies plus the bytes written so far. */
export function storageSummary(groups: readonly DownloadGroup[]): StorageSummary {
  const byType: Record<ContentType, number> = { manga: 0, comic: 0, novel: 0, ebook: 0, audio: 0 };
  let files = 0;
  let inProgress = 0;
  for (const g of groups) {
    byType[g.type] += g.bytes;
    for (const u of g.units) {
      if (u.state === 'done') files += 1;
      else inProgress += 1;
    }
  }
  const usedBytes = Object.values(byType).reduce((a, b) => a + b, 0);
  return { usedBytes, byType, titles: groups.length, files, inProgress };
}

export type PickState = 'none' | 'some' | 'all';

export function groupPickState(g: DownloadGroup, picked: ReadonlySet<string>): PickState {
  const n = g.units.filter((u) => picked.has(u.key)).length;
  return n === 0 ? 'none' : n === g.units.length ? 'all' : 'some';
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Selection label (mock `pickedLabel`): "2 titles · 5 items" when only whole
 * titles are picked, "3 items" otherwise, "Select items" when nothing is.
 */
export function pickedLabel(groups: readonly DownloadGroup[], picked: ReadonlySet<string>): string {
  if (picked.size === 0) return 'Select items';
  const states = groups.map((g) => groupPickState(g, picked));
  const whole = states.filter((s) => s === 'all').length;
  const items = plural(picked.size, 'item', 'items');
  if (whole > 0 && !states.includes('some'))
    return `${plural(whole, 'title', 'titles')} · ${items}`;
  return items;
}

/** Bytes freed by removing the picked units. */
export function pickedBytes(groups: readonly DownloadGroup[], picked: ReadonlySet<string>): number {
  let n = 0;
  for (const g of groups) for (const u of g.units) if (picked.has(u.key)) n += u.bytes;
  return n;
}

/** Drop the given unit keys (pending removals) and any group left empty. */
export function withoutUnits(
  groups: readonly DownloadGroup[],
  keys: ReadonlySet<string>,
): DownloadGroup[] {
  if (keys.size === 0) return [...groups];
  const out: DownloadGroup[] = [];
  for (const g of groups) {
    const units = g.units.filter((u) => !keys.has(u.key));
    if (units.length === 0) continue;
    out.push(
      units.length === g.units.length
        ? g
        : { ...g, units, bytes: units.reduce((s, u) => s + u.bytes, 0) },
    );
  }
  return out;
}

/** The canonical readable key of a series volume, matching a unit's `readableKey`. */
export function volumeReadableKey(
  type: ContentType,
  v: { id: number; libraryFileId?: number | null | undefined },
): string | null {
  if (type === 'audio') return `audio:vol:${v.id}`;
  return v.libraryFileId != null ? `page:file:${v.libraryFileId}` : null;
}

export interface GroupProgress {
  /** The most urgent unfinished state in the group (downloading first). */
  state: Exclude<UnitState, 'done'>;
  /** 0..100 across every unit (finished ones count as 100); null = unknown (indeterminate). */
  pct: number | null;
  /** How many units are unfinished. */
  active: number;
}

const PROGRESS_ORDER: readonly Exclude<UnitState, 'done'>[] = [
  'downloading',
  'queued',
  'waiting-wifi',
  'paused',
  'failed',
];

/** Summary of a group's unfinished work for the collapsed title row; null when everything is done. */
export function groupProgress(g: DownloadGroup): GroupProgress | null {
  const open = g.units.filter((u) => u.state !== 'done');
  if (open.length === 0) return null;
  const state = PROGRESS_ORDER.find((s) => open.some((u) => u.state === s)) ?? 'queued';
  const sum = g.units.reduce((a, u) => a + (u.state === 'done' ? 100 : (u.pct ?? 0)), 0);
  const pct = Math.min(99, Math.round(sum / g.units.length));
  return {
    state,
    pct: pct === 0 && (state === 'downloading' || state === 'queued') ? null : pct,
    active: open.length,
  };
}
