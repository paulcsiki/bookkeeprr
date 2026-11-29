/**
 * Pure helpers for the tablet Library (no React): fluid grid columns, list
 * lanes, the A-Z rail rule, relative "updated" labels and the context-menu
 * builders. The screen reads everything it can from the phone Library model.
 */
import {
  Bell,
  BellOff,
  BookOpen,
  Check,
  Download,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Headphones,
  Library,
  Pencil,
  Trash2,
  FolderTree,
  Wand2,
} from 'lucide-react-native';
import type { LucideIcon } from 'lucide-react-native';
import type { MenuItem } from '@/components/kit';
import type { SeriesSummary } from '@/api/schemas';
import type { LibraryCoverSize, LibrarySort } from '@/state/libraryFilterStore';
import { SORT_OPTIONS, readVerb } from '../libraryModel';
import { canRead } from '../cardStatus';

/** Smallest cover width per size (the design's `COVER_MIN`). */
export const COVER_MIN: Record<LibraryCoverSize, number> = { s: 120, m: 176, l: 232 };
export const GRID_GAP = 16;
/** Pane width from which the list view shows its fixed lanes. */
export const LANES_MIN_WIDTH = 1000;
/** Items needed before the A-Z rail shows (cards only, groups excluded). */
export const RAIL_MIN_ITEMS = 12;

/**
 * Columns of a fluid grid: as many cells of at least `min` as fit, like CSS
 * `repeat(auto-fill, minmax(min, 1fr))` with the given gap. Never below 1.
 */
export function fluidColumns(width: number, min: number, gap = GRID_GAP): number {
  if (!(width > 0)) return 1;
  return Math.max(1, Math.floor((width + gap) / (min + gap)));
}

/** Library grid columns for a measured content width and cover size. */
export function coverColumns(width: number, size: LibraryCoverSize): number {
  return fluidColumns(width, COVER_MIN[size]);
}

/** The list view's fixed lanes need a wide pane; narrower panes use the compact row. */
export function showsLanes(width: number): boolean {
  return width >= LANES_MIN_WIDTH;
}

/** The A-Z rail: title sorts only, and only with enough cards to need it. */
export function showsTabletRail(sort: LibrarySort, cardCount: number): boolean {
  return (sort === 'title:asc' || sort === 'title:desc') && cardCount > RAIL_MIN_ITEMS;
}

const DAY = 86_400_000;

/** Whole days since an ISO timestamp (null when missing or unparseable). */
export function daysSince(iso: string | null | undefined, now: number): number | null {
  if (!iso) return null;
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return null;
  return Math.max(0, Math.floor((now - at) / DAY));
}

/** "Today", "Yesterday", "3 d ago", "5 wk ago", "4 mo ago", "2 y ago"; "-" when none. */
export function updatedLabel(iso: string | null | undefined, now: number): string {
  const d = daysSince(iso, now);
  if (d === null) return '-';
  if (d === 0) return 'Today';
  if (d === 1) return 'Yesterday';
  if (d < 14) return `${d} d ago`;
  if (d < 60) return `${Math.floor(d / 7)} wk ago`;
  if (d < 730) return `${Math.floor(d / 30)} mo ago`;
  return `${Math.floor(d / 365)} y ago`;
}

/** Updated within the last week reads in the foreground colour. */
export function isRecentlyUpdated(iso: string | null | undefined, now: number): boolean {
  const d = daysSince(iso, now);
  return d !== null && d < 7;
}

/** A blank icon so non-selected sort rows line up under the check. */
const Blank = (() => null) as unknown as LucideIcon;

/** Sort options as one menu group; the active one carries a check. */
export function sortMenuGroups(sort: LibrarySort, onPick: (s: LibrarySort) => void): MenuItem[][] {
  return [
    SORT_OPTIONS.map((o) => ({
      id: `sort-${o.value}`,
      icon: sort === o.value ? Check : Blank,
      label: o.label,
      onPress: () => onPick(o.value),
    })),
  ];
}

export interface SeriesMenuHandlers {
  onRead: () => void;
  onOpen: () => void;
  onMove: () => void;
  onToggleMonitor: () => void;
  onDownload: () => void;
  onRemoveFromDevice: () => void;
  /** Convert to collection: set only for an admin's standalone ebook / audiobook. */
  onConvert?: (() => void) | undefined;
}

/**
 * Long-press menu of a series (design `seriesMenu`): Read / Listen / Resume
 * (only when something is on disk) and Open series; then, for admins, Move to
 * group and Monitor / Stop monitoring (both PATCH the series); then Download
 * to or Remove from this device. `device` is "this iPad" / "this tablet".
 */
export function seriesMenuGroups(
  s: SeriesSummary,
  opts: { admin: boolean; onDevice: boolean; device: string },
  h: SeriesMenuHandlers,
): MenuItem[][] {
  const first: MenuItem[] = [];
  if (canRead(s)) {
    first.push({
      id: 'read',
      icon: s.contentType === 'audio' ? Headphones : BookOpen,
      label: readVerb(s.contentType, s.readState),
      onPress: h.onRead,
    });
  }
  first.push({ id: 'open', icon: FolderOpen, label: 'Open series', onPress: h.onOpen });
  const second: MenuItem[] = [];
  if (opts.admin) {
    second.push({ id: 'move', icon: FolderInput, label: 'Move to group', onPress: h.onMove });
    second.push({
      id: 'monitor',
      icon: s.monitored ? BellOff : Bell,
      label: s.monitored ? 'Stop monitoring' : 'Monitor new releases',
      onPress: h.onToggleMonitor,
    });
    if (h.onConvert) {
      second.push({
        id: 'convert',
        icon: Library,
        label: 'Convert to collection',
        onPress: h.onConvert,
      });
    }
  }
  second.push(
    opts.onDevice
      ? {
          id: 'remove-device',
          icon: Trash2,
          label: `Remove from ${opts.device}`,
          onPress: h.onRemoveFromDevice,
        }
      : {
          id: 'download',
          icon: Download,
          label: `Download to ${opts.device}`,
          onPress: h.onDownload,
        },
  );
  return [first, second];
}

/** Group actions (admins only: every group route is admin-only on the server). */
export function groupMenuGroups(h: {
  onRename: () => void;
  onNewSubgroup: () => void;
  onDelete: () => void;
}): MenuItem[][] {
  return [
    [
      { id: 'rename', icon: Pencil, label: 'Rename', onPress: h.onRename },
      { id: 'new-subgroup', icon: FolderPlus, label: 'New subgroup', onPress: h.onNewSubgroup },
    ],
    [{ id: 'delete', icon: Trash2, label: 'Delete group', danger: true, onPress: h.onDelete }],
  ];
}

/** The header More menu: New group and Import a folder (admins). */
export function moreMenuGroups(h: {
  onNewGroup: () => void;
  onImport: () => void;
  onRenameAll?: (() => void) | undefined;
}): MenuItem[][] {
  return [
    [{ id: 'new-group', icon: FolderPlus, label: 'New group', onPress: h.onNewGroup }],
    [
      { id: 'import', icon: FolderTree, label: 'Import a folder', onPress: h.onImport },
      ...(h.onRenameAll
        ? [{ id: 'rename-all', icon: Wand2, label: 'Rename all', onPress: h.onRenameAll }]
        : []),
    ],
  ];
}
