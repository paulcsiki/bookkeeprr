'use client';

import { Fragment, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  BookOpen,
  Check,
  ChevronDown,
  CircleDashed,
  Download,
  FolderInput,
  PackageCheck,
  Search,
  BellOff,
} from 'lucide-react';
import type { ContentType } from '@bookkeeprr/types';
import { EYEBROW, Segmented, SolidBadge } from '@/components/series/atoms';
import { VirtualList } from '@/components/ui/virtual-list';
import { apiFetch } from '@/lib/api-fetch';
import { RerouteSheet } from '../RerouteSheet';
import { ChaptersEmptyState } from './TabEmptyState';
import type { SeriesAcquisition } from '@/server/acquisition/series-acquisition';
import { AcquisitionSlots, useAcquisitionSlots } from '../AcquisitionSlots';
import { useJustImported } from '../useJustImported';
import { groupByVolume, type ChapterGroup, type ChapterItem } from '../view-model';

type Filter = 'all' | 'unread' | 'missing';

/** One grid template for the header and every row, so the columns always line up. */
export const CHAPTER_COLS =
  'grid grid-cols-[52px_minmax(0,1fr)_132px_36px] sm:grid-cols-[64px_minmax(0,1fr)_104px_148px_36px] items-center gap-4';

/** Above this many chapters, groups start collapsed except the first with unread chapters. */
const COLLAPSE_OVER = 300;

/** Above this many visible lines (group headers + chapters), the list is virtualized. */
const VIRTUALIZE_OVER = 200;

type Group = ChapterGroup<ChapterItem>;
type Line = { kind: 'group'; g: Group; first: boolean } | { kind: 'row'; c: ChapterItem };

type Props = {
  seriesId: number;
  contentType: ContentType;
  items: ChapterItem[];
  totalChapters?: number | null;
  readChapterIds?: ReadonlySet<number>;
  onFind: (item: ChapterItem) => void;
  /** Re-routing moves the file on disk: admin-only, like the route. */
  isAdmin?: boolean;
  /** May change the series' monitoring (admin, or the member who added it). */
  canManage?: boolean;
  /** Latest acquisition response; drives live chapter states, the future-monitoring banner and series strip. */
  acquisition?: SeriesAcquisition | undefined;
  /** Series monitoring from the server render, to reserve the banner slot before the poll lands. */
  monitoring?: string;
  /** Called after Monitor all succeeds (refetch acquisition, refresh the page). */
  onMonitoringChanged?: () => void;
};

type LiveChapter = { state: SeriesAcquisition['units'][number]['state']; pct: number | null };

