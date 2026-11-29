import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RouteProp } from '@react-navigation/native';
import { useQueries } from '@tanstack/react-query';
import { BookOpen, CloudOff, Play, Plus, RefreshCw } from 'lucide-react-native';
import {
  BarIconButton,
  Cover,
  EmptyState,
  PushBar,
  Section,
  AdaptiveSheet,
  Skeleton,
  TypePill,
  toast,
  useBottomClearance,
} from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { hueFromString } from '@/theme/color';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';
import { SeriesDetail } from '@/api/schemas';
import type { BookSeriesEntry } from '@/api/schemas/book-series';
import {
  useBookSeries,
  useRefreshBookSeries,
  useRemoveFromBookSeries,
} from '@/api/hooks/useBookSeries';
import { useContinueReading } from '@/api/hooks/useContinueReading';
import { useLayout } from '@/responsive/useLayout';
import { fluidColumns } from '@/features/library/tablet/model';
import { DETAIL_HERO_MAX_WIDTH } from '@/responsive/breakpoints';
import { useIsAdmin, SolidBadge } from '@/features/series/parts';
import { readerParamsFor, sortedVolumes, volumeState } from '@/features/series/model';
import type { LibraryStackParamList } from '@/navigation/types';
import { useOpenSearch } from '@/navigation/shellActions';
import { useCollectionAdmin } from '@/features/collections/CollectionActions';
import { bookNoun } from '@/features/collections/model';
import { useOnlineGate } from '@/features/system/online';

type Nav = NativeStackNavigationProp<LibraryStackParamList>;

/** A book in reading order and what we know about it locally. */
type BookView = BookSeriesEntry & {
  /** in library + files on disk / in library, nothing on disk / not in library */
  state: 'disk' | 'library' | 'absent';
  read: boolean;
  pct: number | null;
  detail: SeriesDetail | null;
};

function byPosition(a: BookSeriesEntry, b: BookSeriesEntry): number {
  if (a.position === null && b.position === null) return 0;
  if (a.position === null) return 1;
  if (b.position === null) return -1;
  return a.position - b.position;
}

/**
 * Collection (book series) screen, per the approved series-detail design:
 * stacked covers, "X of N on disk", Continue / Start book N, and the books in
 * reading order in three states (on disk, in your library, not in your
 * library). Long-press a book in your library to remove it from the
 * collection.
 */
