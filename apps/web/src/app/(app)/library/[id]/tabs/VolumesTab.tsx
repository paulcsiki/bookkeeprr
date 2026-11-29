'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  BookOpen,
  Check,
  CircleDashed,
  Clock,
  Download,
  FolderInput,
  PackageCheck,
  Headphones,
  MoreHorizontal,
  Search,
} from 'lucide-react';
import type { ContentType } from '@bookkeeprr/types';
import { Cover } from '@/components/Cover';
import { EYEBROW, Segmented, SolidBadge } from '@/components/series/atoms';
import { PortalMenu, type MenuItem } from '@/components/series/PortalMenu';
import { RowContextMenu } from '@/components/ui/row-context-menu';
import { apiFetch } from '@/lib/api-fetch';
import { libraryCoverSrc } from '@/server/images/allowlist';
import type { ChapterRow, LibraryFileRow } from '@/server/db/schema';
import { RerouteSheet } from '../RerouteSheet';
import { VolumesEmptyState } from './TabEmptyState';
import { isFindable, looseChapterFiles, unitsFor, type VolumeTile } from '../view-model';
import type { DownloadClientKind } from '@/server/db/downloads';
import { cn } from '@/lib/utils';
import type { SeriesAcquisition } from '@/server/acquisition/series-acquisition';
import { AcquisitionSlots, useAcquisitionSlots } from '../AcquisitionSlots';
import { useJustImported } from '../useJustImported';

const CLIENT_NAME: Record<DownloadClientKind, string> = {
  qbittorrent: 'qBittorrent',
  rtorrent: 'rTorrent',
  suwayomi: 'Suwayomi',
};

function fmtSpeed(bps: number | null): string | null {
  if (bps == null || bps <= 0) return null;
  const kib = bps / 1024;
  return kib < 1024 ? `${Math.round(kib)} KiB/s` : `${(kib / 1024).toFixed(1)} MiB/s`;
}

