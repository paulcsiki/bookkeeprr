import type { ComponentType } from 'react';
import type { LucideIcon } from 'lucide-react-native';
import type { SettingsStackParamList } from '@/navigation/types';
import type { ListRowTint } from '@/components/kit';
import { CLOUD_FEATURES_ENABLED } from '@/lib/features';
import {
  AppWindow,
  Bell,
  Bot,
  Cloud,
  Database,
  Download,
  FolderInput,
  FolderTree,
  Globe,
  HardDrive,
  History,
  Info,
  KeyRound,
  Link2,
  ListChecks,
  Palette,
  RefreshCw,
  ScrollText,
  Server,
  Shield,
  Smartphone,
  Sparkles,
  Users,
  Wand2,
} from 'lucide-react-native';
import Appearance from '@/screens/settings/Appearance';
import UpdatesScreen from '@/screens/settings/Updates';
import NamingScreen from '@/screens/settings/Naming';
import AutoGrabScreen from '@/screens/settings/AutoGrab';
import MatcherScreen from '@/screens/settings/Matcher';
import HousekeepingScreen from '@/screens/settings/Housekeeping';
import DownloadsScreen from '@/screens/settings/Downloads';
import UsersScreen from '@/screens/settings/Users';
import AuthScreen from '@/screens/settings/Auth';
import ApiAccessScreen from '@/screens/settings/ApiAccess';
import NotificationsScreen from '@/screens/settings/Notifications';
import AuditScreen from '@/screens/settings/Audit';
import LogsScreen from '@/screens/settings/Logs';
import CloudScreen from '@/screens/settings/Cloud';
import VersionHistoryScreen from '@/screens/settings/VersionHistory';
import { PushNotifications } from '@/screens/settings/PushNotifications';
import QBittorrentScreen from '@/screens/settings/QBittorrent';
import IndexersScreen from '@/screens/settings/Indexers';
import MetadataSourcesScreen from '@/screens/settings/MetadataSources';
import SuwayomiLinksScreen from '@/screens/settings/SuwayomiLinks';
import LibraryScanScreen from '@/screens/settings/LibraryScan';
import StorageScreen from '@/screens/settings/Storage';
import LibrarySyncScreen from '@/screens/settings/LibrarySync';
import MobSessionsScreen from '@/screens/settings/MobSessions';
import MyApiKeysScreen from '@/screens/settings/MyApiKeys';
import AgentsScreen from '@/screens/settings/Agents';
import MyNotificationsScreen from '@/screens/settings/MyNotifications';

type IconCmp = LucideIcon;

export interface SettingsNavItem {
  key: string;
  label: string;
  Icon: IconCmp;
  Component: ComponentType;
  status: 'native' | 'soon';
  adminOnly?: boolean;
  /** Second line under the label on the hub. */
  sub?: string;
  /** Stack route for phone navigation; native items only. */
  route?: keyof SettingsStackParamList;
  /** Whether the screen is fully usable with no server reachable.
   *  Omitted => treated as 'server' (the fail-safe default for admin config). */
  offline?: 'local' | 'server';
  /** Gated off behind CLOUD_FEATURES_ENABLED until the cloud service ships. */
  hidden?: boolean;
  /** Listed only on tablet layouts (the phone reaches it from another page). */
  tabletOnly?: boolean;
}
export interface SettingsNavGroup {
  label: string;
  /** Solid tint of the group's row icon tiles. */
  tint: ListRowTint;
  items: SettingsNavItem[];
}