export default function BookSeriesDetail() {
  const route = useRoute<RouteProp<LibraryStackParamList, 'BookSeriesDetail'>>();
  const id = Number(route.params.bookSeriesId);
  const navigation = useNavigation<Nav>();
  const openSearch = useOpenSearch();
  const t = useTokens();
  // iOS: scroll the last row clear of the floating glass tab bar.
  const bottomClearance = useBottomClearance(48);
  const bottomClearance96 = useBottomClearance(96);
  const { isTablet, twoPane } = useLayout();
  const [gridW, setGridW] = useState(0);
  const admin = useIsAdmin();
  const { state, signOut } = useAuth();
  const q = useBookSeries(id);
  const refresh = useRefreshBookSeries();
  const { gate } = useOnlineGate();
  const { data: continueData } = useContinueReading();
  const [removeBook, setRemoveBook] = useState<BookSeriesEntry | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const adminUi = useCollectionAdmin(admin ? q.data : undefined);

  // Each member series' detail (shared cache with the series screen) tells us
  // whether it has files on disk and how far it has been read.
  const memberIds = (q.data?.books ?? []).flatMap((b) => (b.seriesId != null ? [b.seriesId] : []));
  const members = useQueries({
    queries: memberIds.map((sid) => ({
      enabled: state.status === 'authenticated',
      queryKey: ['series', sid],
      queryFn: async () => {
        if (state.status !== 'authenticated') throw new Error('unauthenticated');
        const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
        return SeriesDetail.parse(await client.get(`/api/series/${sid}`));
      },
    })),
  });

  const back = () => navigation.goBack();

  if (q.isLoading) {
    return (
      <View testID="book-series-detail-screen" style={{ flex: 1, backgroundColor: t.bg }}>
        <PushBar backLabel="Library" onBack={back} title="" scrolled={false} />
        <View style={{ paddingHorizontal: 20, paddingTop: 8, flexDirection: 'row', gap: 16 }}>
          <Skeleton width={118} height={150} />
          <View style={{ flex: 1, justifyContent: 'flex-end', gap: 8 }}>
            <Skeleton width={120} height={12} />
            <Skeleton height={24} />
          </View>
        </View>
      </View>
    );
  }

  if (!q.data) {
    return (
      <View testID="book-series-detail-screen" style={{ flex: 1, backgroundColor: t.bg }}>
        <PushBar backLabel="Library" onBack={back} title="" scrolled={false} />
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <EmptyState
            layout="screen"
            variant="err"
            icon={CloudOff}
            title="Couldn’t load this collection"
            body="We couldn’t reach the server. Check your connection and try again."
            actionLabel="Try again"
            onAction={() => void q.refetch()}
          />
        </View>
      </View>
    );
  }

  const bs = q.data;
  const detailById = new Map<number, SeriesDetail>();
  members.forEach((m, i) => {
    const sid = memberIds[i];
    if (m.data && sid != null) detailById.set(sid, m.data);
  });
  const progress = continueData?.items ?? [];
  const books: BookView[] = [...bs.books].sort(byPosition).map((b) => {
    const d = b.seriesId != null ? (detailById.get(b.seriesId) ?? null) : null;
    const onDisk = d ? d.downloaded > 0 || (d.files?.count ?? 0) > 0 : b.owned;
    const p = progress.find(
      (i) => b.seriesId != null && i.seriesId === b.seriesId && !i.finished && i.position > 0,
    );
    return {
      ...b,
      state: b.seriesId == null ? 'absent' : onDisk ? 'disk' : 'library',
      read:
        d != null &&
        d.volumesList.length > 0 &&
        d.volumesList.every((v) => volumeState(v) !== 'owned' || v.read === 'finished') &&
        d.volumesList.some((v) => v.read === 'finished'),
      pct: p ? Math.round(p.position * 100) : null,
      detail: d,
    };
  });
  const total = Math.max(bs.totalBooks ?? 0, books.length);
  const onDisk = books.filter((b) => b.state === 'disk').length;
  const inProgress = books.filter((b) => b.pct != null).length;
  const covers = [
    bs.coverUrl ?? books.find((b) => b.coverUrl)?.coverUrl ?? null,
    ...books.filter((b) => b.coverUrl).map((b) => b.coverUrl),
  ].slice(0, 3);

  // Continue the book in progress, else start the first unread book on disk.
  const reading = books.find((b) => b.pct != null);
  const next = reading ?? books.find((b) => b.state === 'disk' && !b.read);
  const nextIndex = next ? books.indexOf(next) + 1 : 0;
  const openNext = () => {
    if (!next?.seriesId) return;
    // Cover / title / type let the reader's loading screen show the blurred cover.
    const meta = {
      coverUrl: next.coverUrl ?? null,
      title: next.title,
      contentType: next.detail?.contentType,
    };
    const p = progress.find((i) => i.seriesId === next.seriesId && !i.finished);
    if (p) {
      const k = p.readableKey;
      navigation.navigate(
        'Reader',
        k.startsWith('audio:vol:')
          ? { volumeId: k.slice('audio:vol:'.length), ...meta }
          : { fileId: k.slice('page:file:'.length), ...meta },
      );
      return;
    }
    const d = next.detail;
    const first = d
      ? sortedVolumes(d.volumesList).find((v) => readerParamsFor(d.contentType, v) != null)
      : undefined;
    if (d && first)
      navigation.navigate('Reader', { ...readerParamsFor(d.contentType, first)!, ...meta });
    else navigation.navigate('SeriesOverview', { seriesId: String(next.seriesId) });
  };

  const onPullRefresh = () => {
    setRefreshing(true);
    q.refetch().finally(() => setRefreshing(false));
  };

  // Tablet: a fluid books grid (tiles at least 130 wide, 16 apart) from the measured pane.
  const gridCols = fluidColumns(gridW, 130, 16);
  const tileW =
    twoPane && gridW > 0 ? Math.floor((gridW - 16 * (gridCols - 1)) / gridCols) : undefined;
  const audio = bs.contentType === 'audiobook';
  const type = audio ? 'audio' : 'ebook';
  const eyebrow = `Collection · ${total} ${bookNoun(bs.contentType, total)}`;
  // A missing book opens Discover search for it. An admin's add joins this
  // collection directly (the server's `bookSeriesId`, admin only); anyone
  // else's add relies on collection detection matching it here.
  const findMissing = (title: string) => {
    if (admin) {
      openSearch({
        scope: 'discover',
        type,
        q: title,
        collection: { id: bs.id, name: bs.name, contentType: type },
      });
      toast({ message: `${audio ? 'Audiobooks' : 'Books'} you add there join ${bs.name}.` });
      return;
    }
    openSearch({ scope: 'discover', type, q: title });
    toast({ message: `Once it’s added and matched, it joins ${bs.name}.` });
  };

  return (
    <View testID="book-series-detail-screen" style={{ flex: 1, backgroundColor: t.bg }}>
      <PushBar
        backLabel="Library"
        onBack={back}
        title={bs.name}
        scrolled
        actions={
          admin ? (
            <>
              <BarIconButton
                testID="btn-refresh-series"
                icon={RefreshCw}
                label="Refresh collection"
                onPress={gate(() =>
                  refresh.mutate(
                    { bookSeriesId: id },
                    {
                      onSuccess: () => toast({ message: 'Collection refresh queued' }),
                      onError: () =>
                        toast({ message: 'Couldn’t refresh the collection', tone: 'err' }),
                    },
                  ),
                )}
              />
              {twoPane ? null : adminUi.moreButton('bar')}
            </>
          ) : null
        }
      />
      {twoPane ? (
        // Two panes: the collection's identity beside the books in reading order.
        <View testID="bs-split" style={{ flex: 1, alignItems: 'center' }}>
          <View style={{ flex: 1, flexDirection: 'row', width: '100%', maxWidth: 1180 }}>
            <ScrollView
              testID="bs-identity-scroll"
              style={{ width: 364 }}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{
                paddingHorizontal: 32,
                paddingTop: 8,
                paddingBottom: bottomClearance,
              }}
            >
              <View
                testID="bs-hero"
                style={{
                  paddingHorizontal: twoPane ? 0 : 20,
                  ...(isTablet && !twoPane
                    ? { maxWidth: DETAIL_HERO_MAX_WIDTH * 2, alignSelf: 'flex-start' as const }
                    : {}),
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 16 }}>
                  <View style={{ width: 132, height: 194 }}>
                    {[2, 1, 0].map((i) => (
                      <View
                        key={i}
                        style={{
                          position: 'absolute',
                          left: i * 7,
                          top: 14 - i * 7,
                          width: 118,
                          opacity: 1 - i * 0.25,
                        }}
                      >
                        <Cover
                          uri={covers[i] ?? null}
                          hue={hueFromString(`${bs.name}${i}`)}
                          title={i === 0 ? bs.name : undefined}
                          type={type}
                          radius={12}
                        />
                      </View>
                    ))}
                  </View>
                  <View style={{ flex: 1, minWidth: 0, paddingBottom: 4 }}>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 8,
                        flexWrap: 'wrap',
                      }}
                    >
                      <TypePill type={type} size="xs" />
                      <Text
                        style={{
                          fontFamily: fonts.mono.regular,
                          fontSize: 11,
                          letterSpacing: 1.3,
                          textTransform: 'uppercase',
                          color: t.textMuted,
                        }}
                      >
                        {eyebrow}
                      </Text>
                    </View>
                    <Text
                      accessibilityRole="header"
                      numberOfLines={3}
                      style={{
                        marginTop: 8,
                        fontFamily: fonts.display.semibold,
                        fontSize: 24,
                        lineHeight: 27,
                        letterSpacing: -0.48,
                        color: t.text,
                      }}
                    >
                      {bs.name}
                    </Text>
                  </View>
                </View>
                {bs.description ? (
                  <Text
                    numberOfLines={3}
                    style={{
                      marginTop: 16,
                      fontFamily: fonts.sans.regular,
                      fontSize: 14.5,
                      lineHeight: 22,
                      color: t.text,
                    }}
                  >
                    {bs.description}
                  </Text>
                ) : null}
                <Text
                  testID="bs-ondisk"
                  style={{
                    marginTop: 12,
                    fontFamily: fonts.mono.regular,
                    fontSize: 12,
                    color: t.textMuted,
                  }}
                >
                  {`${onDisk} of ${total} on disk${inProgress > 0 ? ` · ${inProgress} in progress` : ''}`}
                </Text>
                <View
                  style={{
                    marginTop: 8,
                    height: 8,
                    flexDirection: 'row',
                    gap: 2,
                    borderRadius: 4,
                    overflow: 'hidden',
                  }}
                >
                  {Array.from({ length: total }, (_, i) => {
                    const b = books[i];
                    return (
                      <View
                        key={i}
                        style={{
                          flex: 1,
                          backgroundColor: b?.read
                            ? t.primary
                            : b?.state === 'disk'
                              ? t.textMuted
                              : t.elevated2,
                        }}
                      />
                    );
                  })}
                </View>
                {next ? (
                  <Pressable
                    testID="bs-continue"
                    accessibilityRole="button"
                    onPress={openNext}
                    style={({ pressed }) => ({
                      marginTop: 16,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 14,
                      padding: 12,
                      paddingRight: 16,
                      borderRadius: 16,
                      backgroundColor: t.primary,
                      opacity: pressed ? 0.92 : 1,
                    })}
                  >
                    <View
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 12,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: t.scrim,
                      }}
                    >
                      <BookOpen size={20} color={t.primaryFg} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text
                        style={{
                          fontFamily: fonts.sans.semibold,
                          fontSize: 16,
                          color: t.primaryFg,
                        }}
                      >
                        {`${reading ? 'Continue' : 'Start'} book ${next.position ?? nextIndex}`}
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={{
                          fontFamily: fonts.mono.regular,
                          fontSize: 12,
                          color: t.primaryFg,
                          opacity: 0.85,
                        }}
                      >
                        {[reading?.pct != null ? `${reading.pct}%` : null, next.title]
                          .filter(Boolean)
                          .join(' · ')}
                      </Text>
                    </View>
                    <Play size={20} color={t.primaryFg} fill={t.primaryFg} />
                  </Pressable>
                ) : null}
                {admin ? adminUi.moreButton('pane') : null}
              </View>
            </ScrollView>
            <ScrollView
              testID="bs-books-scroll"
              style={{ flex: 1 }}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: bottomClearance96 }}
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={onPullRefresh}
                  tintColor={t.primary}
                />
              }
            >
              <View style={{ paddingHorizontal: twoPane ? 32 : 20 }}>
                <Section title="Books · in reading order">
                  {books.length === 0 ? (
                    <Text
                      style={{
                        paddingVertical: 32,
                        textAlign: 'center',
                        fontFamily: fonts.sans.regular,
                        fontSize: 14,
                        color: t.textMuted,
                      }}
                    >
                      No books in this collection yet.
                    </Text>
                  ) : (
                    <View
                      onLayout={twoPane ? (e) => setGridW(e.nativeEvent.layout.width) : undefined}
                      style={{
                        flexDirection: 'row',
                        flexWrap: 'wrap',
                        columnGap: twoPane ? 16 : 12,
                        rowGap: 16,
                      }}
                    >
                      {books.map((b, idx) => (
                        <BookTile
                          key={b.externalRef ?? `${b.title}-${idx}`}
                          b={b}
                          type={type}
                          width={tileW}
                          onOpen={() =>
                            b.seriesId != null
                              ? navigation.navigate('SeriesOverview', {
                                  seriesId: String(b.seriesId),
                                })
                              : findMissing(b.title)
                          }
                          onLongPress={
                            admin && b.seriesId != null ? () => setRemoveBook(b) : undefined
                          }
                        />
                      ))}
                    </View>
                  )}
                </Section>
              </View>
            </ScrollView>
          </View>
        </View>
      ) : (
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingTop: 8, paddingBottom: bottomClearance }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onPullRefresh}
              tintColor={t.primary}
            />
          }
        >
          <View
            testID="bs-hero"
            style={{
              paddingHorizontal: twoPane ? 0 : 20,
              ...(isTablet && !twoPane
                ? { maxWidth: DETAIL_HERO_MAX_WIDTH * 2, alignSelf: 'flex-start' as const }
                : {}),
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 16 }}>
              <View style={{ width: 132, height: 194 }}>
                {[2, 1, 0].map((i) => (
                  <View
                    key={i}
                    style={{
                      position: 'absolute',
                      left: i * 7,
                      top: 14 - i * 7,
                      width: 118,
                      opacity: 1 - i * 0.25,
                    }}
                  >
                    <Cover
                      uri={covers[i] ?? null}
                      hue={hueFromString(`${bs.name}${i}`)}
                      title={i === 0 ? bs.name : undefined}
                      type={type}
                      radius={12}
                    />
                  </View>
                ))}
              </View>
              <View style={{ flex: 1, minWidth: 0, paddingBottom: 4 }}>
                <View
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}
                >
                  <TypePill type={type} size="xs" />
                  <Text
                    style={{
                      fontFamily: fonts.mono.regular,
                      fontSize: 11,
                      letterSpacing: 1.3,
                      textTransform: 'uppercase',
                      color: t.textMuted,
                    }}
                  >
                    {eyebrow}
                  </Text>
                </View>
                <Text
                  accessibilityRole="header"
                  numberOfLines={3}
                  style={{
                    marginTop: 8,
                    fontFamily: fonts.display.semibold,
                    fontSize: 24,
                    lineHeight: 27,
                    letterSpacing: -0.48,
                    color: t.text,
                  }}
                >
                  {bs.name}
                </Text>
              </View>
            </View>
            {bs.description ? (
              <Text
                numberOfLines={3}
                style={{
                  marginTop: 16,
                  fontFamily: fonts.sans.regular,
                  fontSize: 14.5,
                  lineHeight: 22,
                  color: t.text,
                }}
              >
                {bs.description}
              </Text>
            ) : null}
            <Text
              testID="bs-ondisk"
              style={{
                marginTop: 12,
                fontFamily: fonts.mono.regular,
                fontSize: 12,
                color: t.textMuted,
              }}
            >
              {`${onDisk} of ${total} on disk${inProgress > 0 ? ` · ${inProgress} in progress` : ''}`}
            </Text>
            <View
              style={{
                marginTop: 8,
                height: 8,
                flexDirection: 'row',
                gap: 2,
                borderRadius: 4,
                overflow: 'hidden',
              }}
            >
              {Array.from({ length: total }, (_, i) => {
                const b = books[i];
                return (
                  <View
                    key={i}
                    style={{
                      flex: 1,
                      backgroundColor: b?.read
                        ? t.primary
                        : b?.state === 'disk'
                          ? t.textMuted
                          : t.elevated2,
                    }}
                  />
                );
              })}
            </View>
            {next ? (
              <Pressable
                testID="bs-continue"
                accessibilityRole="button"
                onPress={openNext}
                style={({ pressed }) => ({
                  marginTop: 16,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 14,
                  padding: 12,
                  paddingRight: 16,
                  borderRadius: 16,
                  backgroundColor: t.primary,
                  opacity: pressed ? 0.92 : 1,
                })}
              >
                <View
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 12,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: t.scrim,
                  }}
                >
                  <BookOpen size={20} color={t.primaryFg} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text
                    style={{ fontFamily: fonts.sans.semibold, fontSize: 16, color: t.primaryFg }}
                  >
                    {`${reading ? 'Continue' : 'Start'} book ${next.position ?? nextIndex}`}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={{
                      fontFamily: fonts.mono.regular,
                      fontSize: 12,
                      color: t.primaryFg,
                      opacity: 0.85,
                    }}
                  >
                    {[reading?.pct != null ? `${reading.pct}%` : null, next.title]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                </View>
                <Play size={20} color={t.primaryFg} fill={t.primaryFg} />
              </Pressable>
            ) : null}
          </View>

          <View style={{ paddingHorizontal: twoPane ? 32 : 20 }}>
            <Section title="Books · in reading order">
              {books.length === 0 ? (
                <Text
                  style={{
                    paddingVertical: 32,
                    textAlign: 'center',
                    fontFamily: fonts.sans.regular,
                    fontSize: 14,
                    color: t.textMuted,
                  }}
                >
                  No books in this collection yet.
                </Text>
              ) : (
                <View
                  onLayout={twoPane ? (e) => setGridW(e.nativeEvent.layout.width) : undefined}
                  style={{
                    flexDirection: 'row',
                    flexWrap: 'wrap',
                    columnGap: twoPane ? 16 : 12,
                    rowGap: 16,
                  }}
                >
                  {books.map((b, idx) => (
                    <BookTile
                      key={b.externalRef ?? `${b.title}-${idx}`}
                      b={b}
                      type={type}
                      width={tileW}
                      onOpen={() =>
                        b.seriesId != null
                          ? navigation.navigate('SeriesOverview', { seriesId: String(b.seriesId) })
                          : findMissing(b.title)
                      }
                      onLongPress={admin && b.seriesId != null ? () => setRemoveBook(b) : undefined}
                    />
                  ))}
                </View>
              )}
            </Section>
          </View>
        </ScrollView>
      )}

      {adminUi.overlays}
      <RemoveSheet
        book={removeBook}
        bookSeriesId={id}
        name={bs.name}
        onClose={() => setRemoveBook(null)}
      />
    </View>
  );
}

