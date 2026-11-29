import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Share, Text, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { Pause, Play, WrapText } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { useBottomClearance } from '@/components/kit';
import { useLogTail, useLogPageFetcher } from '@/api/hooks';
import { FilterInput } from '@/features/settings/server/FilterInput';
import {
  LEVEL_BUCKETS,
  LogLine,
  bucketOf,
  levelOf,
  logLineText,
  type LevelBucket,
} from './LogLine';

const LEVEL_DOT: Record<LevelBucket, 'err' | 'warn' | 'text' | 'textMuted'> = {
  ERR: 'err',
  WARN: 'warn',
  INFO: 'text',
  DBG: 'textMuted',
};

/** Lines to share: what the filters leave visible, as plain text. */
export function visibleText(lines: string[]): string {
  return lines.map(logLineText).join('\n');
}

/**
 * The log panel (design `Logs`): level toggles with counts, a line filter, a
 * wrap switch and Live / Paused above a fixed full-height panel of lines, with
 * "Load earlier" at the top and "Watching for new lines" at the bottom. The
 * live tail is always the newest page; older pages are fetched separately so
 * Live keeps following the end after paging back. Paging back pauses Live, as
 * it would otherwise jump away from what you are reading. testIDs:
 * `log-viewer`, `log-level-${bucket}`, `log-filter`, `log-wrap`,
 * `log-live-toggle`, `log-load-earlier`, `log-share`.
 */
