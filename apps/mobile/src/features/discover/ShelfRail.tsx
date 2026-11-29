import { useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { AlertTriangle, ChevronLeft, ChevronRight } from 'lucide-react-native';
import { Button } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import type { DiscoverProviderError } from '@/api/hooks/useDiscoverSearch';
import { providerName } from './model';

export const SHELF_CARD_WIDTH = 124;
/** Tablet shelf cards (design: 150) and the gap between them. */
export const SHELF_CARD_WIDTH_TABLET = 150;

/** Scroll distance of a shelf arrow press: one view minus a card's worth of overlap. */
export const shelfPage = (viewWidth: number): number => Math.max(0, viewWidth - 80);

/**
 * One Discover shelf (mock `ShelfRail`): display-font title, mono uppercase
 * source eyebrow, "See all", then a horizontal rail of cards. A row whose
 * provider failed shows "This list didn't load" with the provider's message
 * and Retry instead of the rail.
 * `tablet`: bigger title, round scroll-back / scroll-forward buttons for
 * pointer and trackpad users (touch scrolls as usual) and a 16 gap.
 * testIDs: `discover-row-<id>`, `see-all-<id>`, `discover-row-failed-<id>`,
 * `discover-row-retry-<id>`, `discover-row-back-<id>` / `discover-row-forward-<id>`.
 */
export function ShelfRail({
  id,
  title,
  source,
  failure,
  onSeeAll,
  onRetry,
  gutter = 20,
  tablet,
  children,
}: {
  id: string;
  title: string;
  source: string;
  failure: DiscoverProviderError | null;
  onSeeAll: () => void;
  onRetry: () => void;
  gutter?: number | undefined;
  tablet?: boolean | undefined;
  children: ReactNode;
}) {
  const t = useTokens();
  const scroller = useRef<ScrollView>(null);
  const [view, setView] = useState({ width: 0, x: 0, content: 0 });
  const page = (dir: 1 | -1) => {
    const x = Math.max(0, view.x + dir * shelfPage(view.width));
    scroller.current?.scrollTo({ x, animated: true });
  };
  const arrow = (dir: 1 | -1, disabled: boolean) => {
    const Icon = dir === 1 ? ChevronRight : ChevronLeft;
    return (
      <Pressable
        testID={`discover-row-${dir === 1 ? 'forward' : 'back'}-${id}`}
        accessibilityRole="button"
        accessibilityLabel={`Scroll ${title} ${dir === 1 ? 'forward' : 'back'}`}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => page(dir)}
        style={({ pressed }) => ({
          width: 36,
          height: 36,
          borderRadius: 18,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: 1,
          borderColor: t.border,
          backgroundColor: pressed ? t.hover : t.elevated,
          opacity: disabled ? 0.35 : 1,
        })}
      >
        <Icon size={16} color={t.text} />
      </Pressable>
    );
  };
  return (
    <View testID={`discover-row-${id}`} style={{ marginTop: tablet ? 32 : 24 }}>
      <View
        style={{ flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: gutter, gap: 8 }}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            accessibilityRole="header"
            numberOfLines={1}
            style={{
              fontFamily: fonts.display.semibold,
              fontSize: tablet ? 22 : 20,
              color: t.text,
            }}
          >
            {title}
          </Text>
          <Text
            numberOfLines={1}
            style={{
              marginTop: 2,
              fontFamily: fonts.mono.regular,
              fontSize: 10.5,
              letterSpacing: 1.26,
              textTransform: 'uppercase',
              color: t.textMuted,
            }}
          >
            {source}
          </Text>
        </View>
        {failure || !tablet ? null : (
          <>
            {arrow(-1, view.x <= 1)}
            {arrow(1, view.content > 0 && view.x + view.width >= view.content - 1)}
          </>
        )}
        {failure ? null : (
          <Pressable
            testID={`see-all-${id}`}
            accessibilityRole="button"
            accessibilityLabel={`See all ${title}`}
            onPress={onSeeAll}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              minHeight: 44,
              marginRight: -8,
              paddingHorizontal: 8,
            }}
          >
            <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14, color: t.primary }}>
              See all
            </Text>
            <ChevronRight size={16} color={t.primary} />
          </Pressable>
        )}
      </View>
      {failure ? (
        <View
          testID={`discover-row-failed-${id}`}
          style={{
            marginHorizontal: gutter,
            marginTop: 12,
            padding: 16,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: t.border,
            backgroundColor: t.surface,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <AlertTriangle size={16} color={t.warn} />
            <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 14.5, color: t.text }}>
              {"This list didn't load"}
            </Text>
          </View>
          <Text
            style={{
              marginTop: 4,
              fontFamily: fonts.mono.regular,
              fontSize: 11.5,
              color: t.textMuted,
            }}
          >
            {`${providerName(failure.provider)}: ${failure.message}`}
          </Text>
          <View style={{ marginTop: 12, alignSelf: 'flex-start' }}>
            <Button
              testID={`discover-row-retry-${id}`}
              variant="secondary"
              size="sm"
              label="Retry"
              onPress={onRetry}
            />
          </View>
        </View>
      ) : (
        <ScrollView
          ref={scroller}
          testID={`discover-row-scroll-${id}`}
          horizontal
          showsHorizontalScrollIndicator={false}
          snapToInterval={tablet ? SHELF_CARD_WIDTH_TABLET + 16 : SHELF_CARD_WIDTH + 12}
          decelerationRate="fast"
          scrollEventThrottle={32}
          onLayout={(e) => {
            const w = e.nativeEvent.layout.width;
            setView((v) => (v.width === w ? v : { ...v, width: w }));
          }}
          onContentSizeChange={(w) => setView((v) => (v.content === w ? v : { ...v, content: w }))}
          onScroll={(e) => {
            const x = e.nativeEvent.contentOffset.x;
            setView((v) => (Math.abs(v.x - x) < 1 ? v : { ...v, x }));
          }}
          contentContainerStyle={{
            gap: tablet ? 16 : 12,
            paddingHorizontal: gutter,
            paddingTop: 12,
          }}
        >
          {children}
        </ScrollView>
      )}
    </View>
  );
}
