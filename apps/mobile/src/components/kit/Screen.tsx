import { useState, type ReactNode } from 'react';
import {
  RefreshControl,
  ScrollView,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { Eyebrow } from './Card';
import { PushBar } from './PushBar';
import { useKitPlatform } from './platform';
import { Glass } from './Glass';
import { useTabBarInset } from './TabBarInset';
import { useShellInsets } from './ShellInsets';
import { useLayout } from '@/responsive/useLayout';
import { usePhoneLandscape } from '@/responsive/usePhoneLandscape';
import type { ScrollKeep } from '@/responsive/useScrollKeep';
import { FloatingBar } from './SettingsControls';
import { PaneHeader, PANE_GUTTER, usePane } from './PaneContext';

/** Bottom space a tab-root scroll view needs so its last row clears the floating `TabBar`. */
export const TAB_BAR_CLEARANCE = 112;
/**
 * Bottom padding for a scroll view inside the phone shell: at least `base`,
 * and on iOS enough to scroll the last row clear of the floating glass tab bar
 * (and the audiobook mini player above it while it shows). Android's nav bar
 * is in layout flow, so `base` is returned unchanged there and outside the shell.
 */
export function useBottomClearance(base: number): number {
  const shell = useTabBarInset();
  return shell && shell.overlay > 0 ? Math.max(base, shell.overlay + 16) : base;
}

/** Horizontal page gutter (mock `px-5`). */
export const SCREEN_GUTTER = 20;
/** Scroll offset after which the large title counts as scrolled away. */
export const LARGE_TITLE_SCROLL = 72;

/**
 * Large screen title (mock `h1`, 32px Space Grotesk, -0.02em) with an optional
 * mono eyebrow above, a subtitle below and trailing header controls.
 */
export function LargeTitle({
  title,
  eyebrow,
  subtitle,
  trailing,
  testID = 'large-title',
}: {
  title: ReactNode;
  eyebrow?: string | undefined;
  subtitle?: ReactNode | undefined;
  trailing?: ReactNode | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  // Android tablets: the shell's Activity + avatar float over the top-trailing
  // corner, so the title row keeps that room free.
  const { trailing: shellTrailing } = useShellInsets();
  return (
    <View
      testID={testID}
      style={{
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 12,
        paddingRight: shellTrailing,
      }}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        {eyebrow ? (
          <View style={{ marginBottom: 6 }}>
            <Eyebrow>{eyebrow}</Eyebrow>
          </View>
        ) : null}
        <Text accessibilityRole="header" style={[text.largeTitle, { color: t.text }]}>
          {title}
        </Text>
        {subtitle ? (
          typeof subtitle === 'string' ? (
            <Text style={[text.bodySm, { marginTop: 4, fontSize: 14, color: t.textMuted }]}>
              {subtitle}
            </Text>
          ) : (
            subtitle
          )
        ) : null}
      </View>
      {trailing ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 4 }}>
          {trailing}
        </View>
      ) : null}
    </View>
  );
}

/**
 * Screen scaffold for the redesign. Owns the background, the top safe area,
 * the scroll view and the header pattern, so screens only supply content.
 *
 * Tab root (no `back`): large title in the content; a compact centred title bar
 *   fades in over the top once the large title has scrolled away.
 * Pushed (`back` set): a `PushBar` sits above the scroll view. On iOS the large
 *   title still renders in the content (the bar title fades in on scroll); on
 *   Android the bar carries the title and no large title is drawn (M3).
 * `header` renders between the large title and the body (chips, segmented,
 *   Android search bar goes in `top`). `banner` renders first (offline notice).
 * `floating` pins a bar (the settings `SaveBar`) above the tab bar.
 * `scroll={false}` lays children out in a flex column instead (lists that
 *   virtualise themselves: pass `onScroll` from `useScrolled()` to them).
 */
