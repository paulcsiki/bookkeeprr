'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import * as TabsPrimitive from '@radix-ui/react-tabs';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { FolderTree, Magnet, RefreshCw, Search, Settings2, Trash2, Wand2 } from 'lucide-react';
import { useBreadcrumbLabel } from '@/components/shell/BreadcrumbLabels';
import { ManualGrabDialog } from '@/components/search/ManualGrabDialog';
import { RenameDialog } from '@/components/library/RenameDialog';
import { SearchReleasesDialog, type SearchFocus } from '@/components/series/SearchReleasesDialog';
import { DeleteSeriesDialog } from '@/components/series/DeleteSeriesDialog';
import type { MenuItem } from '@/components/series/PortalMenu';
import { apiFetch } from '@/lib/api-fetch';
import { cn } from '@/lib/utils';
import { libraryCoverSrc } from '@/server/images/allowlist';
import type {
  SeriesRow,
  VolumeRow,
  ChapterRow,
  LibraryFileRow,
  QualityProfileRow,
  BookSeriesRow,
} from '@/server/db/schema';
import { SeriesHero } from './SeriesHero';
import { OverviewTab } from './tabs/OverviewTab';
import { VolumesTab } from './tabs/VolumesTab';
import { ChaptersTab } from './tabs/ChaptersTab';
import { SettingsTab } from './tabs/SettingsTab';
import { CollectionCard, DetailsCard } from './RailCards';
import { SuwayomiLinkCard } from './SuwayomiLinkCard';
import { unitKey, useRefreshWhenNewlyOwned, useSeriesAcquisition } from './useSeriesAcquisition';
import {
  applyAcquisition,
  buildChapterItems,
  buildReadCta,
  buildVolumeTiles,
  detailFacts,
  downloadingNumbers,
  externalLinks,
  fileSummary,
  focusQuery,
  holdings,
  isSingleItem,
  kindLabel,
  unitLabel,
  unitsFor,
  type ActiveDownload,
  type CollectionSummary,
  type ReadMark,
} from './view-model';

type Tab = 'overview' | 'volumes' | 'chapters' | 'settings';

type Props = {
  series: SeriesRow;
  volumes: VolumeRow[];
  chapters: ChapterRow[];
  libraryFiles: LibraryFileRow[];
  qualityProfiles: QualityProfileRow[];
  isAdmin?: boolean;
  /** May change, refresh and delete this series (admin, or the member who added it). */
  canManage?: boolean;
  /** When true, route cover URLs through the caching `/api/img` proxy. */
  cacheEnabled?: boolean;
  /** Chapter ids the current user has marked read. */
  readChapterIds?: ReadonlySet<number>;
  /** The in-progress readable to resume, with its position (0..1). */
  resume?: { readableKey: string; position: number } | null;
  /** Per-volume read state for the current user (volumeId → state), as entries. */
  volumeReadStates?: ReadonlyArray<[number, ReadMark]>;
  /** Book series this title belongs to (ebook/audiobook), for the Settings membership control. */
  bookSeries?: (BookSeriesRow & { memberCount: number }) | null;
  /** "Part of a collection" summary for the rail. */
  collection?: CollectionSummary | null;
  /** In-flight downloads for this series. */
  activeDownloads?: ActiveDownload[];
  /** Actual on-disk series dir derived from the tracked files. */
  currentDir?: string;
  /** Suwayomi is enabled and has a base URL (server-computed). */
  suwayomiConfigured?: boolean;
};