function fmtEta(seconds: number | null): string | null {
  if (seconds == null || seconds <= 0) return null;
  const mins = Math.ceil(seconds / 60);
  if (mins < 60) return `${mins} min left`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}h ${rem}m left` : `${hrs}h left`;
}

/** "Volume 3: downloading 42%, 2.0 MiB/s, 2 min left" for the tile's title. */
function downloadingLabel(t: VolumeTile): string {
  const parts = [
    t.dlPct != null ? `downloading ${t.dlPct}%` : 'downloading',
    fmtSpeed(t.speedBps),
    fmtEta(t.etaSeconds),
  ].filter(Boolean);
  return `${t.title}: ${parts.join(', ')}`;
}

type Filter = 'all' | 'owned' | 'missing';

type Props = {
  seriesId: number;
  contentType: ContentType;
  tiles: VolumeTile[];
  libraryFiles: LibraryFileRow[];
  chapters?: ChapterRow[];
  cacheEnabled?: boolean;
  /** Open Search releases focused on one item (null = every missing item). */
  onFind: (tile: VolumeTile | null) => void;
  /** Re-routing moves the file on disk: admin-only, like the route. */
  isAdmin?: boolean;
  /** May change the series' monitoring (admin, or the member who added it). */
  canManage?: boolean;
  /** Latest acquisition response; drives the future-monitoring banner and series strip. */
  acquisition?: SeriesAcquisition | undefined;
  /** Series monitoring from the server render, to reserve the banner slot before the poll lands. */
  monitoring?: string;
  /** Called after Monitor all succeeds (refetch acquisition, refresh the page). */
  onMonitoringChanged?: () => void;
};

function VolumeCard({
  t,
  contentType,
  cacheEnabled,
  justImported = false,
  onFind,
  onReroute,
  onReadChange,
}: {
  t: VolumeTile;
  /** Show the transient "Imported" badge (the tile just became owned). */
  justImported?: boolean;
  contentType: ContentType;
  cacheEnabled: boolean;
  onFind: () => void;
  /** Absent for members: re-routing is admin-only. */
  onReroute?: (() => void) | undefined;
  onReadChange: (read: boolean) => void;
}): React.JSX.Element {
  const owned = t.state === 'owned';
  const audio = contentType === 'audiobook';
  const readHref = `/read/v/${t.id}`;
  const coverFace = owned || t.state === 'downloading' || t.state === 'importing';
  const dimmed = t.state === 'downloading' || t.state === 'importing';
  const face = (
    <>
      {coverFace ? (
        <div
          className={`relative h-full w-full overflow-hidden rounded-xl shadow-lg shadow-black/25 ${dimmed ? 'opacity-60' : ''}`}
        >
          <Cover
            className="absolute inset-0"
            src={libraryCoverSrc(t.coverUrl, cacheEnabled)}
            contentType={contentType}
            title={t.title}
            alt=""
            hideType
          />
        </div>
      ) : (
        <div
          className={`grid h-full w-full place-items-center rounded-xl ${
            t.state === 'unmonitored'
              ? 'border border-border bg-muted'
              : 'border-2 border-dashed border-border bg-sunken'
          }`}
        >
          <div className="text-center">
            <div className="font-display text-[34px] font-semibold leading-none tabular-nums text-muted-foreground/60">
              {t.number}
            </div>
            <div className={`mt-2 inline-flex items-center gap-1.5 ${EYEBROW}`}>
              {t.state === 'searching' && (
                <span className="size-1.5 rounded-full bg-warn" aria-hidden />
              )}
              {t.state === 'upcoming'
                ? 'Not out yet'
                : t.state === 'searching'
                  ? 'Searching'
                  : t.state === 'queued'
                    ? 'Queued'
                    : t.state === 'unmonitored'
                      ? 'Not monitored'
                      : 'Not on disk'}
            </div>
            {t.state === 'queued' && t.client && (
              <div className="mt-1 text-[11.5px] text-muted-foreground">
                {CLIENT_NAME[t.client]}
              </div>
            )}
          </div>
        </div>
      )}
      {owned && t.read !== 'unread' && (
        <span className="absolute left-2 top-2">
          {t.read === 'finished' ? (
            <SolidBadge tone="ok" icon={Check}>
              {audio ? 'Listened' : 'Read'}
            </SolidBadge>
          ) : (
            <SolidBadge tone="primary" icon={audio ? Headphones : BookOpen}>
              {audio ? 'Listening' : 'Reading'}
            </SolidBadge>
          )}
        </span>
      )}
      {t.state === 'missing' && (
        <span className="absolute bottom-2 left-2">
          <SolidBadge tone="neutral" icon={CircleDashed}>
            Missing
          </SolidBadge>
        </span>
      )}
      {t.state === 'downloading' && (
        <span className="absolute bottom-3 left-2">
          <SolidBadge tone="info" icon={Download}>
            {t.dlPct != null ? `${t.dlPct}%` : 'Downloading'}
          </SolidBadge>
        </span>
      )}
      {t.state === 'downloading' && (
        <span className="absolute inset-x-0 bottom-0 h-[3px] overflow-hidden rounded-b-xl bg-muted">
          <span
            data-testid="volume-progress"
            className="absolute inset-y-0 left-0 bg-info transition-[width] duration-500"
            style={{ width: `${t.dlPct ?? 0}%` }}
          />
        </span>
      )}
      {t.state === 'importing' && (
        <span className="absolute bottom-3 left-2">
          <SolidBadge tone="info" icon={FolderInput}>
            Importing
          </SolidBadge>
        </span>
      )}
      {t.state === 'importing' && (
        <span className="absolute inset-x-0 bottom-0 h-[3px] overflow-hidden rounded-b-xl bg-muted">
          <span
            data-testid="volume-indeterminate"
            className="absolute inset-y-0 left-0 w-2/5 bg-info motion-safe:animate-[ds-loadbar-slide_1.2s_ease-in-out_infinite]"
          />
        </span>
      )}
      {owned && justImported && (
        <span className="absolute bottom-2 left-2">
          <SolidBadge tone="ok" icon={PackageCheck}>
            Imported
          </SolidBadge>
        </span>
      )}
      {t.state === 'upcoming' && t.released && (
        <span className="absolute bottom-2 left-2">
          <SolidBadge tone="warn" icon={Clock}>
            {t.released}
          </SolidBadge>
        </span>
      )}
      {isFindable(t.state) && (
        <span className="pointer-events-none absolute inset-0 grid place-items-center rounded-xl opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100">
          <span className="flex h-9 items-center gap-1.5 rounded-full bg-primary px-3.5 text-[13px] font-semibold text-primary-foreground shadow-xl">
            <Search className="size-4" aria-hidden /> Find
          </span>
        </span>
      )}
    </>
  );

  const menu: MenuItem[] = owned
    ? [
        {
          icon: audio ? Headphones : BookOpen,
          label: t.read === 'reading' ? 'Continue' : audio ? 'Listen' : 'Read',
          href: readHref,
        },
        {
          icon: Check,
          label: t.read === 'finished' ? 'Mark as unread' : 'Mark as read',
          onSelect: () => onReadChange(t.read !== 'finished'),
        },
        ...(onReroute ? [{ icon: FolderInput, label: 'Re-route file', onSelect: onReroute }] : []),
      ]
    : [];

  // Right-click on the card opens the same items as the ellipsis button.
  return (
    <RowContextMenu items={menu} label={`Actions for ${t.title}`}>
      <div
        className="group relative min-w-0"
        data-testid={`volume-${t.number}`}
        data-state={t.state}
      >
        {owned ? (
          <Link
            href={readHref}
            aria-label={`${audio ? 'Listen to' : 'Read'} ${t.title}`}
            className="relative block aspect-[2/3] w-full rounded-xl transition duration-200 hover:-translate-y-1"
          >
            {face}
          </Link>
        ) : isFindable(t.state) ? (
          <button
            type="button"
            onClick={onFind}
            aria-label={`Find ${t.title}`}
            className="relative block aspect-[2/3] w-full rounded-xl text-left transition duration-200 hover:-translate-y-1"
          >
            {face}
          </button>
        ) : (
          <div
            className={cn(
              'relative aspect-[2/3] w-full',
              // focusable so keyboard users reach the speed/ETA label
              t.state === 'downloading' &&
                'rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            )}
            {...(t.state === 'downloading'
              ? {
                  title: downloadingLabel(t),
                  'aria-label': downloadingLabel(t),
                  role: 'img',
                  tabIndex: 0,
                }
              : {})}
          >
            {face}
          </div>
        )}
        {owned && (
          <div className="absolute right-2 top-2 opacity-0 transition group-focus-within:opacity-100 group-hover:opacity-100 has-[[aria-expanded=true]]:opacity-100">
            <PortalMenu
              label={`Actions for ${t.title}`}
              width={210}
              items={menu}
              renderTrigger={(p) => (
                <button
                  type="button"
                  aria-label={`Actions for ${t.title}`}
                  {...p}
                  className="grid size-8 place-items-center rounded-lg border border-border bg-card text-muted-foreground shadow-lg hover:text-foreground"
                >
                  <MoreHorizontal className="size-4" aria-hidden />
                </button>
              )}
            />
          </div>
        )}
        <div className="mt-2.5 flex items-baseline justify-between gap-2">
          <span className="truncate text-[14px] font-medium text-foreground" title={t.title}>
            {t.title}
          </span>
          <span className="shrink-0 font-mono text-[11.5px] text-muted-foreground">
            {t.state === 'upcoming' ? '' : (t.released ?? '')}
          </span>
        </div>
      </div>
    </RowContextMenu>
  );
}

export function VolumesTab({
  seriesId,
  contentType,
  tiles,
  libraryFiles,
  chapters = [],
  cacheEnabled = false,
  onFind,
  isAdmin = false,
  canManage = isAdmin,
  acquisition,
  monitoring,
  onMonitoringChanged,
}: Props): React.JSX.Element {
  const router = useRouter();
  const units = unitsFor(contentType);
  const [filter, setFilter] = useState<Filter>('all');
  const [rerouting, setRerouting] = useState<{ id: number; path: string }[] | null>(null);
  const owned = tiles.filter((t) => t.state === 'owned').length;
  // Not on disk = released but not owned; upcoming volumes only count under All.
  const notOwned = tiles.filter((t) => t.state !== 'owned' && t.state !== 'upcoming').length;
  const missing = tiles.filter((t) => isFindable(t.state)).length;
  const shown = useMemo(
    () =>
      tiles.filter((t) =>
        filter === 'all'
          ? true
          : filter === 'owned'
            ? t.state === 'owned'
            : t.state !== 'owned' && t.state !== 'upcoming',
      ),
    [tiles, filter],
  );
  const slots = useAcquisitionSlots({
    acquisition,
    kind: 'volume',
    monitoring,
    hasNotOnDisk: tiles.some((t) => t.state !== 'owned' && t.state !== 'upcoming'),
  });
  const loose = looseChapterFiles(libraryFiles, chapters);
  const justImported = useJustImported(tiles);

  async function setRead(t: VolumeTile, read: boolean): Promise<void> {
    if (!t.file) return;
    const key = contentType === 'audiobook' ? `audio:vol:${t.id}` : `page:file:${t.file.id}`;
    try {
      const r = read
        ? await apiFetch(`/api/reader/progress/${encodeURIComponent(key)}`, {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              position: 1,
              seriesId,
              volumeId: t.id,
              libraryFileId: t.file.id,
              contentType,
            }),
          })
        : await apiFetch(`/api/reader/progress/${encodeURIComponent(key)}`, { method: 'DELETE' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      toast.success(read ? `Marked ${t.title} as read` : `Marked ${t.title} as unread`);
      router.refresh();
    } catch {
      toast.error('Could not update read state');
    }
  }

  const looseGroup = loose.length > 0 && (
    <section className="mt-10" aria-labelledby="unvolumed-heading">
      <div className="mb-3 flex flex-wrap items-baseline gap-3">
        <h3 id="unvolumed-heading" className={EYEBROW}>
          Not in a volume yet
        </h3>
        <span className="text-[13px] text-muted-foreground">
          Chapter files waiting for their {units.one.toLowerCase()} to come out
        </span>
      </div>
      <ul className="overflow-hidden rounded-2xl border border-border bg-card">
        {loose.map(({ file, chapter }, i) => (
          <li
            key={file.id}
            className={`grid h-14 grid-cols-[72px_minmax(0,1fr)_auto_auto] items-center gap-4 px-4 ${i ? 'border-t border-border' : ''}`}
          >
            <span className="font-mono text-[13px] tabular-nums text-foreground">
              Ch. {chapter.numberText}
            </span>
            <span className="truncate text-[14px] text-muted-foreground">
              {chapter.title ?? `Chapter ${chapter.numberText}`}
            </span>
            <SolidBadge tone="ok" icon={Check}>
              On disk
            </SolidBadge>
            <Link
              href={`/read/f/${file.id}`}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13.5px] font-medium text-muted-foreground hover:bg-hover hover:text-foreground"
            >
              <BookOpen className="size-4" aria-hidden /> Read
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );

  if (tiles.length === 0) {
    return (
      <>
        <VolumesEmptyState seriesId={seriesId} contentType={contentType} />
        {looseGroup}
      </>
    );
  }

  return (
    <>
      <AcquisitionSlots
        slots={slots}
        seriesId={seriesId}
        one={units.one.toLowerCase()}
        many={units.many}
        canChange={canManage}
        onChanged={onMonitoringChanged}
      />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Segmented
          label={`Filter ${units.many}`}
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: `All ${tiles.length}` },
            { value: 'owned', label: `On disk ${owned}` },
            { value: 'missing', label: `Not on disk ${notOwned}` },
          ]}
        />
        {missing > 0 && (
          <button
            type="button"
            onClick={() => onFind(null)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-elevated px-3 text-[13.5px] font-medium text-foreground hover:bg-hover"
          >
            <Search className="size-4" aria-hidden /> Find all missing
          </button>
        )}
      </div>
      {shown.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border p-10 text-center text-[14px] text-muted-foreground">
          {filter === 'missing'
            ? `Every ${units.one.toLowerCase()} is on disk.`
            : `No ${units.many} on disk yet.`}
        </div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-x-5 gap-y-7 md:grid-cols-[repeat(auto-fill,minmax(160px,1fr))]">
          {shown.map((t) => (
            <VolumeCard
              key={t.id}
              t={t}
              contentType={contentType}
              cacheEnabled={cacheEnabled}
              justImported={justImported.has(t.id)}
              onFind={() => onFind(t)}
              onReroute={
                isAdmin
                  ? () => {
                      const own = libraryFiles
                        .filter((f) => f.volumeId === t.id && f.chapterId === null)
                        .map((f) => ({ id: f.id, path: f.path }));
                      const list = own.length > 0 ? own : t.file ? [t.file] : [];
                      if (list.length > 0) setRerouting(list);
                    }
                  : undefined
              }
              onReadChange={(read) => void setRead(t, read)}
            />
          ))}
        </div>
      )}

      {looseGroup}

      {rerouting && (
        <RerouteSheet
          seriesId={seriesId}
          contentType={contentType}
          files={rerouting}
          onClose={() => setRerouting(null)}
          onSuccess={() => {
            setRerouting(null);
            router.refresh();
          }}
        />
      )}
    </>
  );
}
