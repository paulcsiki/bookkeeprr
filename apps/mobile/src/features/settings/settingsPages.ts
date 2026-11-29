import type { ComponentType } from 'react';
import type { SettingsStackParamList } from '@/navigation/types';
import { MobAccount } from '@/screens/settings/MobAccount';
import Updates from '@/screens/settings/Updates';
import Naming from '@/screens/settings/Naming';
import AutoGrab from '@/screens/settings/AutoGrab';
import Matcher from '@/screens/settings/Matcher';
import MatcherReplays from '@/screens/settings/MatcherReplays';
import MatcherRun from '@/screens/settings/MatcherRun';
import Housekeeping from '@/screens/settings/Housekeeping';
import Notifications from '@/screens/settings/Notifications';
import Users from '@/screens/settings/Users';
import Auth from '@/screens/settings/Auth';
import ApiAccess from '@/screens/settings/ApiAccess';
import Appearance from '@/screens/settings/Appearance';
import Audit from '@/screens/settings/Audit';
import Logs from '@/screens/settings/Logs';
import Cloud from '@/screens/settings/Cloud';
import VersionHistory from '@/screens/settings/VersionHistory';
import PushNotifications from '@/screens/settings/PushNotifications';
import Downloads from '@/screens/settings/Downloads';
import MobSessions from '@/screens/settings/MobSessions';
import MobTotp from '@/screens/settings/MobTotp';
import MobPairDevice from '@/screens/settings/MobPairDevice';
import MyApiKeys from '@/screens/settings/MyApiKeys';
import Agents from '@/screens/settings/Agents';
import MyNotifications from '@/screens/settings/MyNotifications';
import QBittorrent from '@/screens/settings/QBittorrent';
import Indexers from '@/screens/settings/Indexers';
import MetadataSources from '@/screens/settings/MetadataSources';
import SuwayomiLinks from '@/screens/settings/SuwayomiLinks';
import LibraryScan from '@/screens/settings/LibraryScan';
import LibrarySync from '@/screens/settings/LibrarySync';
import Storage from '@/screens/settings/Storage';
import EditIndexer from '@/screens/settings/EditIndexer';
import CreateUser from '@/screens/settings/CreateUser';
import CloudConnect from '@/screens/settings/CloudConnect';

/**
 * Every Settings page and the route it opens as, in registration order. The
 * phone stack and the tablet pane's own stack (`SettingsPane`) both register
 * from this list, so a page is reachable the same way in each.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type SettingsPageComponent = ComponentType<any>;

export const SETTINGS_PAGES: ReadonlyArray<
  readonly [Exclude<keyof SettingsStackParamList, 'SettingsHome'>, SettingsPageComponent]
> = [
  ['MobAccount', MobAccount],
  ['Updates', Updates],
  ['Naming', Naming],
  ['AutoGrab', AutoGrab],
  ['Matcher', Matcher],
  ['MatcherReplays', MatcherReplays],
  ['MatcherRun', MatcherRun],
  ['Housekeeping', Housekeeping],
  ['Notifications', Notifications],
  ['Users', Users],
  ['Auth', Auth],
  ['ApiAccess', ApiAccess],
  ['Appearance', Appearance],
  ['Audit', Audit],
  ['Logs', Logs],
  ['Cloud', Cloud],
  ['VersionHistory', VersionHistory],
  ['PushNotifications', PushNotifications],
  ['Downloads', Downloads],
  ['MobSessions', MobSessions],
  ['MobTotp', MobTotp],
  ['MobPairDevice', MobPairDevice],
  ['MyApiKeys', MyApiKeys],
  ['Agents', Agents],
  ['MyNotifications', MyNotifications],
  ['QBittorrent', QBittorrent],
  ['Indexers', Indexers],
  ['MetadataSources', MetadataSources],
  ['SuwayomiLinks', SuwayomiLinks],
  ['LibraryScan', LibraryScan],
  ['LibrarySync', LibrarySync],
  ['Storage', Storage],
  ['EditIndexer', EditIndexer],
  ['CreateUser', CreateUser],
  ['CloudConnect', CloudConnect],
];