/** Hub groups in display order (the mock's You / On this phone / ... sections). */
export const SETTINGS_NAV: SettingsNavGroup[] = [
  {
    label: 'You',
    tint: 'primary',
    items: [
      {
        key: 'devices',
        label: 'Devices',
        sub: "Where you're signed in",
        Icon: Smartphone,
        status: 'native',
        Component: MobSessionsScreen,
        route: 'MobSessions',
      },
      {
        key: 'my-api-keys',
        label: 'API keys',
        sub: 'Personal keys for scripts',
        Icon: KeyRound,
        status: 'native',
        Component: MyApiKeysScreen,
        route: 'MyApiKeys',
      },
      {
        key: 'agents',
        label: 'AI agents',
        sub: 'Assistants that act as you',
        Icon: Bot,
        status: 'native',
        Component: AgentsScreen,
        route: 'Agents',
      },
      {
        key: 'my-notifications',
        label: 'Notifications',
        sub: 'Email about your library',
        Icon: Bell,
        status: 'native',
        Component: MyNotificationsScreen,
        route: 'MyNotifications',
      },
      {
        key: 'appearance',
        label: 'Appearance',
        sub: 'Mode and accent colour',
        Icon: Palette,
        status: 'native',
        Component: Appearance,
        route: 'Appearance',
        offline: 'local',
      },
    ],
  },
  {
    label: 'On this phone',
    tint: 'info',
    items: [
      {
        key: 'downloads',
        label: 'Downloads',
        Icon: Download,
        status: 'native',
        Component: DownloadsScreen,
        route: 'Downloads',
        offline: 'local',
      },
      {
        key: 'version',
        label: 'About',
        Icon: Info,
        status: 'native',
        Component: VersionHistoryScreen,
        route: 'VersionHistory',
        offline: 'local',
      },
      {
        key: 'push',
        label: 'Push notifications',
        Icon: Bell,
        status: 'native',
        Component: PushNotifications,
        route: 'PushNotifications',
        hidden: true,
      },
    ],
  },
  {
    label: 'Library',
    tint: 'manga',
    items: [
      {
        key: 'storage',
        label: 'Storage',
        Icon: HardDrive,
        status: 'native',
        adminOnly: true,
        Component: StorageScreen,
        route: 'Storage',
      },
      {
        key: 'naming',
        label: 'Naming',
        Icon: FolderTree,
        status: 'native',
        // Members read it (the server's GET is open to them); editing is admin.
        Component: NamingScreen,
        route: 'Naming',
      },
      {
        key: 'library-scan',
        label: 'Import from disk',
        Icon: FolderInput,
        status: 'native',
        adminOnly: true,
        Component: LibraryScanScreen,
        route: 'LibraryScan',
      },
      {
        key: 'library-sync',
        label: 'Library sync',
        Icon: RefreshCw,
        status: 'native',
        adminOnly: true,
        Component: LibrarySyncScreen,
        route: 'LibrarySync',
      },
    ],
  },
  {
    label: 'Downloads',
    tint: 'audio',
    items: [
      {
        key: 'indexers',
        label: 'Indexers',
        Icon: Globe,
        status: 'native',
        adminOnly: true,
        Component: IndexersScreen,
        route: 'Indexers',
      },
      {
        key: 'qbittorrent',
        label: 'Download clients',
        sub: 'Torrent client and Suwayomi',
        Icon: Server,
        status: 'native',
        adminOnly: true,
        Component: QBittorrentScreen,
        route: 'QBittorrent',
      },
      {
        key: 'suwayomi-links',
        label: 'Suwayomi links',
        sub: 'Match series to a source title',
        Icon: Link2,
        status: 'native',
        adminOnly: true,
        Component: SuwayomiLinksScreen,
        route: 'SuwayomiLinks',
        tabletOnly: true,
      },
      {
        key: 'matcher',
        label: 'Release matching',
        Icon: Wand2,
        status: 'native',
        adminOnly: true,
        Component: MatcherScreen,
        route: 'Matcher',
      },
      {
        key: 'auto-grab',
        label: 'Automatic grabbing',
        Icon: Sparkles,
        status: 'native',
        adminOnly: true,
        Component: AutoGrabScreen,
        route: 'AutoGrab',
      },
    ],
  },
  {
    label: 'Metadata',
    tint: 'novel',
    items: [
      {
        key: 'metadata',
        label: 'Metadata sources',
        sub: 'Titles, covers and keys',
        Icon: Database,
        status: 'native',
        adminOnly: true,
        Component: MetadataSourcesScreen,
        route: 'MetadataSources',
      },
    ],
  },
  {
    label: 'Alerts',
    tint: 'warn',
    items: [
      {
        key: 'notifications',
        label: 'Server notifications',
        sub: 'Discord and Apprise',
        Icon: Bell,
        status: 'native',
        adminOnly: true,
        Component: NotificationsScreen,
        route: 'Notifications',
      },
    ],
  },
  {
    label: 'Access',
    tint: 'ok',
    items: [
      {
        key: 'users',
        label: 'Users',
        Icon: Users,
        status: 'native',
        adminOnly: true,
        Component: UsersScreen,
        route: 'Users',
      },
      {
        key: 'auth',
        label: 'Sign-in',
        sub: 'Password and single sign-on',
        Icon: Shield,
        status: 'native',
        adminOnly: true,
        Component: AuthScreen,
        route: 'Auth',
      },
      {
        key: 'api',
        label: 'API access',
        Icon: AppWindow,
        status: 'native',
        adminOnly: true,
        Component: ApiAccessScreen,
        route: 'ApiAccess',
      },
    ],
  },
  {
    label: 'System',
    tint: 'comic',
    items: [
      {
        key: 'updates',
        label: 'Updates',
        Icon: Sparkles,
        status: 'native',
        adminOnly: true,
        Component: UpdatesScreen,
        route: 'Updates',
      },
      {
        key: 'housekeeping',
        label: 'Housekeeping',
        Icon: ListChecks,
        status: 'native',
        adminOnly: true,
        Component: HousekeepingScreen,
        route: 'Housekeeping',
      },
      {
        key: 'audit',
        label: 'Audit log',
        Icon: History,
        status: 'native',
        adminOnly: true,
        Component: AuditScreen,
        route: 'Audit',
      },
      {
        key: 'logs',
        label: 'Logs',
        Icon: ScrollText,
        status: 'native',
        adminOnly: true,
        Component: LogsScreen,
        route: 'Logs',
      },
      {
        key: 'cloud',
        label: 'Cloud Connection',
        Icon: Cloud,
        status: 'native',
        adminOnly: true,
        Component: CloudScreen,
        route: 'Cloud',
        hidden: true,
      },
    ],
  },
];

/** `tablet` also lists the rows the phone reaches from another page. */
export function visibleGroups(isAdmin: boolean, tablet = false): SettingsNavGroup[] {
  return SETTINGS_NAV.map((g) => ({
    ...g,
    items: g.items.filter(
      (i) =>
        (isAdmin || !i.adminOnly) &&
        (CLOUD_FEATURES_ENABLED || !i.hidden) &&
        (tablet || !i.tabletOnly),
    ),
  })).filter((g) => g.items.length > 0);
}

/** Connectivity class for a settings item; omitted field => 'server' (fail-safe). */
export function settingsItemOffline(item: SettingsNavItem): 'local' | 'server' {
  return item.offline ?? 'server';
}