export function Screen({
  title,
  eyebrow,
  subtitle,
  headerTrailing,
  back,
  actions,
  banner,
  top,
  header,
  children,
  tabRoot,
  scroll = true,
  refreshing,
  onRefresh,
  bottomInset,
  hideLargeTitle,
  largeTitle,
  floating,
  scrollKeep,
  testID = 'screen',
}: {
  title: string;
  eyebrow?: string | undefined;
  subtitle?: ReactNode | undefined;
  headerTrailing?: ReactNode | undefined;
  back?: { label: string; onPress: () => void } | undefined;
  actions?: ReactNode | undefined;
  banner?: ReactNode | undefined;
  top?: ReactNode | undefined;
  header?: ReactNode | undefined;
  children: ReactNode;
  tabRoot?: boolean | undefined;
  scroll?: boolean | undefined;
  refreshing?: boolean | undefined;
  onRefresh?: (() => void) | undefined;
  bottomInset?: number | undefined;
  hideLargeTitle?: boolean | undefined;
  /** Content of the large title when it differs from the bar title (e.g. a greeting). */
  largeTitle?: ReactNode | undefined;
  /** A bar pinned above the tab bar / system nav (unsaved-changes `SaveBar`). */
  floating?: ReactNode | undefined;
  /** Keeps the scroll position across a fold (see `useScrollKeep`). */
  scrollKeep?: ScrollKeep | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  const insets = useSafeAreaInsets();
  const android = useKitPlatform() === 'android';
  const { scrolled, onScroll } = useScrolled();
  const layout = useLayout();
  // Hosted by a tablet master-detail (see PaneContext): `pane` swaps the push
  // bar and large title for a pane header, `column` centres a readable column.
  const hosted = usePane();
  const inPane = hosted?.kind === 'pane';
  const column = hosted
    ? ({ width: '100%', maxWidth: hosted.maxWidth, alignSelf: 'center' } as const)
    : null;
  // Tablet: 28px gutter and no floating tab bar (the sidebar shell owns nav).
  const gutter = inPane ? PANE_GUTTER : layout.isTablet ? 28 : SCREEN_GUTTER;
  const pushed = !!back && !inPane;
  const showLarge = !hideLargeTitle && !inPane && !(pushed && android);
  // Inside the phone shell the tab bar is visible on every screen (pushed ones
  // too): iOS content scrolls under the floating glass bar, so pad past it;
  // Android's nav bar is in layout flow and already owns the bottom inset.
  const shell = useTabBarInset();
  const clearance = useBottomClearance(TAB_BAR_CLEARANCE);
  const paneClearance = useBottomClearance(64);
  const bottom =
    bottomInset ??
    (inPane
      ? paneClearance
      : shell
        ? shell.overlay > 0
          ? clearance
          : 32
        : tabRoot && !layout.isTablet
          ? TAB_BAR_CLEARANCE
          : 32 + insets.bottom);

  const head = (
    <>
      {banner ? <View style={{ marginBottom: 16 }}>{banner}</View> : null}
      {top ? <View style={{ marginBottom: 20 }}>{top}</View> : null}
      {showLarge ? (
        <LargeTitle
          title={largeTitle ?? title}
          eyebrow={eyebrow}
          subtitle={subtitle}
          trailing={headerTrailing}
        />
      ) : null}
      {header ? <View style={{ marginTop: showLarge ? 16 : 0 }}>{header}</View> : null}
    </>
  );

  return (
    <View testID={testID} style={{ flex: 1, backgroundColor: t.bg }}>
      {inPane ? (
        <PaneHeader
          title={title}
          backLabel={back?.label ?? 'Settings'}
          onBack={back?.onPress ?? (() => undefined)}
          actions={actions}
        />
      ) : null}
      {pushed ? (
        <PushBar
          backLabel={back.label}
          onBack={back.onPress}
          title={title}
          scrolled={scrolled}
          actions={actions}
        />
      ) : null}
      {scroll ? (
        <ScrollView
          testID={`${testID}-scroll`}
          ref={scrollKeep?.ref}
          onLayout={scrollKeep?.onLayout}
          onContentSizeChange={scrollKeep?.onContentSizeChange}
          onScroll={(e) => {
            onScroll(e);
            scrollKeep?.onScroll(e);
          }}
          scrollEventThrottle={32}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          // Settings forms have no Done key on most fields: dragging the page
          // puts the keyboard away (iOS follows the finger).
          keyboardDismissMode={android ? 'on-drag' : 'interactive'}
          refreshControl={
            onRefresh ? (
              <RefreshControl
                refreshing={!!refreshing}
                onRefresh={onRefresh}
                tintColor={t.primary}
                colors={[t.primary]}
                progressBackgroundColor={t.elevated}
              />
            ) : undefined
          }
          contentContainerStyle={{
            paddingTop: pushed || inPane ? 8 : insets.top + 8,
            paddingHorizontal: gutter,
            paddingBottom: bottom,
          }}
        >
          <View style={column}>
            {head}
            <View style={{ marginTop: inPane ? 8 : 24 }}>{children}</View>
          </View>
        </ScrollView>
      ) : (
        <View style={{ flex: 1, paddingTop: pushed || inPane ? 8 : insets.top + 8 }}>
          <View style={{ paddingHorizontal: gutter }}>
            <View style={column}>{head}</View>
          </View>
          <View style={[{ flex: 1, marginTop: 16 }, column]}>{children}</View>
        </View>
      )}
      {!pushed && !inPane && scroll ? <CompactTitleBar title={title} visible={scrolled} /> : null}
      {floating ? (
        <FloatingBar testID={`${testID}-floating`}>
          {column ? <View style={column}>{floating}</View> : floating}
        </FloatingBar>
      ) : null}
    </View>
  );
}

/**
 * Tab-root compact bar shown once the large title has scrolled away (mock
 * `.appbar`). iOS: translucent glass with a centred 16px title and a hairline.
 * Android (M3, no blur bars): solid `elevated` surface-container fill with a
 * left-aligned 22px title.
 */
export function CompactTitleBar({ title, visible }: { title: string; visible: boolean }) {
  const t = useTokens();
  const insets = useSafeAreaInsets();
  const android = useKitPlatform() === 'android';
  const landscape = usePhoneLandscape();
  const a11y = {
    accessibilityElementsHidden: !visible,
    importantForAccessibility: visible ? ('auto' as const) : ('no-hide-descendants' as const),
  };
  if (landscape) {
    // Phone turned sideways: a title bar costs a third of the height, so only
    // a status-bar scrim stays (content would otherwise show through it).
    if (!visible || insets.top <= 0) return null;
    return (
      <View
        testID="landscape-status-scrim"
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: insets.top,
          zIndex: 20,
          backgroundColor: android ? t.elevated : t.bg,
        }}
      />
    );
  }
  if (android) {
    // M3 top app bar: solid surface-container fill, left-aligned 20px medium title.
    return (
      <View
        testID="compact-title-bar"
        pointerEvents="none"
        {...a11y}
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          zIndex: 20,
          opacity: visible ? 1 : 0,
          paddingTop: insets.top,
          backgroundColor: t.elevated,
        }}
      >
        <View style={{ height: 64, justifyContent: 'center', paddingLeft: 20, paddingRight: 16 }}>
          <Text
            numberOfLines={1}
            style={{ fontFamily: fonts.sans.medium, fontSize: 20, color: t.text }}
          >
            {title}
          </Text>
        </View>
      </View>
    );
  }
  return (
    <View
      testID="compact-title-bar"
      pointerEvents="none"
      {...a11y}
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 20,
        opacity: visible ? 1 : 0,
      }}
    >
      <Glass
        tint={t.glassBar}
        bordered={false}
        shadow={false}
        style={{ paddingTop: insets.top, borderBottomWidth: 1, borderBottomColor: t.border }}
      >
        <View style={{ height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={[text.barTitle, { fontSize: 16, color: t.text }]}>{title}</Text>
        </View>
      </Glass>
    </View>
  );
}

/** Tracks whether a scroll view has scrolled past the large title. */
export function useScrolled(threshold = LARGE_TITLE_SCROLL) {
  const [scrolled, setScrolled] = useState(false);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = e.nativeEvent.contentOffset.y > threshold;
    setScrolled((prev) => (prev === next ? prev : next));
  };
  return { scrolled, onScroll };
}