export function ChaptersTab({
  seriesId,
  contentType,
  items,
  totalChapters = null,
  readChapterIds,
  onFind,
  isAdmin = false,
  canManage = isAdmin,
  acquisition,
  monitoring,
  onMonitoringChanged,
}: Props): React.JSX.Element {
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>('all');
  const [readIds, setReadIds] = useState<ReadonlySet<number>>(() => new Set(readChapterIds ?? []));
  const [rerouting, setRerouting] = useState<{ id: number; path: string } | null>(null);
  const allGroups = useMemo(() => groupByVolume(items, contentType), [items, contentType]);
  const [closed, setClosed] = useState<Set<string>>(() => {
    if (items.length <= COLLAPSE_OVER) return new Set();
    const firstUnread = allGroups.find((g) => g.items.some((c) => !readIds.has(c.id)));
    return new Set(allGroups.filter((g) => g !== firstUnread).map((g) => g.key));
  });

  const rows = items.filter((c) =>
    filter === 'all' ? true : filter === 'unread' ? !readIds.has(c.id) : !c.present,
  );
  const groups = useMemo(() => groupByVolume(rows, contentType), [rows, contentType]);
  const live = useMemo(() => {
    const m = new Map<number, LiveChapter>();
    for (const u of acquisition?.units ?? []) {
      if (u.kind !== 'chapter') continue;
      m.set(u.unitId, {
        state: u.state,
        pct: u.progress != null ? Math.round(u.progress * 100) : null,
      });
    }
    return m;
  }, [acquisition]);
  // A server-rendered present chapter never drops back to an in-flight state.
  const unitStates = useMemo(
    () =>
      items.map((c) => ({
        id: c.id,
        state: c.present ? 'owned' : (live.get(c.id)?.state ?? 'missing'),
      })),
    [items, live],
  );
  const justImported = useJustImported(unitStates);
  const slots = useAcquisitionSlots({
    acquisition,
    kind: 'chapter',
    monitoring,
    hasNotOnDisk: items.some((c) => !c.present),
  });
  const ownedN = items.filter((c) => c.present).length;
  const readN = items.filter((c) => readIds.has(c.id)).length;

  async function toggleRead(chapterId: number, next: boolean): Promise<void> {
    const flip = (on: boolean): void =>
      setReadIds((prev) => {
        const u = new Set(prev);
        if (on) u.add(chapterId);
        else u.delete(chapterId);
        return u;
      });
    flip(next);
    try {
      const res = await apiFetch(`/api/series/${seriesId}/chapters/${chapterId}/read`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ read: next }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch {
      flip(!next);
      toast.error('Could not update read state');
    }
  }

  function groupHeader(g: Group, topBorder: boolean): React.JSX.Element {
    const isClosed = closed.has(g.key);
    const done = g.items.filter((c) => readIds.has(c.id)).length;
    return (
      <button
        type="button"
        aria-expanded={!isClosed}
        onClick={() =>
          setClosed((s) => {
            const n = new Set(s);
            if (n.has(g.key)) n.delete(g.key);
            else n.add(g.key);
            return n;
          })
        }
        className={`flex h-11 w-full items-center gap-3 bg-elevated px-4 text-left hover:bg-hover ${topBorder ? 'border-t border-border' : ''}`}
      >
        <ChevronDown
          className={`size-4 text-muted-foreground transition ${isClosed ? '-rotate-90' : ''}`}
          aria-hidden
        />
        <span className="text-[13.5px] font-semibold text-foreground">{g.label}</span>
        <span className="font-mono text-[12px] text-muted-foreground">
          {done}/{g.items.length} read
        </span>
      </button>
    );
  }

  function chapterRow(c: ChapterItem): React.JSX.Element {
    const isRead = readIds.has(c.id);
    const lv = c.present ? undefined : live.get(c.id);
    const flash = justImported.has(c.id);
    return (
      <div
        role="row"
        data-testid={`chapter-${c.numberText}`}
        className={`group ${CHAPTER_COLS} h-[52px] border-t border-border px-4 hover:bg-hover`}
      >
        <span role="cell" className="font-mono text-[13px] tabular-nums text-foreground">
          {c.numberText}
        </span>
        <span
          role="cell"
          className={`truncate text-[14px] ${isRead ? 'text-muted-foreground' : 'text-foreground'}`}
          title={c.title}
        >
          {c.title}
        </span>
        <span
          role="cell"
          className="hidden font-mono text-[12px] tabular-nums text-muted-foreground sm:block"
        >
          {c.released ?? '-'}
        </span>
        <span role="cell" className="flex min-w-0 items-center gap-1">
          {flash ? (
            <SolidBadge tone="ok" icon={PackageCheck}>
              Imported
            </SolidBadge>
          ) : lv?.state === 'queued' ? (
            <SolidBadge tone="info" icon={Download}>
              Queued
            </SolidBadge>
          ) : lv?.state === 'downloading' ? (
            <SolidBadge tone="info" icon={Download}>
              {lv.pct != null ? `${lv.pct}%` : 'Downloading'}
            </SolidBadge>
          ) : lv?.state === 'importing' ? (
            <SolidBadge tone="info" icon={FolderInput}>
              Importing
            </SolidBadge>
          ) : c.present && c.readHref ? (
            <>
              <Link
                href={c.readHref}
                aria-label={`Read chapter ${c.numberText}`}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13.5px] font-medium text-muted-foreground hover:bg-card hover:text-foreground"
              >
                <BookOpen className="size-4" aria-hidden /> Read
              </Link>
              {isAdmin && c.file && (
                <button
                  type="button"
                  aria-label={`Re-route chapter ${c.numberText}`}
                  title="Re-route file"
                  onClick={() => setRerouting(c.file)}
                  className="grid size-8 place-items-center rounded-lg text-muted-foreground opacity-0 hover:bg-card hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
                >
                  <FolderInput className="size-4" aria-hidden />
                </button>
              )}
            </>
          ) : c.present ? (
            <SolidBadge tone="ok" icon={Check} title="Inside a volume file">
              On disk
            </SolidBadge>
          ) : c.downloading ? (
            <SolidBadge tone="info" icon={Download}>
              Downloading
            </SolidBadge>
          ) : (
            <button
              type="button"
              onClick={() => onFind(c)}
              title="Search releases for this chapter"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-dashed border-border px-2.5 text-[12.5px] font-medium text-muted-foreground hover:border-primary hover:text-foreground"
            >
              {lv?.state === 'searching' ? (
                <Search className="size-3.5" aria-hidden />
              ) : lv?.state === 'unmonitored' ? (
                <BellOff className="size-3.5" aria-hidden />
              ) : (
                <CircleDashed className="size-3.5" aria-hidden />
              )}{' '}
              {lv?.state === 'searching'
                ? 'Searching'
                : lv?.state === 'unmonitored'
                  ? 'Not monitored'
                  : 'Not on disk'}
            </button>
          )}
        </span>
        <span role="cell" className="flex justify-center">
          <button
            type="button"
            role="checkbox"
            aria-checked={isRead}
            aria-label={
              isRead ? `Mark chapter ${c.numberText} unread` : `Mark chapter ${c.numberText} read`
            }
            onClick={() => void toggleRead(c.id, !isRead)}
            className={`grid size-7 place-items-center rounded-full border transition ${isRead ? 'border-transparent' : 'border-input text-transparent hover:text-muted-foreground'}`}
            style={
              isRead
                ? {
                    background: 'var(--color-ok)',
                    color: 'var(--color-status-foreground)',
                  }
                : undefined
            }
          >
            <Check className="size-3.5" strokeWidth={3} aria-hidden />
          </button>
        </span>
      </div>
    );
  }

  // Flattened lines for the virtualized view of a long list.
  const lines: Line[] = groups.flatMap((g, i) => [
    { kind: 'group' as const, g, first: i === 0 },
    ...(closed.has(g.key) ? [] : g.items.map((c) => ({ kind: 'row' as const, c }))),
  ]);
  const virtual = lines.length > VIRTUALIZE_OVER;

  if (items.length === 0) {
    return <ChaptersEmptyState seriesId={seriesId} totalChapters={totalChapters} />;
  }

  return (
    <div>
      <AcquisitionSlots
        slots={slots}
        seriesId={seriesId}
        one="chapter"
        many="chapters"
        canChange={canManage}
        onChanged={onMonitoringChanged}
      />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Segmented
          label="Filter chapters"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All' },
            { value: 'unread', label: 'Unread' },
            { value: 'missing', label: 'Not on disk' },
          ]}
        />
        <span className="font-mono text-[12.5px] text-muted-foreground">
          {items.length} synced{totalChapters ? ` of ${totalChapters} known` : ''} · {ownedN} on
          disk · {readN} read
        </span>
      </div>
      <div
        className="overflow-hidden rounded-2xl border border-border bg-card"
        role="table"
        aria-label="Chapters"
      >
        <div role="row" className={`${CHAPTER_COLS} h-10 border-b border-border px-4`}>
          {['Ch.', 'Title', 'Released', 'File', 'Read'].map((h, i) => (
            <span
              key={h}
              role="columnheader"
              className={`${EYEBROW} ${i === 2 ? 'hidden sm:block' : ''} ${i === 4 ? 'text-center' : ''}`}
            >
              {h}
            </span>
          ))}
        </div>
        {groups.length === 0 && (
          <div className="p-10 text-center text-[14px] text-muted-foreground">
            No chapters match this filter.
          </div>
        )}
        {virtual ? (
          <div data-testid="chapters-virtual">
            <VirtualList
              items={lines}
              estimateSize={(i) => (lines[i]?.kind === 'group' ? 45 : 52)}
              keyExtractor={(l) => (l.kind === 'group' ? `g:${l.g.key}` : `c:${l.c.id}`)}
              className="h-[min(70vh,720px)]"
              dynamicHeight
              renderItem={(l) =>
                l.kind === 'group' ? groupHeader(l.g, !l.first) : chapterRow(l.c)
              }
            />
          </div>
        ) : (
          groups.map((g) => (
            <div key={g.key} role="rowgroup" className="border-b border-border last:border-b-0">
              {groupHeader(g, false)}
              {!closed.has(g.key) &&
                g.items.map((c) => <Fragment key={c.id}>{chapterRow(c)}</Fragment>)}
            </div>
          ))
        )}
      </div>

      {rerouting && (
        <RerouteSheet
          seriesId={seriesId}
          contentType={contentType}
          files={[rerouting]}
          onClose={() => setRerouting(null)}
          onSuccess={() => {
            setRerouting(null);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
