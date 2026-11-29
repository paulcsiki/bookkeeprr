import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import {
  Bell,
  BellOff,
  BookOpen,
  Download,
  FolderInput,
  FolderOpen,
  Headphones,
  Library,
  Trash2,
} from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { ActionList, Cover, Sheet, useDeviceNoun, type MenuItem } from '@/components/kit';
import { useSeries } from '@/api/hooks';
import { useSeriesChapters } from '@/api/hooks/useSeriesDetail';
import { useAuth } from '@/auth/AuthContext';
import { resolveAssetUri } from '@/api/asset';
import type { SeriesChapter, SeriesSummary, Volume } from '@/api/schemas';
import type { LibraryStackParamList } from '@/navigation/types';
import { countLine, readVerb } from './libraryModel';
import { pickReadUnit, volumeReaderParams } from './volumeReader';
import { ownedChapterFiles } from './seriesMeta';

type ReaderParams = LibraryStackParamList['Reader'];

/**
 * What Read opens (see `pickReadUnit`), as reader params: an unfinished owned
 * volume, else a manga / comic's next unread chapter file; ebooks and
 * audiobooks only ever open volumes.
 */
export function pickReadTarget(
  contentType: SeriesSummary['contentType'],
  volumes: Volume[],
  chapters?: readonly SeriesChapter[],
): ReaderParams | null {
  const unit = pickReadUnit(contentType, volumes, chapters);
  if (!unit) return null;
  if (unit.kind === 'volume') return volumeReaderParams(contentType, unit.volume);
  return unit.chapter.fileId != null ? { fileId: String(unit.chapter.fileId) } : null;
}

/** Whether a series' read action may need its chapters (it has chapter files). */
export function needsChapters(series: SeriesSummary | null): boolean {
  return !!series && ownedChapterFiles(series) > 0;
}

/** Reader params for a series' read action; undefined while the detail loads. */
export function useReadTarget(series: SeriesSummary | null): ReaderParams | null | undefined {
  const q = useSeries(series?.id);
  const withChapters = needsChapters(series);
  const chaptersQ = useSeriesChapters(series?.id ?? 0, withChapters);
  if (!series) return null;
  if (!q.data) return q.isError ? null : undefined;
  // Still loading the chapters: wait. Paused (offline) never settles, so fall
  // back to the volumes on disk rather than leaving Read unavailable.
  const chaptersPaused = chaptersQ.fetchStatus === 'paused';
  if (withChapters && !chaptersQ.data && !chaptersQ.isError && !chaptersPaused) return undefined;
  return pickReadTarget(series.contentType, q.data.volumesList, chaptersQ.data);
}

export interface SeriesActionHandlers {
  onRead: (params: ReaderParams) => void;
  onOpen: () => void;
  onMove: () => void;
  onToggleMonitor: () => void;
  onDownload: () => void;
  onRemoveFromPhone: () => void;
  /**
   * Convert to collection: set by the caller only for a standalone ebook or
   * audiobook (in no collection); admins only.
   */
  onConvert?: (() => void) | undefined;
}

/**
 * Action items shared by the iOS sheet and the Android selection overflow.
 * Move to group and monitoring change the series (an admin-only PATCH), and
 * Convert to collection is an admin write too, so members only get the read /
 * open / phone actions.
 */
export function seriesActionItems(
  s: SeriesSummary,
  read: ReaderParams | null | undefined,
  onPhone: boolean,
  h: SeriesActionHandlers,
  admin: boolean,
  device = 'this phone',
): { primary: MenuItem[]; secondary: MenuItem[] } {
  const primary: MenuItem[] = [];
  if (read) {
    primary.push({
      icon: s.contentType === 'audio' ? Headphones : BookOpen,
      label: readVerb(s.contentType, s.readState),
      id: 'read',
      onPress: () => h.onRead(read),
    });
  }
  primary.push({ icon: FolderOpen, label: 'Open series', id: 'open', onPress: h.onOpen });
  const secondary: MenuItem[] = [
    ...(admin
      ? [
          { icon: FolderInput, label: 'Move to group', id: 'move', onPress: h.onMove },
          {
            icon: s.monitored ? BellOff : Bell,
            label: s.monitored ? 'Stop monitoring' : 'Monitor new releases',
            id: 'monitor',
            onPress: h.onToggleMonitor,
          },
          ...(h.onConvert
            ? [
                {
                  icon: Library,
                  label: 'Convert to collection',
                  id: 'convert',
                  onPress: h.onConvert,
                },
              ]
            : []),
        ]
      : []),
    onPhone
      ? {
          icon: Trash2,
          label: `Remove from ${device}`,
          id: 'remove-phone',
          onPress: h.onRemoveFromPhone,
        }
      : { icon: Download, label: `Download to ${device}`, id: 'download', onPress: h.onDownload },
  ];
  return { primary, secondary };
}

/**
 * iOS long-press menu for a series (mock `SeriesActions`): a header with the
 * cover, title, count line and group, then Read / Open series and Move /
 * Monitor / Download-or-Remove. testIDs `series-action-*`.
 */
export function SeriesActionsSheet({
  series: target,
  visible,
  onClose,
  groupLabel,
  onPhone,
  handlers,
  admin,
}: {
  series: SeriesSummary | null;
  visible: boolean;
  onClose: () => void;
  groupLabel: string;
  onPhone: boolean;
  handlers: SeriesActionHandlers;
  /** Admins also get Move to group and monitoring. */
  admin: boolean;
}) {
  const t = useTokens();
  const device = useDeviceNoun();
  const { state } = useAuth();
  const serverUrl = state.status === 'authenticated' ? state.creds.serverUrl : '';
  const [last, setLast] = useState<SeriesSummary | null>(target);
  useEffect(() => {
    if (target) setLast(target);
  }, [target]);
  const s = target ?? last;
  const read = useReadTarget(visible ? s : null);
  if (!s) return null;
  const { primary, secondary } = seriesActionItems(s, read, onPhone, handlers, admin, device);
  return (
    <Sheet open={visible} onClose={onClose} label="Series actions" testID="series-actions-sheet">
      <View style={{ paddingHorizontal: 20, paddingBottom: 8, gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 6 }}>
          <View style={{ width: 44 }}>
            <Cover
              uri={resolveAssetUri(serverUrl, s.coverUrl)}
              type={s.contentType}
              title={s.title}
              size="sm"
              radius={6}
            />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text
              numberOfLines={1}
              accessibilityRole="header"
              style={{ fontFamily: fonts.sans.semibold, fontSize: 16, color: t.text }}
            >
              {s.title}
            </Text>
            <Text
              numberOfLines={1}
              style={{ fontFamily: fonts.mono.regular, fontSize: 12, color: t.textMuted }}
            >
              {`${countLine(s)} · ${groupLabel}`}
            </Text>
          </View>
        </View>
        <ActionList testID="series-action" items={primary} />
        <ActionList testID="series-action" items={secondary} />
      </View>
    </Sheet>
  );
}