function BookTile({
  b,
  type,
  width,
  onOpen,
  onLongPress,
}: {
  b: BookView;
  type: 'ebook' | 'audio';
  /** Tile width in px (tablet fluid grid); default is the phone's 30.5%. */
  width?: number | undefined;
  onOpen: () => void;
  onLongPress: (() => void) | undefined;
}) {
  const t = useTokens();
  const testID = b.seriesId != null ? `owned-book-${b.seriesId}` : 'missing-book-add';
  const label =
    b.state === 'disk'
      ? `Open ${b.title}`
      : b.state === 'library'
        ? `${b.title}, in your library, not on disk`
        : `Add ${b.title}`;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onOpen}
      onLongPress={onLongPress}
      delayLongPress={350}
      style={({ pressed }) => ({ width: width ?? '30.5%', opacity: pressed ? 0.8 : 1 })}
    >
      <View>
        {b.state === 'disk' ? (
          <Cover uri={b.coverUrl} hue={hueFromString(b.title)} title={b.title} type={type} />
        ) : (
          <View
            style={{
              aspectRatio: 2 / 3,
              borderRadius: 8,
              borderWidth: 1,
              borderStyle: 'dashed',
              borderColor: t.border,
              backgroundColor: t.elevated,
              alignItems: 'center',
              justifyContent: 'center',
              padding: 8,
            }}
          >
            <Text
              style={{
                textAlign: 'center',
                fontFamily: fonts.sans.regular,
                fontSize: 11.5,
                color: t.textMuted,
              }}
            >
              {b.state === 'library' ? 'In your library' : 'Not in your library'}
            </Text>
            {b.state === 'absent' ? (
              <View style={{ marginTop: 8 }}>
                <SolidBadge bg={t.primary} fg={t.primaryFg} icon={Plus}>
                  Add
                </SolidBadge>
              </View>
            ) : (
              <Text
                style={{
                  marginTop: 4,
                  fontFamily: fonts.sans.regular,
                  fontSize: 11,
                  color: t.textMuted,
                }}
              >
                Nothing on disk
              </Text>
            )}
          </View>
        )}
        {b.position != null ? (
          <View style={{ position: 'absolute', left: 6, top: 6 }}>
            <SolidBadge bg={t.elevated2} fg={t.text}>{`#${b.position}`}</SolidBadge>
          </View>
        ) : null}
        {b.pct != null ? (
          <View style={{ position: 'absolute', left: 6, bottom: 8 }}>
            <SolidBadge bg={t.primary} fg={t.primaryFg}>{`${b.pct}%`}</SolidBadge>
          </View>
        ) : b.read ? (
          <View style={{ position: 'absolute', left: 6, bottom: 8 }}>
            <SolidBadge bg={t.ok} fg={t.statusFg}>
              {type === 'audio' ? 'Listened' : 'Read'}
            </SolidBadge>
          </View>
        ) : null}
      </View>
      <Text
        numberOfLines={1}
        style={{ marginTop: 6, fontFamily: fonts.sans.medium, fontSize: 13, color: t.text }}
      >
        {b.title}
      </Text>
    </Pressable>
  );
}