export function LogTailViewer({
  name,
  onShareRef,
}: {
  name: string;
  /** Receives a function that shares the visible lines (the page's bar action). */
  onShareRef?: ((share: () => void) => void) | undefined;
}) {
  const t = useTokens();
  const qc = useQueryClient();
  const listRef = useRef<FlatList<string>>(null);
  const bottom = useBottomClearance(24);
  const [live, setLive] = useState(true);
  const [wrap, setWrap] = useState(false);
  const [query, setQuery] = useState('');
  const [on, setOn] = useState<Record<LevelBucket, boolean>>({
    ERR: true,
    WARN: true,
    INFO: true,
    DBG: true,
  });

  const tail = useLogTail(name, { live });
  const fetchOlder = useLogPageFetcher(qc);

  // Older pages, accumulated separately so they never touch the tail's key.
  // Stored oldest-first so concatenation preserves server order. `cursor` is
  // the `before` value that produced each page (used to dedup).
  const [olderPages, setOlderPages] = useState<Array<{ cursor: number; lines: string[] }>>([]);
  // The `before` cursor to fetch the NEXT (still older) page from.
  const [oldestBefore, setOldestBefore] = useState<number | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);

  // Reset all paging state when switching files.
  useEffect(() => {
    setOlderPages([]);
    setOldestBefore(null);
    setLoadingOlder(false);
    setQuery('');
  }, [name]);

  const olderLines = useMemo(() => olderPages.flatMap((p) => p.lines), [olderPages]);
  const tailLines = useMemo(() => tail.data?.lines ?? [], [tail.data]);
  const allLines = useMemo(() => [...olderLines, ...tailLines], [olderLines, tailLines]);

  const counts = useMemo(() => {
    const c: Record<LevelBucket, number> = { ERR: 0, WARN: 0, INFO: 0, DBG: 0 };
    for (const l of allLines) {
      const lv = levelOf(l);
      if (lv !== null) c[bucketOf(lv)] += 1;
    }
    return c;
  }, [allLines]);

  const needle = query.trim().toLowerCase();
  const visible = useMemo(
    () =>
      allLines.filter((l) => {
        const lv = levelOf(l);
        if (lv !== null && !on[bucketOf(lv)]) return false;
        return needle === '' || logLineText(l).toLowerCase().includes(needle);
      }),
    [allLines, on, needle],
  );

  useEffect(() => {
    onShareRef?.(() => {
      void Share.share({ title: name, message: visibleText(visible) });
    });
  }, [onShareRef, name, visible]);

  // Turning Live on fetches at once instead of waiting a full interval.
  const refetchTail = tail.refetch;
  useEffect(() => {
    if (live) void refetchTail();
  }, [live]);

  // "Load earlier" is offered while there is a known older cursor. Before any
  // paging, that cursor is the tail's nextBefore; afterwards, the oldest page's
  // own nextBefore (tracked in `oldestBefore`).
  const tailHasMore = tail.data?.hasMore ?? false;
  const tailNextBefore = tail.data?.nextBefore ?? 0;
  const hasMore = oldestBefore != null ? oldestBefore > 0 : tailHasMore;
  const atStart = !hasMore && olderPages.length > 0;

  async function loadEarlier() {
    if (loadingOlder) return;
    const cursor = oldestBefore ?? tailNextBefore;
    if (olderPages.some((p) => p.cursor === cursor)) return;
    setLive(false);
    setLoadingOlder(true);
    try {
      const page = await fetchOlder(name, cursor);
      setOlderPages((prev) =>
        prev.some((p) => p.cursor === cursor)
          ? prev
          : // Smaller cursor = older page -> ascending keeps oldest first.
            [...prev, { cursor, lines: page.lines }].sort((a, b) => a.cursor - b.cursor),
      );
      // More pages remain only if the server says so.
      setOldestBefore(page.hasMore ? page.nextBefore : 0);
    } finally {
      setLoadingOlder(false);
    }
  }

  const header = hasMore ? (
    <Pressable
      testID="log-load-earlier"
      accessibilityRole="button"
      disabled={loadingOlder}
      onPress={() => void loadEarlier()}
      style={{
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'center',
        gap: 8,
        paddingVertical: 10,
        borderBottomWidth: 1,
        borderBottomColor: t.border,
      }}
    >
      {loadingOlder ? <ActivityIndicator size="small" color={t.textMuted} /> : null}
      <Text
        style={{
          fontFamily: fonts.sans.medium,
          fontSize: 13,
          color: loadingOlder ? t.textMuted : t.primary,
        }}
      >
        {loadingOlder ? 'Loading...' : 'Load earlier'}
      </Text>
    </Pressable>
  ) : atStart ? (
    <Text
      testID="log-start"
      style={[
        text.monoSm,
        {
          paddingVertical: 10,
          textAlign: 'center',
          color: t.textMuted,
          borderBottomWidth: 1,
          borderBottomColor: t.border,
        },
      ]}
    >{`Start of ${name}`}</Text>
  ) : null;

  return (
    <View testID="log-viewer" style={{ flex: 1, paddingBottom: bottom }}>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {LEVEL_BUCKETS.map((lvl) => (
          <Pressable
            key={lvl}
            testID={`log-level-${lvl}`}
            accessibilityRole="button"
            accessibilityState={{ selected: on[lvl] }}
            onPress={() => setOn((cur) => ({ ...cur, [lvl]: !cur[lvl] }))}
            style={{
              flex: 1,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              height: 36,
              borderRadius: 999,
              borderWidth: 1,
              borderColor: on[lvl] ? t.elevated2 : t.border,
              backgroundColor: on[lvl] ? t.elevated2 : t.bg,
              opacity: on[lvl] ? 1 : 0.6,
            }}
          >
            <View
              style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: t[LEVEL_DOT[lvl]] }}
            />
            <Text
              style={{
                fontFamily: fonts.mono.medium,
                fontSize: 11.5,
                color: on[lvl] ? t.text : t.textMuted,
              }}
            >
              {lvl}
            </Text>
            <Text style={{ fontFamily: fonts.mono.regular, fontSize: 11.5, color: t.textMuted }}>
              {counts[lvl]}
            </Text>
          </Pressable>
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <FilterInput
            testID="log-filter"
            value={query}
            onChangeText={setQuery}
            placeholder="Filter lines"
          />
        </View>
        <Pressable
          testID="log-wrap"
          accessibilityRole="button"
          accessibilityLabel="Wrap lines"
          accessibilityState={{ selected: wrap }}
          onPress={() => setWrap((w) => !w)}
          style={{
            width: 44,
            height: 44,
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: 12,
            borderWidth: 1,
            borderColor: wrap ? t.primary : t.border,
          }}
        >
          <WrapText size={16} color={wrap ? t.primary : t.text} />
        </Pressable>
        <Pressable
          testID="log-live-toggle"
          accessibilityRole="button"
          accessibilityState={{ selected: live }}
          onPress={() => setLive((l) => !l)}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            height: 44,
            paddingHorizontal: 12,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: live ? t.primary : t.border,
            backgroundColor: live ? t.primary : t.bg,
          }}
        >
          {live ? <Pause size={16} color={t.primaryFg} /> : <Play size={16} color={t.text} />}
          <Text
            style={{
              fontFamily: fonts.sans.semibold,
              fontSize: 13.5,
              color: live ? t.primaryFg : t.text,
            }}
          >
            {live ? 'Live' : 'Paused'}
          </Text>
        </Pressable>
      </View>
      <View
        style={{
          flex: 1,
          minHeight: 220,
          marginTop: 12,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: t.border,
          backgroundColor: t.sunken,
          overflow: 'hidden',
        }}
      >
        {tail.isLoading && allLines.length === 0 ? (
          <Text style={[text.bodySm, { color: t.textMuted, padding: 24, textAlign: 'center' }]}>
            Loading…
          </Text>
        ) : (
          <FlatList
            ref={listRef}
            testID="log-list"
            data={visible}
            keyExtractor={(l, i) => `${i}-${l.slice(0, 24)}`}
            renderItem={({ item }) => <LogLine line={item} wrap={wrap} />}
            ListHeaderComponent={header}
            ListEmptyComponent={
              <Text style={[text.bodySm, { color: t.textMuted, padding: 24, textAlign: 'center' }]}>
                {allLines.length === 0 ? 'This file has no lines yet.' : 'No lines match.'}
              </Text>
            }
            contentContainerStyle={{ paddingVertical: 6 }}
            onContentSizeChange={() => {
              if (live) listRef.current?.scrollToEnd({ animated: false });
            }}
            initialNumToRender={40}
            windowSize={9}
            keyboardShouldPersistTaps="handled"
          />
        )}
        {live ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              paddingHorizontal: 12,
              paddingVertical: 8,
              borderTopWidth: 1,
              borderTopColor: t.border,
            }}
          >
            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: t.ok }} />
            <Text style={[text.rowSub, { color: t.textMuted }]}>Watching for new lines</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}