export function SeriesDetail({
  series,
  volumes,
  chapters,
  libraryFiles,
  qualityProfiles,
  isAdmin = false,
  canManage = isAdmin,
  cacheEnabled = false,
  readChapterIds,
  resume = null,
  volumeReadStates = [],
  bookSeries = null,
  collection = null,
  activeDownloads = [],
  currentDir,
  suwayomiConfigured = false,
}: Props): React.JSX.Element {
  const ct = series.contentType;
  const title = series.titleEnglish ?? series.titleRomaji ?? `Series #${series.id}`;
  const units = unitsFor(ct);
  const single = isSingleItem(series);
  useBreadcrumbLabel(`/library/${series.id}`, title);

  const router = useRouter();
  const qc = useQueryClient();
  const acq = useSeriesAcquisition(series.id);
  const serverTiles = useMemo(
    () =>
      buildVolumeTiles({
        contentType: ct,
        volumes,
        files: libraryFiles,
        readStates: new Map(volumeReadStates),
        downloading: downloadingNumbers(activeDownloads, 'volume'),
      }),
    [ct, volumes, libraryFiles, volumeReadStates, activeDownloads],
  );
  const tiles = useMemo(() => applyAcquisition(serverTiles, acq.data), [serverTiles, acq.data]);
  const chapterItems = useMemo(
    () =>
      buildChapterItems({
        chapters,
        volumes,
        files: libraryFiles,
        ownedThroughChapter: series.ownedThroughChapter,
        downloading: downloadingNumbers(activeDownloads, 'chapter'),
      }),
    [chapters, volumes, libraryFiles, series.ownedThroughChapter, activeDownloads],
  );
  // A unit the poll shows owned but the server-rendered page does not has a
  // new file on disk: pull the server-rendered rows (files, read states) once.
  const serverOwned = useMemo(
    () =>
      new Set([
        ...serverTiles.filter((t) => t.state === 'owned').map((t) => unitKey('volume', t.id)),
        ...chapterItems.filter((c) => c.present).map((c) => unitKey('chapter', c.id)),
      ]),
    [serverTiles, chapterItems],
  );
  const refreshPage = useCallback(() => router.refresh(), [router]);
  useRefreshWhenNewlyOwned(acq.data, serverOwned, refreshPage);
  const hold = holdings({
    contentType: ct,
    granularity: series.granularity,
    single,
    files: libraryFiles,
    tiles,
    chapters: chapterItems,
  });
  const cta = buildReadCta({ series, single, resume, files: libraryFiles, volumes, chapters });
  const { format, size } = fileSummary(libraryFiles);

  const showUnits = series.granularity === 'volume' && !single;
  // A single item keeps its Chapters tab when chapter rows exist (e.g. a book
  // tracked by chapter, or a light novel with synced chapters).
  const showChapters = chapters.length > 0 || (!single && series.granularity === 'chapter');

  const [tab, setTab] = useState<Tab>('overview');
  const [search, setSearch] = useState<SearchFocus | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  // `?action=rename` (the "Rename files" prompt) opens the rename preview.
  const renameAction = useSearchParams().get('action') === 'rename';
  useEffect(() => {
    if (!renameAction || !isAdmin) return;
    setRenameOpen(true);
    // Strip the deep-link param so a reload does not reopen the preview.
    router.replace(`/library/${series.id}`, { scroll: false });
  }, [renameAction, isAdmin, router, series.id]);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [activityKey, setActivityKey] = useState(0);
  // In-flight admin actions: their menu items are disabled until they settle.
  const [refreshing, setRefreshing] = useState(false);
  const [replaying, setReplaying] = useState(false);

  async function refreshMetadata(): Promise<void> {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const r = await apiFetch(`/api/series/${series.id}/refresh-metadata`, { method: 'POST' });
      if (!r.ok) {
        const body = (await r.json().catch(() => ({}))) as { error?: string; message?: string };
        toast.error(body.error ?? body.message ?? `Refresh failed (HTTP ${r.status})`);
        return;
      }
      toast.success('Metadata refresh queued', {
        description: 'Covers and details update shortly.',
      });
      setActivityKey((k) => k + 1);
      void qc.invalidateQueries({ queryKey: ['series-acquisition', series.id] });
    } catch {
      toast.error('Refresh failed');
    } finally {
      setRefreshing(false);
    }
  }

  async function replayMatcher(): Promise<void> {
    if (replaying) return;
    setReplaying(true);
    try {
      await startReplay();
    } catch {
      toast.error('Replay failed to start');
    } finally {
      setReplaying(false);
    }
  }

  async function startReplay(): Promise<void> {
    const r = await apiFetch('/api/settings/matcher/replays', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ windowDays: 90, seriesId: series.id }),
    });
    if (r.status === 409) {
      const body = (await r.json()) as { runId: number };
      toast.error(`A replay is already running (run #${body.runId})`);
    } else if (!r.ok) {
      toast.error(`Replay failed to start: ${await r.text()}`);
    } else {
      const body = (await r.json()) as { runId: number };
      void qc.invalidateQueries({ queryKey: ['series-acquisition', series.id] });
      toast.success(
        <span>
          Replay started.{' '}
          <Link href={`/settings/matcher/replays/${body.runId}`} className="underline">
            View results →
          </Link>
        </span>,
      );
    }
  }

  const more: MenuItem[] = [
    { icon: Search, label: 'Search releases', onSelect: () => setSearch({ label: 'everything' }) },
    ...(isAdmin
      ? [
          // A free-form magnet or .torrent is admin-only, like the route.
          { icon: Magnet, label: 'Add a download manually', onSelect: () => setManualOpen(true) },
          // Renaming moves files on disk: admin-only, like the route.
          { icon: FolderTree, label: 'Organize files', onSelect: () => setRenameOpen(true) },
          {
            icon: Wand2,
            label: 'Replay matcher',
            onSelect: () => void replayMatcher(),
            disabled: replaying,
          },
        ]
      : []),
    // Refreshing, like changing and deleting, is for admins and the adder.
    ...(canManage
      ? [
          {
            icon: RefreshCw,
            label: 'Refresh metadata',
            onSelect: () => void refreshMetadata(),
            sep: true,
            disabled: refreshing,
          },
        ]
      : []),
    { icon: Settings2, label: 'Series settings', onSelect: () => setTab('settings'), sep: true },
    // Deleting (optionally with files): admins and the member who added it.
    ...(canManage
      ? [
          {
            icon: Trash2,
            label: 'Delete series',
            onSelect: () => setDeleteOpen(true),
            danger: true,
          },
        ]
      : []),
  ];

  const tabs: { k: Tab; l: string; n?: number }[] = [
    { k: 'overview', l: 'Overview' },
    // Comic issues are stored as chapter rows (ComicVine), so for comics the
    // chapter tab is "Issues" and the volume tab holds collected trades.
    ...(showUnits
      ? [{ k: 'volumes' as Tab, l: ct === 'comic' ? 'Trades' : units.tab, n: tiles.length }]
      : []),
    ...(showChapters
      ? [{ k: 'chapters' as Tab, l: ct === 'comic' ? 'Issues' : 'Chapters', n: chapters.length }]
      : []),
    { k: 'settings', l: 'Settings' },
  ];
  const activeTab: Tab = tabs.some((t) => t.k === tab) ? tab : 'overview';

  const altTitles =
    [
      series.titleRomaji && series.titleRomaji !== title ? series.titleRomaji : null,
      series.titleNative,
    ]
      .filter(Boolean)
      .join(' · ') || null;
  const byline =
    [series.author, ct === 'audiobook' && series.narrator ? `read by ${series.narrator}` : null]
      .filter(Boolean)
      .join(' · ') || null;
  const audioVolumeId =
    ct === 'audiobook' ? (libraryFiles.find((f) => f.volumeId !== null)?.volumeId ?? null) : null;

  return (
    <div className="mx-auto flex w-full max-w-[1680px] flex-col gap-8 pb-16">
      <SeriesHero
        seriesId={series.id}
        contentType={ct}
        title={title}
        altTitles={altTitles}
        byline={byline}
        coverSrc={libraryCoverSrc(series.coverUrl, cacheEnabled) ?? null}
        status={series.status}
        monitoring={series.monitoring}
        kind={kindLabel(series, single, volumes.length)}
        kindIsFact={single}
        holdings={hold}
        format={format}
        size={size}
        cta={cta}
        more={more}
        activityKey={activityKey}
        inFlight={acq.data?.counts.inFlight}
        onFindMissing={() => setSearch({ label: `${hold.missing} missing` })}
        onSearchAll={() => setSearch({ label: 'everything' })}
      />

      <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_380px]">
        <TabsPrimitive.Root
          value={activeTab}
          onValueChange={(v) => setTab(v as Tab)}
          className="min-w-0"
        >
          <TabsPrimitive.List
            aria-label="Series sections"
            className="mb-6 flex gap-1 overflow-x-auto border-b border-border"
          >
            {tabs.map((t) => (
              <TabsPrimitive.Trigger
                key={t.k}
                value={t.k}
                className="group relative -mb-px flex h-12 shrink-0 items-center gap-2 px-4 text-[15px] font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=active]:text-foreground"
              >
                {t.l}
                {t.n !== undefined && (
                  <span
                    className={cn(
                      'rounded-full px-1.5 py-px font-mono text-[11.5px] tabular-nums',
                      activeTab === t.k
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-elevated-2 text-muted-foreground',
                    )}
                  >
                    {t.n}
                  </span>
                )}
                <span className="absolute inset-x-2 bottom-0 hidden h-0.5 rounded-full bg-primary group-data-[state=active]:block" />
              </TabsPrimitive.Trigger>
            ))}
          </TabsPrimitive.List>

          <TabsPrimitive.Content value="overview" className="focus-visible:outline-none">
            <OverviewTab
              seriesId={series.id}
              contentType={ct}
              description={series.description}
              tiles={showUnits ? tiles : null}
              single={single}
              audioVolumeId={audioVolumeId}
              format={format}
            />
          </TabsPrimitive.Content>
          {showUnits && (
            <TabsPrimitive.Content value="volumes" className="focus-visible:outline-none">
              <VolumesTab
                seriesId={series.id}
                contentType={ct}
                tiles={tiles}
                libraryFiles={libraryFiles}
                chapters={chapters}
                cacheEnabled={cacheEnabled}
                isAdmin={isAdmin}
                canManage={canManage}
                acquisition={acq.data}
                monitoring={series.monitoring}
                onMonitoringChanged={() => {
                  void qc.invalidateQueries({ queryKey: ['series-acquisition', series.id] });
                  router.refresh();
                }}
                onFind={(t) =>
                  setSearch(
                    t
                      ? {
                          label: unitLabel(ct, t.number),
                          query: focusQuery(title, ct, 'volume', t.number),
                        }
                      : { label: `${hold.missing} missing` },
                  )
                }
              />
            </TabsPrimitive.Content>
          )}
          {showChapters && (
            <TabsPrimitive.Content value="chapters" className="focus-visible:outline-none">
              <ChaptersTab
                seriesId={series.id}
                contentType={ct}
                items={chapterItems}
                totalChapters={series.totalChapters}
                readChapterIds={readChapterIds}
                isAdmin={isAdmin}
                canManage={canManage}
                acquisition={acq.data}
                monitoring={series.monitoring}
                onMonitoringChanged={() => {
                  void qc.invalidateQueries({ queryKey: ['series-acquisition', series.id] });
                  router.refresh();
                }}
                onFind={(c) =>
                  setSearch({
                    label: `Ch. ${c.numberText}`,
                    query: focusQuery(title, ct, 'chapter', c.numberText),
                  })
                }
              />
            </TabsPrimitive.Content>
          )}
          <TabsPrimitive.Content value="settings" className="focus-visible:outline-none">
            <SettingsTab
              series={series}
              qualityProfiles={qualityProfiles}
              bookSeries={bookSeries}
              currentDir={currentDir}
              readOnly={!canManage}
            />
          </TabsPrimitive.Content>
        </TabsPrimitive.Root>

        <aside className="flex flex-col gap-5 xl:sticky xl:top-24">
          <DetailsCard
            facts={detailFacts(series, libraryFiles, volumes.length)}
            folder={currentDir ?? series.rootPath}
            links={externalLinks(series)}
          />
          {collection && <CollectionCard collection={collection} contentType={ct} />}
          {isAdmin && suwayomiConfigured && (ct === 'manga' || ct === 'comic') && (
            <SuwayomiLinkCard
              series={{
                id: series.id,
                title,
                granularity: series.granularity,
                ownedThroughChapter: series.ownedThroughChapter,
              }}
              ownedVolumeFiles={libraryFiles.filter((f) => f.volumeId !== null).length}
            />
          )}
        </aside>
      </div>

      <SearchReleasesDialog
        seriesId={series.id}
        contentType={ct}
        open={search !== null}
        onOpenChange={(o) => {
          if (!o) setSearch(null);
        }}
        focus={search ?? { label: 'everything' }}
      />
      {isAdmin && (
        <ManualGrabDialog seriesId={series.id} open={manualOpen} onOpenChange={setManualOpen} />
      )}
      <RenameDialog seriesId={series.id} open={renameOpen} onOpenChange={setRenameOpen} />
      <DeleteSeriesDialog
        seriesId={series.id}
        title={title}
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
      />
    </div>
  );
}
