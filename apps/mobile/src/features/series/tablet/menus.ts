/**
 * Press-point context menus of the tablet series detail (design `volMenu`,
 * `downloadMenu`). Pure builders: the screen supplies the handlers and the
 * position; `ContextMenu` renders them.
 */
import { BookOpen, Check, Download, Eye, EyeOff, Headphones, Search } from 'lucide-react-native';
import type { MenuItem } from '@/components/kit';
import type { SeriesChapter, SeriesDetail, Volume } from '@/api/schemas';
import { fmtEta, fmtSpeed, unitsFor, volumeLiveState, type AcquiredUnit } from '../model';
import { moveFileItem, volumeSubline } from '../sheets';
import type { DownloadChoice } from '../sheets';

export interface VolumeMenuHandlers {
  onRead: (v: Volume) => void;
  onToggleRead: (v: Volume) => void;
  onDownload: (v: Volume) => void;
  onFind: (v: Volume) => void;
  onOpenActivity: () => void;
  /** Admin only: move (re-route) the unit's file. Omitted for members. */
  onMove?: ((v: Volume) => void) | undefined;
  /** Offline, Move file is disabled with a hint. */
  online?: boolean | undefined;
}

/**
 * The menu of one volume tile. Owned: Read / Listen / Continue, Mark as read /
 * unread, Download to this device. In flight (queued, searching, downloading,
 * importing): "Track in Activity", with speed and ETA in the title. Not out
 * yet: a note that monitoring covers it. Not on disk: Search releases.
 * Unmonitored: a note that it will not be searched.
 */
export function volumeMenu(
  v: AcquiredUnit<Volume>,
  s: SeriesDetail,
  device: string,
  h: VolumeMenuHandlers,
): { title: string; groups: MenuItem[][] } {
  const u = unitsFor(s.contentType);
  const audio = s.contentType === 'audio';
  const st = volumeLiveState(v);
  const live = [fmtSpeed(v.speedBps), fmtEta(v.etaSeconds)].filter(Boolean).join(' · ');
  const title = [`${u.one} ${String(v.number)}`, volumeSubline(v, audio), live]
    .filter(Boolean)
    .join(' · ');
  if (st === 'owned') {
    return {
      title,
      groups: [
        [
          {
            id: 'read',
            icon: audio ? Headphones : BookOpen,
            label: v.read === 'reading' ? 'Continue' : audio ? 'Listen' : 'Read',
            onPress: () => h.onRead(v),
          },
          {
            id: 'mark',
            icon: Check,
            label: v.read === 'finished' ? 'Mark as unread' : 'Mark as read',
            onPress: () => h.onToggleRead(v),
          },
          {
            id: 'download',
            icon: Download,
            label: `Download to ${device}`,
            onPress: () => h.onDownload(v),
          },
          ...(h.onMove ? [moveFileItem(h.online ?? true, () => h.onMove?.(v))] : []),
        ],
      ],
    };
  }
  if (st === 'upcoming') {
    return {
      title,
      groups: [
        [{ id: 'note', icon: Eye, label: 'Grabbed when it releases', onPress: () => undefined }],
      ],
    };
  }
  if (st === 'unmonitored') {
    return {
      title,
      groups: [
        [
          {
            id: 'note',
            icon: EyeOff,
            label: 'Not monitored, so not searched',
            onPress: () => undefined,
          },
        ],
      ],
    };
  }
  if (st === 'missing') {
    return {
      title,
      groups: [
        [{ id: 'find', icon: Search, label: 'Search releases', onPress: () => h.onFind(v) }],
      ],
    };
  }
  return {
    title,
    groups: [
      [{ id: 'activity', icon: Download, label: 'Track in Activity', onPress: h.onOpenActivity }],
    ],
  };
}

/** Long-press menu of an owned chapter (admin): Read and Move file. */
export function chapterMenu(
  c: SeriesChapter,
  s: SeriesDetail,
  h: {
    onRead: (c: SeriesChapter) => void;
    /** Admin only, and only for a chapter with a file of its own. */
    onMove?: ((c: SeriesChapter) => void) | undefined;
    online: boolean;
  },
): { title: string; groups: MenuItem[][] } {
  return {
    title: s.contentType === 'comic' ? `Issue #${c.number}` : `Chapter ${c.number}`,
    groups: [
      [
        { id: 'read', icon: BookOpen, label: 'Read', onPress: () => h.onRead(c) },
        ...(h.onMove ? [moveFileItem(h.online, () => h.onMove?.(c))] : []),
      ],
    ],
  };
}

/** "Download to this iPad" choices as a menu (design `downloadMenu`). */
export function downloadMenu(
  choices: DownloadChoice[],
  device: string,
  onPick: (c: DownloadChoice) => void,
): { title: string; groups: MenuItem[][] } {
  const title = `Download to ${device}`;
  if (choices.length === 0) {
    return {
      title,
      groups: [
        [
          {
            id: 'none',
            icon: Download,
            label: 'Nothing on disk to download yet',
            onPress: () => undefined,
          },
        ],
      ],
    };
  }
  return {
    title,
    groups: [
      choices.map((c, i) => ({
        id: `choice-${i}`,
        icon: Download,
        label: c.label,
        hint: c.hint,
        onPress: () => onPick(c),
      })),
    ],
  };
}
