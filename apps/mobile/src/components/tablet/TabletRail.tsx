import type { ReactNode } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowLeft,
  Compass,
  Home,
  Library,
  Menu,
  Settings,
  type LucideIcon,
} from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { mixSolid, TRANSPARENT } from '@/theme/color';
import type { ContentType } from '@/api/schemas';
import type { ShellFab } from '@/state/shellFabStore';
import type { TabletNavKey } from '@/navigation/tabletNav';
import { LibrarySection } from './LibrarySection';

export const RAIL_WIDTH = 96;
export const RAIL_EXPANDED_WIDTH = 256;

const ITEMS: { key: Exclude<TabletNavKey, 'search'>; label: string; icon: LucideIcon }[] = [
  { key: 'home', label: 'Home', icon: Home },
  { key: 'library', label: 'Library', icon: Library },
  { key: 'discover', label: 'Discover', icon: Compass },
  { key: 'settings', label: 'Settings', icon: Settings },
];

/**
 * The Android tablet navigation rail (tkit `TShell`, Android branch, M3).
 * Collapsed (default): 96dp column, a menu button, an optional FAB, and the
 * four destinations as icon + label with a tonal 56x32 indicator. Expanded:
 * 256dp, the same destinations as full-width pill rows with labels, the Library
 * section and the footer; the menu button becomes a back arrow. No Search entry
 * (search is the page's docked bar).
 * testIDs: `tablet-rail`, `rail-toggle`, `rail-fab`, `tab-<key>`,
 * `rail-type-<type>`.
 */
export function TabletRail({
  active,
  expanded,
  onToggle,
  onNav,
  fab,
  activeType,
  onType,
  footer,
  solid,
}: {
  active: TabletNavKey;
  expanded: boolean;
  onToggle: () => void;
  onNav: (key: TabletNavKey) => void;
  fab?: ShellFab | null | undefined;
  activeType?: ContentType | null | undefined;
  onType: (type: ContentType) => void;
  footer: ReactNode;
  /** Paint the rail on `elevated` with a shadow (it overlays the content). */
  solid?: boolean | undefined;
}) {
  const t = useTokens();
  const insets = useSafeAreaInsets();
  const indicator = mixSolid(t.primary, t.surface, 0.3);
  const Toggle = expanded ? ArrowLeft : Menu;
  const FabIcon = fab?.icon;
  return (
    <View
      testID="tablet-rail"
      accessibilityRole="tablist"
      style={{
        width: expanded ? RAIL_EXPANDED_WIDTH : RAIL_WIDTH,
        flex: 1,
        paddingTop: insets.top + 8,
        paddingBottom: Math.max(insets.bottom, 16),
        paddingHorizontal: expanded ? 12 : 0,
        alignItems: expanded ? undefined : 'center',
        backgroundColor: solid ? t.elevated : t.bg,
        ...(solid ? { elevation: 16 } : null),
      }}
    >
      <Pressable
        testID="rail-toggle"
        accessibilityRole="button"
        accessibilityLabel={expanded ? 'Collapse navigation' : 'Expand navigation'}
        accessibilityState={{ expanded }}
        onPress={onToggle}
        style={({ pressed }) => ({
          width: 48,
          height: 48,
          marginBottom: 16,
          marginLeft: expanded ? 4 : 0,
          borderRadius: 24,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: pressed ? t.hover : TRANSPARENT,
        })}
      >
        <Toggle size={24} color={t.text} />
      </Pressable>
      {fab && FabIcon ? (
        <Pressable
          testID="rail-fab"
          accessibilityRole="button"
          accessibilityLabel={fab.label}
          onPress={fab.onPress}
          style={{
            height: 56,
            marginBottom: 24,
            borderRadius: 16,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
            backgroundColor: indicator,
            elevation: 6,
            ...(expanded
              ? { alignSelf: 'flex-start', paddingHorizontal: 16, paddingRight: 20 }
              : { width: 56 }),
          }}
        >
          <FabIcon size={24} color={t.text} />
          {expanded ? (
            <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 15, color: t.text }}>
              {fab.label}
            </Text>
          ) : null}
        </Pressable>
      ) : null}
      <ScrollView
        style={{ flex: 1, alignSelf: 'stretch' }}
        contentContainerStyle={{ alignItems: expanded ? undefined : 'center' }}
        showsVerticalScrollIndicator={false}
      >
        <View style={{ gap: expanded ? 2 : 12, alignItems: expanded ? undefined : 'center' }}>
          {ITEMS.map((it) => {
            const on = active === it.key;
            const Icon = it.icon;
            const ink = on ? t.text : t.textMuted;
            if (expanded) {
              return (
                <Pressable
                  key={it.key}
                  testID={`tab-${it.key}`}
                  accessibilityRole="tab"
                  accessibilityLabel={it.label}
                  accessibilityState={{ selected: on }}
                  onPress={() => onNav(it.key)}
                  style={({ pressed }) => ({
                    height: 56,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                    paddingHorizontal: 16,
                    borderRadius: 28,
                    backgroundColor: on ? indicator : pressed ? t.hover : TRANSPARENT,
                  })}
                >
                  <Icon size={24} color={ink} />
                  <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14.5, color: ink }}>
                    {it.label}
                  </Text>
                </Pressable>
              );
            }
            return (
              <Pressable
                key={it.key}
                testID={`tab-${it.key}`}
                accessibilityRole="tab"
                accessibilityLabel={it.label}
                accessibilityState={{ selected: on }}
                onPress={() => onNav(it.key)}
                style={{ width: 80, alignItems: 'center', gap: 4 }}
              >
                <View
                  style={{
                    width: 56,
                    height: 32,
                    borderRadius: 16,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: on ? indicator : TRANSPARENT,
                  }}
                >
                  <Icon size={24} color={ink} />
                </View>
                <Text
                  style={{
                    fontFamily: fonts.sans.medium,
                    fontSize: 12,
                    lineHeight: 16,
                    letterSpacing: 0.36,
                    color: ink,
                  }}
                >
                  {it.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {expanded ? (
          <LibrarySection prefix="rail" compact activeType={activeType} onType={onType} />
        ) : null}
      </ScrollView>
      {expanded ? <View style={{ paddingTop: 16 }}>{footer}</View> : null}
    </View>
  );
}
