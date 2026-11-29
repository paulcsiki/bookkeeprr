import type { MetaId } from '@/features/settings/sources/metadata';
import type { NavigatorScreenParams } from '@react-navigation/native';
import type { ContentType } from '@/api/schemas';
import type { SettingsHomeParams } from '@/features/settings/tablet/paneRoutes';

/**
 * Reader route params: exactly one of `volumeId` / `fileId`. The optional
 * `coverUrl` / `title` / `contentType` let the loading screen show the blurred
 * cover and title before the manifest arrives (callers that have them should
 * pass them; the reader works without).
 */
export type ReaderParams = {
  volumeId?: string;
  fileId?: string;
  coverUrl?: string | null | undefined;
  title?: string | undefined;
  contentType?: string | undefined;
  /** 'chapter' when `fileId` is a chapter file: the error screen names it so. */
  unit?: 'chapter' | undefined;
};

export type OnboardingStackParamList = {
  Welcome: undefined;
  Scanner: undefined;
  ServerUrl: { initial?: string } | undefined;
  TrustCert: undefined;
  // Handshake said setup_required and no admin exists yet.
  NotSetUp: undefined;
  // First-run setup on the phone (account, storage, downloads, launch).
  Setup: undefined;
  // Native sign-in (password, SSO, two-factor, choose password).
  SignIn: undefined;
  Connected: undefined;
};

export type LibraryStackParamList = {
  // `groupId`: open the library root inside this group (global search picks a
  // group). Screens that do not support it yet ignore it.
  LibraryHome: { groupId?: number } | undefined;
  SeriesOverview: { seriesId: string };
  SeriesVolumes: { seriesId: string };
  Reader: ReaderParams;
  /** Book series detail screen — added in Task 18. Route is typed here so
   *  Task 17 components can navigate to it without a cast. */
  BookSeriesDetail: { bookSeriesId: string };
  /** Convert standalone titles into a collection, match a collection to a
   *  provider, or add titles to an existing collection (admin). */
  CollectionMatch: CollectionMatchParams;
};

export type CollectionMatchParams = {
  mode: 'convert' | 'match' | 'add';
  contentType: 'ebook' | 'audiobook';
  /** match / add: the collection being changed. */
  bookSeriesId?: number;
  /** convert / add: titles to pre-tick. */
  seriesIds?: number[];
};

export type SettingsStackParamList = {
  // `page` opens that page in the tablet split (cross-tab opens on two-pane layouts).
  SettingsHome: SettingsHomeParams | undefined;
  MobAccount: undefined;
  Updates: undefined;
  Naming: undefined;
  AutoGrab: undefined;
  Matcher: undefined;
  MatcherReplays: undefined;
  MatcherRun: { runId: number };
  Housekeeping: undefined;
  Notifications: undefined;
  Users: undefined;
  Auth: undefined;
  ApiAccess: undefined;
  Appearance: undefined;
  Audit: undefined;
  Logs: undefined;
  Cloud: undefined;
  VersionHistory: undefined;
  PushNotifications: undefined;
  Downloads: undefined;
  MobSessions: undefined;
  MobTotp: undefined;
  MobPairDevice: undefined;
  MyApiKeys: undefined;
  Agents: undefined;
  MyNotifications: undefined;
  QBittorrent: undefined;
  Indexers: undefined;
  LibraryScan: undefined;
  LibrarySync: undefined;
  Storage: undefined;
  EditIndexer: { indexerId?: number };
  CreateUser: undefined;
  CloudConnect: undefined;
  MetadataSources: { provider?: MetaId } | undefined;
  SuwayomiLinks: undefined;
};

/** Series filter: set by a series page's downloads link, cleared on blur. */
export type ActivityParams =
  { seriesId?: string | undefined; seriesTitle?: string | undefined } | undefined;

export type HomeStackParamList = {
  Dashboard: undefined;
  // Downloads queue / history. Not a tab: the Home header's Activity button
  // pushes it (phones and tablets alike).
  Activity: ActivityParams;
  // Release calendar (header icon on the dashboard). Phones show the
  // month / upcoming calendar; tablets the month grid with release popovers.
  Calendar: undefined;
  // Continue-reading cards on the dashboard open the reader within this stack.
  Reader: ReaderParams;
  // Your own profile (the only profile the app shows), pushed from the Home
  // header avatar or your own leaderboard row.
  UserProfile: undefined;
};

export type DiscoverStackParamList = {
  /** `q`: a term to search straight away (tablet docked search, "Find in Discover"). */
  DiscoverHome: { q?: string } | undefined;
  /** "See all" for one browse shelf. */
  DiscoverShelf: {
    type: ContentType;
    rowId: string;
    title: string;
    source: string;
    /** Suwayomi shelves: the source the shelf belongs to. */
    sourceId?: string | undefined;
  };
  /** Suwayomi add: match a source manga to a metadata candidate (admin). */
  SuwayomiMatch: SuwayomiMatchParams;
};

export type SuwayomiMatchParams = {
  /** Discover type the result came from (seeds the Manga / Comic toggle). */
  contentType: 'manga' | 'comic';
  sourceId: string;
  sourceName: string;
  lang: string;
  mangaId: number;
  title: string;
  url: string;
  thumbnailUrl?: string | null | undefined;
  chapterCount?: number | null | undefined;
  /** Source details, used by the manga-only "use the source's details" fallback. */
  author?: string | null | undefined;
  description?: string | null | undefined;
  status?: string | null | undefined;
  genres?: string[] | undefined;
};

/** The phone shell's four primary destinations (Activity lives in the Home header). */
export type AppTabsParamList = {
  Home: NavigatorScreenParams<HomeStackParamList>;
  Library: NavigatorScreenParams<LibraryStackParamList>;
  Discover: NavigatorScreenParams<DiscoverStackParamList>;
  Settings: NavigatorScreenParams<SettingsStackParamList>;
};

export type SearchScope = 'library' | 'discover';

/**
 * The tablet shell's destinations: the phone tabs plus, on iPad only, a Search
 * tab (Android tablets search from the page's docked bar). Activity is a
 * pushed Home-stack screen on tablets too. Navigating to `Search` from inside
 * a tab lands on the Search tab on iPad and on the root Search view elsewhere.
 */
export type TabletTabsParamList = AppTabsParamList & {
  Search:
    | {
        scope?: SearchScope;
        type?: ContentType | 'all';
        q?: string;
        provider?: string;
        collection?: SearchCollection;
      }
    | undefined;
  /**
   * iPhone, native tab bar only: the iOS 26 search-role tab. It is never
   * selected; pressing it opens the root `Search` view (see `nativeTabs.tsx`).
   */
  SearchTab: undefined;
};

/** A collection that Discover adds join (its missing-book search). */
export type SearchCollection = { id: number; name: string; contentType: 'ebook' | 'audio' };

export type SearchParams = {
  /** Starting scope: iOS follows the tab it was opened from; Android follows the screen. */
  scope: SearchScope;
  /** Discover scope: content type to search (default all). */
  type?: ContentType | 'all';
  /** Pre-filled query; in the Discover scope it is searched right away. */
  q?: string;
  /** Discover scope: ask only this metadata provider (Discover's source filter). */
  provider?: string;
  /** Discover scope: books added here join this collection (admins only). */
  collection?: SearchCollection;
};

export type RootStackParamList = {
  Onboarding: NavigatorScreenParams<OnboardingStackParamList>;
  App: NavigatorScreenParams<AppTabsParamList>;
  /** Global search (iOS: behind the tab-bar Search button; Android: top search bars). */
  Search: SearchParams;
};
