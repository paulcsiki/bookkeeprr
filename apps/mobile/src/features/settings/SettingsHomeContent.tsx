import { View, Text, ScrollView } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  OfflineBanner,
  PANE_WIDTH,
  PANE_WIDTH_WIDE,
  PaneProvider,
  Screen,
  useDeviceName,
  useBottomClearance,
  useDeviceNoun,
  useKitPlatform,
} from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { useAuth } from '@/auth/AuthContext';
import { FoldSplit } from '@/responsive/FoldSplit';
import { useLayout } from '@/responsive/useLayout';
import { useScrollKeep, type ScrollKeep } from '@/responsive/useScrollKeep';
import {
  SETTINGS_NAV,
  visibleGroups,
  type SettingsNavGroup,
  type SettingsNavItem,
} from '@/features/settings/settings-nav';
import { useIdentity, useRowMeta } from '@/features/settings/useSettingsList';
import { useSettingsPlace, type SettingsPlace } from '@/features/settings/useSettingsPlace';
import {
  SettingsListBody,
  paneRowTestID,
  phoneRowTestID,
} from '@/features/settings/SettingsListBody';
import { SettingsPane } from '@/features/settings/tablet/SettingsPane';
import { useSuwayomiBadge } from '@/features/settings/tablet/useSuwayomiBadge';
import { useIsOnline } from '@/features/system/online';
import type { SettingsStackParamList } from '@/navigation/types';

type Nav = NativeStackNavigationProp<SettingsStackParamList>;

/** Width of the settings list beside the pane (the design's 380). */
export const LIST_WIDTH = 380;

/**
 * Settings: the phone hub, or the list + page split when two panes fit. The
 * open page lives in `useSettingsPlace`, above the swap, so a fold keeps it.
 */
export function SettingsHomeContent() {
  const layout = useLayout();
  const place = useSettingsPlace();
  // The list's scroll position survives the swap (held here, spread onto whichever list is mounted).
  const scrollKeep = useScrollKeep();
  return layout.twoPane ? (
    <TabletSettings place={place} scrollKeep={scrollKeep} />
  ) : (
    <PhoneSettings scrollKeep={scrollKeep} />
  );
}

function onRowPress(navigation: Nav, item: SettingsNavItem) {
  if (item.status !== 'native' || !item.route) return;
  // Cast required: `item.route` is `keyof SettingsStackParamList` (a wide
  // union), but `navigate()` overloads each require a single literal type.
  // The runtime value is always a valid screen name from settings-nav.tsx.
  navigation.navigate(item.route as never);
}

// ── Phone / single-column tablet ─────────────────────────────────────────────

function PhoneSettings({ scrollKeep }: { scrollKeep: ScrollKeep }) {
  const navigation = useNavigation<Nav>();
  const { signOut } = useAuth();
  const online = useIsOnline();
  const identity = useIdentity();
  const groups = visibleGroups(identity.isAdmin);
  const meta = useRowMeta(identity.isAdmin, identity.host);
  // A narrow window on an iPad or tablet is the phone hub, but still a tablet.
  const noun = useDeviceNoun();
  const groupLabel = (g: SettingsNavGroup) =>
    g.label === 'On this phone' ? `On ${noun}` : g.label;
  return (
    <Screen
      testID="screen-settings"
      title="Settings"
      tabRoot
      scrollKeep={scrollKeep}
      banner={
        online ? undefined : (
          <OfflineBanner message="Settings that live on the server open again when you reconnect." />
        )
      }
    >
      <SettingsListBody
        identity={identity}
        groups={groups}
        online={online}
        meta={meta}
        rowTestID={phoneRowTestID}
        groupLabel={groupLabel}
        onOpenAccount={() => navigation.navigate('MobAccount')}
        onOpenItem={(item) => onRowPress(navigation, item)}
        onSignOut={() => void signOut()}
      />
    </Screen>
  );
}

// ── Two-pane split (tablet landscape, unfolded foldable) ─────────────────────

