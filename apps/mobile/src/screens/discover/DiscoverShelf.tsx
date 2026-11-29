import { useMemo, useState } from 'react';
import { FlatList, Text, View, useWindowDimensions } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { CloudOff } from 'lucide-react-native';
import { EmptyState, Screen, Spinner, useBottomClearance } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { useWindowSideInsets } from '@/components/SideInsets';
import { useLayout } from '@/responsive/useLayout';
import { useDiscoverCategory } from '@/api/hooks/useDiscoverCategory';
import type { DiscoverResultItem } from '@/api/hooks/useDiscoverSearch';
import type { DiscoverStackParamList } from '@/navigation/types';
import { useIsOnline, useOnlineGate } from '@/features/system/online';
import { HitCard } from '@/features/discover/HitCard';
import { Riffle } from '@/features/discover/Riffle';
import { TYPE_TAB, gridColumns, phoneShelfColumns } from '@/features/discover/model';
import { useDiscoverAdd } from '@/features/discover/useDiscoverAdd';
import { DiscoverDetailSheet } from './DiscoverDetailSheet';

const GAP = 12;
const TABLET_COLUMN_MAX = 1180;

/**
 * "See all" for one Discover shelf (pushed on the Discover stack): eyebrow
 * `<Type> · <source>`, the shelf title, and a grid of result cards (3 columns
 * on phones) that loads the next page near the end.
 * testID: `screen-discover-shelf`.
 */
export default function DiscoverShelf() {
  const t = useTokens();
  const nav = useNavigation();
  const { params } = useRoute<RouteProp<DiscoverStackParamList, 'DiscoverShelf'>>();
  const { width, height } = useWindowDimensions();
  const { left: sideL, right: sideR } = useWindowSideInsets();
  const layout = useLayout();
  const online = useIsOnline();
  const { gate } = useOnlineGate();
  const bottom = useBottomClearance(32);
  // Tablet: a centred column (max 1180) with an auto-filling grid (176 minimum).
  const pageW = layout.isTablet ? Math.min(width, TABLET_COLUMN_MAX) : width - sideL - sideR;
  const gutter = layout.isTablet ? 32 : 20;
  // Phone portrait keeps 3; a phone turned to landscape fills by width.
  const cols = layout.isTablet
    ? gridColumns(pageW - gutter * 2)
    : phoneShelfColumns(width, height, pageW - gutter * 2);
  const cardW = Math.floor((pageW - gutter * 2 - GAP * (cols - 1)) / cols);
  const q = useDiscoverCategory(params.type, params.rowId, true, params.sourceId ?? null);
  const { add, stateOf } = useDiscoverAdd();
  const [detail, setDetail] = useState<DiscoverResultItem | null>(null);
  const items = useMemo(() => (q.data?.pages ?? []).flatMap((p) => p.items), [q.data]);

  let content;
  if (q.isLoading) {
    content = (
      <Riffle testID="discover-shelf-loading" label={`Loading ${params.title.toLowerCase()}`} />
    );
  } else if (q.isError && items.length === 0) {
    content = (
      <View style={{ paddingHorizontal: gutter, paddingTop: 24 }}>
        <EmptyState
          variant="err"
          icon={CloudOff}
          title="Couldn't load this list"
          body="We couldn't reach the server. Check your connection and try again."
          actionLabel="Try again"
          onAction={() => void q.refetch()}
        />
      </View>
    );
  } else {
    content = (
      <FlatList
        testID="discover-shelf-grid"
        data={items}
        key={cols}
        numColumns={cols}
        keyExtractor={(it, i) => `${it.source}:${it.sourceId}:${i}`}
        columnWrapperStyle={{ gap: GAP }}
        contentContainerStyle={{ paddingHorizontal: gutter, paddingTop: 8, gap: 20 }}
        showsVerticalScrollIndicator={false}
        onEndReachedThreshold={0.6}
        onEndReached={() => {
          if (online && q.hasNextPage && !q.isFetchingNextPage) void q.fetchNextPage();
        }}
        renderItem={({ item }) => (
          <HitCard
            h={item}
            width={cardW}
            state={stateOf(item)}
            disabled={!online}
            onOpen={gate(() => setDetail(item))}
            // Suwayomi titles are added through the match step only.
            onQuick={item.suwayomi ? undefined : gate(() => void add(item))}
          />
        )}
        ListEmptyComponent={
          <Text
            style={{
              paddingVertical: 56,
              textAlign: 'center',
              fontFamily: fonts.sans.regular,
              fontSize: 14,
              color: t.textMuted,
            }}
          >
            Nothing here right now.
          </Text>
        }
        ListFooterComponent={
          items.length > 0 ? (
            <View
              style={{
                paddingTop: 12,
                paddingBottom: bottom,
                flexDirection: 'row',
                justifyContent: 'center',
                alignItems: 'center',
                gap: 8,
              }}
            >
              {q.isFetchingNextPage ? <Spinner /> : null}
              <Text
                testID="discover-shelf-footer"
                style={{ fontFamily: fonts.sans.regular, fontSize: 13, color: t.textMuted }}
              >
                {q.isFetchingNextPage
                  ? 'Loading more'
                  : q.hasNextPage
                    ? ' '
                    : "That's everything in this list"}
              </Text>
            </View>
          ) : null
        }
      />
    );
  }

  return (
    <Screen
      testID="screen-discover-shelf"
      title={params.title}
      eyebrow={`${TYPE_TAB[params.type]} · ${params.source}`}
      back={{ label: 'Discover', onPress: () => nav.goBack() }}
      scroll={false}
    >
      {/* The grid bleeds to the screen edges; Screen pads only the header. */}
      <View
        style={{
          flex: 1,
          marginHorizontal: 0,
          ...(layout.isTablet
            ? { width: '100%', maxWidth: TABLET_COLUMN_MAX, alignSelf: 'center' as const }
            : null),
        }}
      >
        {content}
      </View>
      <DiscoverDetailSheet result={detail} type={params.type} onClose={() => setDetail(null)} />
    </Screen>
  );
}
