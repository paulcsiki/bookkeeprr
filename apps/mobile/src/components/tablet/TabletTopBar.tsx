import type { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PanelLeft, Search } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { Glass } from '@/components/kit';
import type { TabletNavKey } from '@/navigation/tabletNav';

const ITEMS: { key: Exclude<TabletNavKey, 'search'>; label: string }[] = [
  { key: 'home', label: 'Home' },
  { key: 'library', label: 'Library' },
  { key: 'discover', label: 'Discover' },
  { key: 'settings', label: 'Settings' },
];

/** Height of the iPad top row below the status bar inset (8 + 44 + 8). */
export const TOP_BAR_HEIGHT = 60;

/**
 * The iPad top row (tkit `TShell`, iPadOS branch). Sits in flow above the
 * content: the sidebar toggle at the top-leading corner, a floating glass tab
 * bar (Home, Library, Discover, Settings and a Search icon tab) in the middle,
 * and the shell's trailing items (Activity, avatar) at the end. While the
 * sidebar is docked beside the content (`nav` false) the toggle and tab bar
 * are hidden and only the trailing items remain; the row itself stays.
 * testIDs: `tablet-top-bar` (the row), `tab-bar` (the glass tab bar),
 * `tab-home|library|discover|settings|search`, `sidebar-toggle`.
 */
export function TabletTopBar({
  active,
  onNav,
  nav,
  onToggleSidebar,
  trailing,
}: {
  active: TabletNavKey;
  onNav: (key: TabletNavKey) => void;
  /** Show the toggle and the tab bar. */
  nav: boolean;
  onToggleSidebar: () => void;
  trailing: ReactNode;
}) {
  const t = useTokens();
  const insets = useSafeAreaInsets();
  return (
    <View
      testID="tablet-top-bar"
      style={{
        paddingTop: insets.top + 8,
        paddingBottom: 8,
        paddingHorizontal: 16,
        flexDirection: 'row',
        alignItems: 'center',
      }}
    >
      <View style={{ width: 100, flexDirection: 'row' }}>
        {nav ? (
          <Pressable
            testID="sidebar-toggle"
            accessibilityRole="button"
            accessibilityLabel="Show sidebar"
            onPress={onToggleSidebar}
            style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.95 : 1 }] })}
          >
            <Glass
              radius={22}
              style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
            >
              <PanelLeft size={22} color={t.primary} />
            </Glass>
          </Pressable>
        ) : null}
      </View>
      <View style={{ flex: 1, alignItems: 'center' }}>
        {nav ? (
          <Glass
            testID="tab-bar"
            radius={22}
            style={{ height: 44, flexDirection: 'row', alignItems: 'center', padding: 4, gap: 2 }}
          >
            {ITEMS.map((it) => {
              const on = active === it.key;
              return (
                <Pressable
                  key={it.key}
                  testID={`tab-${it.key}`}
                  accessibilityRole="tab"
                  accessibilityLabel={it.label}
                  accessibilityState={{ selected: on }}
                  onPress={() => onNav(it.key)}
                  style={{
                    height: 36,
                    paddingHorizontal: 16,
                    borderRadius: 18,
                    justifyContent: 'center',
                    backgroundColor: on ? t.glassLens : undefined,
                  }}
                >
                  <Text
                    style={{
                      fontFamily: fonts.sans.semibold,
                      fontSize: 14.5,
                      color: on ? t.primary : t.text,
                      opacity: on ? 1 : 0.8,
                    }}
                  >
                    {it.label}
                  </Text>
                </Pressable>
              );
            })}
            <Pressable
              testID="tab-search"
              accessibilityRole="tab"
              accessibilityLabel="Search"
              accessibilityState={{ selected: active === 'search' }}
              onPress={() => onNav('search')}
              style={{
                height: 36,
                width: 44,
                borderRadius: 18,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: active === 'search' ? t.glassLens : undefined,
              }}
            >
              <Search size={18} color={active === 'search' ? t.primary : t.text} />
            </Pressable>
          </Glass>
        ) : null}
      </View>
      <View style={{ minWidth: 100, flexDirection: 'row', justifyContent: 'flex-end' }}>
        {trailing}
      </View>
    </View>
  );
}