/** Routes a page opens from another page, and the list row that stands for them. */
const LIST_ALIAS: Partial<Record<keyof SettingsStackParamList, keyof SettingsStackParamList>> = {
  MobTotp: 'MobAccount',
  EditIndexer: 'Indexers',
  CreateUser: 'Users',
  MatcherReplays: 'Matcher',
  MatcherRun: 'Matcher',
  MobPairDevice: 'MobSessions',
  CloudConnect: 'Cloud',
};

/** The list row (or the profile card) that stands for a pane route. */
function listKeyFor(route: keyof SettingsStackParamList): string | 'account' | undefined {
  const root = LIST_ALIAS[route] ?? route;
  if (root === 'MobAccount') return 'account';
  return SETTINGS_NAV.flatMap((g) => g.items).find((i) => i.route === root)?.key;
}

function paneWidthFor(route: keyof SettingsStackParamList): number {
  return route === 'Logs' ? PANE_WIDTH_WIDE : PANE_WIDTH;
}

function TabletSettings({ place, scrollKeep }: { place: SettingsPlace; scrollKeep: ScrollKeep }) {
  const t = useTokens();
  const listBottom = useBottomClearance(48);
  const layout = useLayout();
  const navigation = useNavigation<Nav>();
  const insets = useSafeAreaInsets();
  const android = useKitPlatform() === 'android';
  const device = useDeviceName();
  const { signOut } = useAuth();
  const online = useIsOnline();
  const identity = useIdentity();
  const groups = visibleGroups(identity.isAdmin, true);
  const meta = useRowMeta(identity.isAdmin, identity.host);
  const suwayomiBadge = useSuwayomiBadge(identity.isAdmin && online);

  const { target, pick, onPaneRoutes } = place;
  const open = (item: SettingsNavItem) => {
    if (item.status !== 'native' || !item.route) return;
    // Downloads is "pushed from Settings": its own full-screen route.
    if (item.route === 'Downloads') return onRowPress(navigation, item);
    pick(item.route);
  };
  const openKey = listKeyFor(target.route);
  const groupLabel = (g: SettingsNavGroup) =>
    g.label === 'On this phone' ? `On ${device}` : g.label;

  return (
    <View testID="screen-settings" style={{ flex: 1, flexDirection: 'row', backgroundColor: t.bg }}>
      <FoldSplit
        testID="settings-split"
        // Unfolded: 50 / 50 at the fold. Tablet: the fixed 380 list.
        leftStyle={layout.splitAtFold ? undefined : { flex: 0, width: LIST_WIDTH }}
        left={
          <ScrollView
            {...scrollKeep}
            scrollEventThrottle={32}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              paddingTop: insets.top + 8,
              paddingHorizontal: 20,
              paddingBottom: listBottom,
            }}
          >
            <Text
              accessibilityRole="header"
              style={{
                paddingBottom: 8,
                paddingTop: 2,
                color: t.text,
                ...(android
                  ? { fontFamily: fonts.sans.regular, fontSize: 28, lineHeight: 34 }
                  : {
                      fontFamily: fonts.display.semibold,
                      fontSize: 34,
                      lineHeight: 40,
                      letterSpacing: -0.68,
                    }),
              }}
            >
              Settings
            </Text>
            <SettingsListBody
              identity={identity}
              groups={groups}
              online={online}
              meta={meta}
              rowTestID={paneRowTestID}
              groupLabel={groupLabel}
              extraBadge={suwayomiBadge}
              selectedKey={openKey}
              accountOpen={openKey === 'account'}
              onOpenAccount={() => pick('MobAccount')}
              onOpenItem={open}
              onSignOut={() => void signOut()}
            />
          </ScrollView>
        }
        right={
          <View style={{ flex: 1, minWidth: 0, paddingTop: insets.top }}>
            <PaneProvider value={{ kind: 'pane', maxWidth: paneWidthFor(target.route) }}>
              <SettingsPane
                route={target.route}
                params={target.params}
                chain={target.chain}
                pick={target.n}
                onRoutesChange={onPaneRoutes}
              />
            </PaneProvider>
          </View>
        }
      />
    </View>
  );
}
