import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { Compass, Home, Library, Search, Settings, type LucideIcon } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { mixSolid, TRANSPARENT } from '@/theme/color';
import { fonts } from '@/theme/typography';
import { useKitPlatform } from './platform';
import { usePhoneLandscape } from '@/responsive/usePhoneLandscape';
import { IOS_TAB_CAPSULE, IOS_TAB_CAPSULE_LANDSCAPE } from './TabBarInset';
import { Glass } from './Glass';

export type KitTab = 'home' | 'library' | 'discover' | 'settings';

export interface TabDef<T extends string = KitTab> {
  id: T;
  label: string;
  icon: LucideIcon;
}

/** The redesign's four primary destinations (Activity moved to the Home header). */
export const KIT_TABS: readonly TabDef[] = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'library', label: 'Library', icon: Library },
  { id: 'discover', label: 'Discover', icon: Compass },
  { id: 'settings', label: 'Settings', icon: Settings },
];

/**
 * Primary tab bar (mock `TabBar`). Presentational: wire `active` / `onChange`
 * to React Navigation in a `tabBar` renderer.
 * iOS: floating glass capsule (62px) with a selection lens that springs between
 *   tabs, plus a separate round Search button (iOS 26 pattern). Absolutely
 *   positioned at the bottom; scroll views pad by `TAB_BAR_CLEARANCE`.
 * Android: M3 navigation bar, full width on `elevated`, a 64x32 pill indicator
 *   behind the active icon; only colour changes on selection. Search lives in
 *   a top `SearchBarButton` instead, so `onSearch` is unused.
 * testIDs: `tab-${id}`, `tab-search`.
 */
export function TabBar<T extends string = KitTab>({
  active,
  onChange,
  onSearch,
  tabs = KIT_TABS as unknown as readonly TabDef<T>[],
  testID = 'tab-bar',
}: {
  active: T;
  onChange: (tab: T) => void;
  onSearch?: (() => void) | undefined;
  tabs?: readonly TabDef<T>[] | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  const insets = useSafeAreaInsets();
  const android = useKitPlatform() === 'android';
  const slim = usePhoneLandscape();
  const index = Math.max(
    0,
    tabs.findIndex((tab) => tab.id === active),
  );

  if (android) {
    const indicator = mixSolid(t.primary, t.surface, 0.3);
    return (
      <View
        testID={testID}
        accessibilityRole="tablist"
        style={{
          flexDirection: 'row',
          paddingTop: slim ? 0 : 12,
          paddingBottom: slim ? insets.bottom : Math.max(insets.bottom, 12),
          backgroundColor: t.elevated,
        }}
      >
        {tabs.map((tab) => {
          const on = tab.id === active;
          const Icon = tab.icon;
          return (
            <Pressable
              key={tab.id}
              testID={`tab-${tab.id}`}
              accessibilityRole="tab"
              accessibilityLabel={tab.label}
              accessibilityState={{ selected: on }}
              onPress={() => onChange(tab.id)}
              style={
                slim
                  ? {
                      flex: 1,
                      height: 56,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 8,
                    }
                  : { flex: 1, height: 64, alignItems: 'center', gap: 4 }
              }
            >
              <View
                style={{
                  width: slim ? 48 : 64,
                  height: 32,
                  borderRadius: 16,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: on ? indicator : TRANSPARENT,
                }}
              >
                <Icon size={24} color={on ? t.text : t.textMuted} strokeWidth={2} />
              </View>
              <Text
                style={{
                  fontFamily: fonts.sans.medium,
                  fontSize: 12,
                  lineHeight: 16,
                  letterSpacing: 0.36,
                  color: on ? t.text : t.textMuted,
                }}
              >
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    );
  }

  return (
    <View
      testID={testID}
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        paddingHorizontal: 16,
        paddingTop: slim ? 8 : 24,
        paddingBottom: Math.max(insets.bottom, slim ? 8 : 22),
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <GlassTabs
          tabs={tabs}
          index={index}
          active={active}
          onChange={onChange}
          testID={testID}
          height={slim ? IOS_TAB_CAPSULE_LANDSCAPE : IOS_TAB_CAPSULE}
        />
        <Pressable
          testID="tab-search"
          accessibilityRole="button"
          accessibilityLabel="Search"
          onPress={onSearch}
          style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.95 : 1 }] })}
        >
          <Glass
            testID="tab-search-glass"
            radius={(slim ? IOS_TAB_CAPSULE_LANDSCAPE : IOS_TAB_CAPSULE) / 2}
            style={{
              width: slim ? IOS_TAB_CAPSULE_LANDSCAPE : IOS_TAB_CAPSULE,
              height: slim ? IOS_TAB_CAPSULE_LANDSCAPE : IOS_TAB_CAPSULE,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Search size={22} color={t.text} />
          </Glass>
        </Pressable>
      </View>
    </View>
  );
}

function GlassTabs<T extends string>({
  tabs,
  index,
  active,
  onChange,
  testID,
  height,
}: {
  tabs: readonly TabDef<T>[];
  index: number;
  active: T;
  onChange: (tab: T) => void;
  testID: string;
  height: number;
}) {
  const t = useTokens();
  const [width, setWidth] = useState(0);
  const slot = width > 0 ? (width - 8) / tabs.length : 0;
  // The iOS 26 lens is wider than its slot so it reaches over the neighbours.
  const lensW = slot + 18;
  const target = Math.min(Math.max(4, 4 + slot * index - 9), Math.max(4, width - 4 - lensW));
  const x = useSharedValue(target);
  useEffect(() => {
    x.value = withSpring(target, { damping: 14, stiffness: 180 });
  }, [target, x]);
  // Numeric transform only (never string layout values in useAnimatedStyle).
  const lensStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));

  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessibilityRole="tablist"
      style={{ flex: 1, height }}
    >
      <Glass testID={`${testID}-glass`} radius={height / 2} style={{ flex: 1, padding: 4 }}>
        {slot > 0 ? (
          <Animated.View
            testID="tab-lens"
            pointerEvents="none"
            style={[
              {
                position: 'absolute',
                top: 4,
                bottom: 4,
                left: 0,
                width: lensW,
                borderRadius: 27,
                backgroundColor: t.glassLens,
              },
              lensStyle,
            ]}
          />
        ) : null}
        <View style={{ flex: 1, flexDirection: 'row' }}>
          {tabs.map((tab) => {
            const on = tab.id === active;
            const Icon = tab.icon;
            const color = on ? t.primary : t.text;
            return (
              <Pressable
                key={tab.id}
                testID={`tab-${tab.id}`}
                accessibilityRole="tab"
                accessibilityLabel={tab.label}
                accessibilityState={{ selected: on }}
                onPress={() => onChange(tab.id)}
                style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2 }}
              >
                <Icon size={22} color={color} strokeWidth={on ? 2.3 : 1.8} />
                <Text
                  style={{
                    fontFamily: fonts.sans.medium,
                    fontSize: 10.5,
                    color,
                    opacity: on ? 1 : 0.8,
                  }}
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </Glass>
    </View>
  );
}
