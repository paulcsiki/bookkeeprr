import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View, type GestureResponderEvent } from 'react-native';
import { BellOff, Check, ChevronDown, ChevronRight, Download } from 'lucide-react-native';
import { Segmented, toast } from '@/components/kit';
import type { SeriesAcquisition, SeriesChapter, SeriesDetail } from '@/api/schemas';
import { useSetChapterRead } from '@/api/hooks/useSeriesDetail';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { TRANSPARENT } from '@/theme/color';
import {
  chapterGroups,
  chapterLiveState,
  liveCaption,
  livePct,
  monitoringOf,
  type AcquiredUnit,
  type ChapterFilter,
} from './model';
import { AcquisitionSlots } from './AcquisitionSlots';
import {
  ImportedBadge,
  ImportingBadge,
  Panel,
  SolidBadge,
  StateDot,
  UnitBar,
  useImportedFlash,
} from './parts';

/**
 * Chapters tab (mock `ChaptersTab`): All / Unread / Not on disk, chapters
 * grouped by volume (collapsible) with Read (on disk) or a dashed "Not on
 * disk" (search that chapter) and a read toggle per row.
 */
export function ChaptersTab({
  s,
  admin,
  chapters,
  acquisition,
  onOpenActivity,
  loading,
  error,
  onRetry,
  onRead,
  onFind,
  onChapterActions,
}: {
  s: SeriesDetail;
  admin: boolean;
  chapters: readonly AcquiredUnit<SeriesChapter>[];
  acquisition?: SeriesAcquisition | undefined;
  onOpenActivity?: (() => void) | undefined;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  onRead: (c: SeriesChapter) => void;
  onFind: (c: SeriesChapter) => void;
  /** Admin: long-press an owned chapter for its actions (Read, Move file). */
  onChapterActions?: ((c: SeriesChapter, e?: GestureResponderEvent) => void) | undefined;
}) {
  const t = useTokens();
  const [f, setF] = useState<ChapterFilter>('all');
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  // Optimistic read flags so the toggle answers at once.
  const [readOverride, setReadOverride] = useState<Map<number, boolean>>(new Map());
  const setRead = useSetChapterRead(s.id);
  const groups = useMemo(
    () => chapterGroups(chapters, f, s.contentType, readOverride),
    [chapters, f, s.contentType, readOverride],
  );
  const isRead = (c: SeriesChapter): boolean => readOverride.get(c.id) ?? c.read;
  const owned = chapters.filter((c) => chapterLiveState(c) === 'owned').length;
  const flashing = useImportedFlash(
    chapters.map((c) => ({ id: c.id, state: chapterLiveState(c) })),
  );
  const nRead = chapters.filter(isRead).length;

  const toggle = (c: SeriesChapter) => {
    const next = !isRead(c);
    setReadOverride((m) => new Map(m).set(c.id, next));
    setRead.mutate(
      { chapterId: c.id, read: next },
      {
        onError: () => {
          setReadOverride((m) => {
            const copy = new Map(m);
            copy.delete(c.id);
            return copy;
          });
          toast({ message: 'Couldn’t save the read mark', tone: 'err' });
        },
      },
    );
  };

  return (
    <View testID="series-tab-chapters" style={{ paddingHorizontal: 20, paddingTop: 16 }}>
      <AcquisitionSlots
        acquisition={acquisition}
        kind="chapter"
        seriesId={s.id}
        monitoring={monitoringOf(s)}
        hasNotOnDisk={chapters.some((c) => chapterLiveState(c) !== 'owned')}
        one="chapter"
        many="chapters"
        admin={admin}
        onOpenActivity={onOpenActivity}
      />
      <Segmented
        size="sm"
        label="Show"
        value={f}
        onChange={setF}
        testID="chapters-filter"
        options={[
          { value: 'all', label: 'All' },
          { value: 'unread', label: 'Unread' },
          { value: 'missing', label: 'Not on disk' },
        ]}
      />
      <Text
        testID="chapters-summary"
        style={{
          marginTop: 12,
          fontFamily: fonts.mono.regular,
          fontSize: 11.5,
          color: t.textMuted,
        }}
      >
        {`${chapters.length} synced of ${s.totalChapters ?? chapters.length} known · ${owned} on disk · ${nRead} read`}
      </Text>
      {loading ? (
        <View style={{ paddingVertical: 40, alignItems: 'center' }}>
          <ActivityIndicator color={t.textMuted} />
        </View>
      ) : error ? (
        <View style={{ paddingVertical: 32, alignItems: 'center', gap: 10 }}>
          <Text style={{ fontFamily: fonts.sans.regular, fontSize: 14, color: t.textMuted }}>
            Couldn’t load the chapters.
          </Text>
          <Pressable accessibilityRole="button" onPress={onRetry}>
            <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14, color: t.primary }}>
              Try again
            </Text>
          </Pressable>
        </View>
      ) : groups.length === 0 ? (
        <Text
          style={{
            paddingVertical: 40,
            textAlign: 'center',
            fontFamily: fonts.sans.regular,
            fontSize: 14,
            color: t.textMuted,
          }}
        >
          {chapters.length === 0 ? 'No chapters synced yet.' : 'No chapters match this filter.'}
        </Text>
      ) : (
        groups.map((g) => {
          const done = g.items.filter(isRead).length;
          const isClosed = closed[g.key] === true;
          return (
            <Panel key={g.key} testID={`chapter-group-${g.key}`} style={{ marginTop: 12 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: !isClosed }}
                onPress={() => setClosed({ ...closed, [g.key]: !isClosed })}
                style={{
                  minHeight: 48,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  paddingHorizontal: 14,
                  backgroundColor: t.elevated,
                }}
              >
                {isClosed ? (
                  <ChevronRight size={16} color={t.textMuted} />
                ) : (
                  <ChevronDown size={16} color={t.textMuted} />
                )}
                <Text
                  style={{
                    flex: 1,
                    fontFamily: fonts.sans.semibold,
                    fontSize: 14.5,
                    color: t.text,
                  }}
                >
                  {g.label}
                </Text>
                <Text
                  style={{ fontFamily: fonts.mono.regular, fontSize: 11.5, color: t.textMuted }}
                >
                  {done}/{g.items.length} read
                </Text>
              </Pressable>
              {!isClosed
                ? g.items.map((c) => {
                    const read = isRead(c);
                    const st = chapterLiveState(c);
                    const caption = liveCaption(st, c);
                    const actions =
                      onChapterActions && st === 'owned' && c.present && c.fileId != null
                        ? (e?: GestureResponderEvent) => onChapterActions(c, e)
                        : undefined;
                    return (
                      <Pressable
                        key={c.id}
                        testID={`chapter-${c.id}`}
                        onLongPress={actions}
                        disabled={!actions}
                        // Not one accessibility element: the Read / toggle buttons stay reachable.
                        accessible={false}
                        style={{
                          minHeight: 56,
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 12,
                          paddingLeft: 14,
                          paddingRight: 6,
                          borderTopWidth: 1,
                          borderTopColor: t.border,
                        }}
                      >
                        <Text
                          style={{
                            width: 52,
                            fontFamily: fonts.mono.medium,
                            fontSize: 13,
                            color: t.text,
                          }}
                        >
                          Ch. {c.number}
                        </Text>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text
                            numberOfLines={1}
                            style={{ fontFamily: fonts.sans.regular, fontSize: 14, color: t.text }}
                          >
                            {c.title}
                          </Text>
                          {c.released ? (
                            <Text
                              style={{
                                fontFamily: fonts.mono.regular,
                                fontSize: 11,
                                color: t.textMuted,
                              }}
                            >
                              {c.released}
                            </Text>
                          ) : null}
                        </View>
                        <View
                          testID={`chapter-row-${c.id}`}
                          accessibilityLabel={`Chapter ${c.number}, ${caption}`}
                          style={{
                            minHeight: 36,
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'flex-end',
                            gap: 6,
                          }}
                        >
                          {st === 'downloading' ? (
                            <SolidBadge bg={t.info} fg={t.statusFg} icon={Download}>
                              {livePct(c) != null ? `${livePct(c)}%` : 'Downloading'}
                            </SolidBadge>
                          ) : st === 'importing' ? (
                            <ImportingBadge />
                          ) : st === 'searching' ? (
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                              <StateDot testID={`unit-dot-${c.id}`} color={t.warn} />
                              <Text numberOfLines={1} style={statusText(t.textMuted)}>
                                {caption}
                              </Text>
                            </View>
                          ) : st === 'queued' || st === 'upcoming' ? (
                            <Text numberOfLines={1} style={statusText(t.textMuted)}>
                              {caption}
                            </Text>
                          ) : st === 'unmonitored' ? (
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                              <View testID={`unit-bell-off-${c.id}`}>
                                <BellOff size={12} color={t.textMuted} strokeWidth={2} />
                              </View>
                              <Text numberOfLines={1} style={statusText(t.textMuted)}>
                                {caption}
                              </Text>
                            </View>
                          ) : null}
                          {st === 'owned' && flashing.has(c.id) ? <ImportedBadge /> : null}
                          {st === 'owned' && c.present && c.fileId != null ? (
                            <Pressable
                              testID={`chapter-read-${c.id}`}
                              accessibilityRole="button"
                              accessibilityLabel={`Read chapter ${c.number}`}
                              onPress={() => onRead(c)}
                              onLongPress={actions}
                              accessibilityActions={
                                actions ? [{ name: 'longpress', label: 'More actions' }] : undefined
                              }
                              onAccessibilityAction={actions ? () => actions() : undefined}
                              style={{
                                height: 36,
                                justifyContent: 'center',
                                paddingHorizontal: 12,
                                borderRadius: 10,
                                borderWidth: 1,
                                borderColor: t.border,
                                backgroundColor: t.elevated,
                              }}
                            >
                              <Text
                                style={{
                                  fontFamily: fonts.sans.medium,
                                  fontSize: 13,
                                  color: t.text,
                                }}
                              >
                                Read
                              </Text>
                            </Pressable>
                          ) : st === 'missing' ? (
                            <Pressable
                              testID={`chapter-find-${c.id}`}
                              accessibilityRole="button"
                              accessibilityLabel={`Chapter ${c.number} is not on disk. Search releases`}
                              onPress={() => onFind(c)}
                              style={{
                                height: 36,
                                justifyContent: 'center',
                                paddingHorizontal: 10,
                                borderRadius: 10,
                                borderWidth: 1,
                                borderStyle: 'dashed',
                                borderColor: t.border,
                              }}
                            >
                              <Text numberOfLines={1} style={statusText(t.textMuted)}>
                                Not on disk
                              </Text>
                            </Pressable>
                          ) : null}
                        </View>
                        <Pressable
                          testID={`chapter-toggle-${c.id}`}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: read }}
                          accessibilityLabel={`Mark chapter ${c.number} ${read ? 'unread' : 'read'}`}
                          onPress={() => toggle(c)}
                          style={{
                            width: 44,
                            height: 44,
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <View
                            style={{
                              width: 24,
                              height: 24,
                              borderRadius: 12,
                              borderWidth: 2,
                              borderColor: read ? t.ok : t.input,
                              backgroundColor: read ? t.ok : TRANSPARENT,
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            {read ? <Check size={14} color={t.statusFg} strokeWidth={3.5} /> : null}
                          </View>
                        </Pressable>
                        {st === 'downloading' ? <UnitBar id={c.id} pct={livePct(c)} /> : null}
                        {st === 'importing' ? <UnitBar id={c.id} pct={null} /> : null}
                      </Pressable>
                    );
                  })
                : null}
            </Panel>
          );
        })
      )}
    </View>
  );
}

const statusText = (color: string) => ({
  flexShrink: 1,
  paddingHorizontal: 4,
  fontFamily: fonts.sans.regular,
  fontSize: 12,
  color,
});