function RemoveSheet({
  book,
  bookSeriesId,
  name,
  onClose,
}: {
  book: BookSeriesEntry | null;
  bookSeriesId: number;
  name: string;
  onClose: () => void;
}) {
  const t = useTokens();
  const { isTablet } = useLayout();
  const remove = useRemoveFromBookSeries();
  const [error, setError] = useState<string | null>(null);
  return (
    <AdaptiveSheet
      open={book !== null}
      onClose={onClose}
      label="Remove from collection"
      title="Remove from collection?"
      sub={book ? `${book.title} leaves ${name}. The book stays in your library.` : ''}
      testID="remove-from-series-sheet"
    >
      <View style={{ paddingHorizontal: isTablet ? 0 : 20, paddingBottom: 8 }}>
        {error ? (
          <Text
            testID="remove-error"
            style={{ marginBottom: 8, fontFamily: fonts.sans.regular, fontSize: 13, color: t.err }}
          >
            {error}
          </Text>
        ) : null}
        <Pressable
          testID="remove-confirm"
          accessibilityRole="button"
          disabled={remove.isPending}
          onPress={() => {
            if (!book?.seriesId) return;
            setError(null);
            remove.mutate(
              { bookSeriesId, seriesId: book.seriesId },
              {
                onSuccess: () => {
                  onClose();
                  toast({ message: 'Removed from the collection' });
                },
                onError: () =>
                  setError('Couldn’t remove it from the collection. Check the server.'),
              },
            );
          }}
          style={{
            height: 52,
            borderRadius: 16,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: t.err,
            opacity: remove.isPending ? 0.5 : 1,
          }}
        >
          <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 16, color: t.statusFg }}>
            {remove.isPending ? 'Removing' : 'Remove'}
          </Text>
        </Pressable>
      </View>
    </AdaptiveSheet>
  );
}
