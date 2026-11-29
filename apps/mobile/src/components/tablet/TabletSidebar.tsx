import type { ReactNode } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import {
  Compass,
  Home,
  Library,
  PanelLeft,
  Search,
  Settings,
  type LucideIcon,
} from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { TRANSPARENT } from '@/theme/color';
import type { ContentType } from '@/api/schemas';
import { Glass } from '@/components/kit';
import type { TabletNavKey } from '@/navigation/tabletNav';
import { LibrarySection } from './LibrarySection';

export const SIDEBAR_WIDTH = 272;

const ITEMS: { key: TabletNavKey; label: string; icon: LucideIcon }[] = [
  { key: 'search', label: 'Search', icon: Search },
  { key: 'home', label: 'Home', icon: Home },
  { key: 'library', label: 'Library', icon: Library },
  { key: 'discover', label: 'Discover', icon: Compass },
  { key: 'settings', label: 'Settings', icon: Settings },
];

/**
 * The iPad glass sidebar (tkit `TShell`, sidebar branch): a floating 272pt glass
 * panel (26 radius, 8 margin) with the hide toggle, the destinations (Search,
 * Home, Library, Discover, Settings; the active one a solid primary row), the
 * collapsible Library section (the five content types with counts) and the
 * footer (download-status card and version card). Docked beside the content
 * on wide windows, an overlay with a scrim below 900 (the shell places it).
 * testIDs: `tablet-sidebar`, `sidebar-hide`, `sidebar-<key>`,
 * `sidebar-type-<type>`.
 */
export function TabletSidebar({
  active,
  onNav,
  onHide,
  activeType,
  onType,
  footer,
  topInset,
}: {
  active: TabletNavKey;
  onNav: (key: TabletNavKey) => void;
  onHide: () => void;
  activeType?: ContentType | null | undefined;
  onType: (type: ContentType) => void;
  footer: ReactNode;
  topInset: number;
}) {
  const t = useTokens();
  return (
    <Glass
      testID="tablet-sidebar"
      radius={26}
      tint={t.glassSheet}
      style={{
        width: SIDEBAR_WIDTH - 16,
        flex: 1,
        margin: 8,
        marginTop: topInset + 8,
        padding: 8,
      }}
    >
      <View style={{ height: 48, justifyContent: 'center', paddingHorizontal: 4 }}>
        <Pressable
          testID="sidebar-hide"
          accessibilityRole="button"
          accessibilityLabel="Hide sidebar"
          onPress={onHide}
          style={({ pressed }) => ({
            width: 40,
            height: 40,
            borderRadius: 20,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: pressed ? t.hover : TRANSPARENT,
          })}
        >
          <PanelLeft size={22} color={t.primary} />
        </Pressable>
      </View>
      <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
        <View style={{ gap: 2 }}>
          {ITEMS.map((it) => {
            const on = active === it.key;
            const Icon = it.icon;
            return (
              <Pressable
                key={it.key}
                testID={`sidebar-${it.key}`}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                onPress={() => onNav(it.key)}
                style={({ pressed }) => ({
                  height: 44,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  paddingHorizontal: 12,
                  borderRadius: 12,
                  backgroundColor: on ? t.primary : pressed ? t.hover : TRANSPARENT,
                })}
              >
                <Icon size={20} color={on ? t.primaryFg : t.primary} strokeWidth={on ? 2.2 : 1.9} />
                <Text
                  numberOfLines={1}
                  style={{
                    flex: 1,
                    fontFamily: on ? fonts.sans.semibold : fonts.sans.regular,
                    fontSize: 15.5,
                    color: on ? t.primaryFg : t.text,
                  }}
                >
                  {it.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <LibrarySection prefix="sidebar" activeType={activeType} onType={onType} />
      </ScrollView>
      <View style={{ marginTop: 8 }}>{footer}</View>
    </Glass>
  );
}
