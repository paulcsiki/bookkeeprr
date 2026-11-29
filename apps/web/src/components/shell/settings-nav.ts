import { CLOUD_FEATURES_ENABLED } from '@/lib/features';
import {
  Bell,
  Cloud,
  Database,
  Download,
  FileText,
  FolderSearch,
  Globe,
  HardDrive,
  Key,
  Link2,
  Lock,
  RefreshCw,
  Rocket,
  Scale,
  ScrollText,
  SlidersHorizontal,
  Sparkles,
  Tags,
  Users,
  type LucideIcon,
} from 'lucide-react';

/** Attention markers a nav item can carry (live counts fill them in). */
export type SettingsNavBadge = 'suwayomi-links' | 'updates';

export type SettingsNavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Extra words the "Find a setting" filter matches on. */
  keywords: string;
  /** Other route prefixes that belong to this item (merged and legacy pages). */
  alsoMatches?: string[];
  /** Admin-only items are hidden for non-admins. */
  adminOnly?: boolean;
  /** Gated off behind CLOUD_FEATURES_ENABLED until the cloud service ships. */
  hidden?: boolean;
  badge?: SettingsNavBadge;
};

export type SettingsNavGroup = {
  label: string;
  items: SettingsNavItem[];
};

/** Grouped left-rail nav for the settings shell. Order = display order. */
export const SETTINGS_NAV: SettingsNavGroup[] = [
  {
    label: 'Library',
    items: [
      {
        href: '/settings/storage',
        label: 'Storage',
        icon: HardDrive,
        keywords: 'paths folders categories qbittorrent cleanup torrent cache covers disk',
        adminOnly: true,
      },
      {
        href: '/settings/naming',
        label: 'Naming',
        icon: Tags,
        keywords: 'templates tokens rename file folder',
      },
      {
        href: '/settings/library/scan',
        label: 'Import from disk',
        icon: FolderSearch,
        keywords: 'library scan existing matches import',
        adminOnly: true,
      },
      {
        href: '/settings/library-sync',
        label: 'Library sync',
        icon: RefreshCw,
        keywords: 'audiobookshelf calibre rescan refresh',
      },
    ],
  },
  {
    label: 'Downloads',
    items: [
      {
        href: '/settings/indexers',
        label: 'Indexers',
        icon: Globe,
        keywords: 'prowlarr torznab newznab nyaa',
        adminOnly: true,
      },
      {
        href: '/settings/download-clients',
        label: 'Download clients',
        icon: Download,
        keywords: 'qbittorrent suwayomi sources chapters host port password',
        alsoMatches: ['/settings/qbittorrent', '/settings/suwayomi'],
      },
      {
        href: '/settings/suwayomi/links',
        label: 'Suwayomi links',
        icon: Link2,
        keywords: 'suwayomi links review proposed matches broken relink',
        adminOnly: true,
        badge: 'suwayomi-links',
      },
      {
        href: '/settings/matching',
        label: 'Release matching',
        icon: Scale,
        keywords: 'auto-grab dry run matcher scoring weights seeders adult replay',
        alsoMatches: ['/settings/matcher', '/settings/auto-grab'],
        adminOnly: true,
      },
      {
        href: '/settings/quality-profiles',
        label: 'Quality profiles',
        icon: SlidersHorizontal,
        keywords: 'quality profile release groups language size batch default',
        adminOnly: true,
      },
    ],
  },
  {
    label: 'Metadata',
    items: [
      {
        href: '/settings/metadata',
        label: 'Metadata sources',
        icon: Database,
        keywords:
          'anilist mangadex myanimelist mal comicvine google books openlibrary audnex new york times nyt novelupdates flaresolverr trending discover search providers api key',
        alsoMatches: [
          '/settings/search-providers',
          '/settings/comicvine',
          '/settings/googlebooks',
          '/settings/mal',
          '/settings/nyt',
          '/settings/flaresolverr',
          '/settings/discover',
        ],
        adminOnly: true,
      },
    ],
  },
  {
    label: 'Alerts',
    items: [
      {
        href: '/settings/notifications',
        label: 'Notifications',
        icon: Bell,
        keywords: 'discord apprise webhook events',
        adminOnly: true,
      },
    ],
  },
  {
    label: 'Access',
    items: [
      {
        href: '/settings/users',
        label: 'Users',
        icon: Users,
        keywords: 'accounts admin members password',
        adminOnly: true,
      },
      {
        href: '/settings/auth',
        label: 'Sign-in',
        icon: Lock,
        keywords: 'authentication oidc sso forward-auth proxy headers password public url',
        adminOnly: true,
      },
      {
        href: '/settings/api',
        label: 'API access',
        icon: Key,
        keywords: 'api key readarr',
        adminOnly: true,
      },
    ],
  },
  {
    label: 'System',
    items: [
      {
        href: '/settings/updates',
        label: 'Updates',
        icon: Rocket,
        keywords: 'version release channel changelog github',
        adminOnly: true,
        badge: 'updates',
      },
      {
        href: '/settings/housekeeping',
        label: 'Housekeeping',
        icon: Sparkles,
        keywords: 'retention backups cleanup jobs',
        adminOnly: true,
      },
      {
        href: '/settings/audit',
        label: 'Audit log',
        icon: ScrollText,
        keywords: 'events history security',
        adminOnly: true,
      },
      {
        href: '/settings/logs',
        label: 'Logs',
        icon: FileText,
        keywords: 'log files debug errors',
        adminOnly: true,
      },
      {
        href: '/settings/cloud',
        label: 'Cloud connection',
        icon: Cloud,
        keywords: 'cloud relay remote',
        adminOnly: true,
        hidden: true,
      },
    ],
  },
];

/** Nav groups visible to this viewer (admin-only and gated items removed). */
export function visibleSettingsNav(
  isAdmin: boolean,
  groups: SettingsNavGroup[] = SETTINGS_NAV,
): SettingsNavGroup[] {
  return groups
    .map((g) => ({
      ...g,
      items: g.items.filter(
        (i) => (CLOUD_FEATURES_ENABLED || !i.hidden) && (isAdmin || !i.adminOnly),
      ),
    }))
    .filter((g) => g.items.length > 0);
}

/**
 * The page /settings opens on for a viewer: the first page they may see, or
 * `/` when there is none. Admin-only pages send other users here too, never
 * back to /settings (that would loop).
 */
export function settingsHomeFor(
  isAdmin: boolean,
  groups: SettingsNavGroup[] = SETTINGS_NAV,
): string {
  return visibleSettingsNav(isAdmin, groups)[0]?.items[0]?.href ?? '/';
}

/** The page /settings opens on for admins. */
export const SETTINGS_HOME = settingsHomeFor(true);

/** Where /settings and admin-only settings pages send other users. */
export const NON_ADMIN_SETTINGS_HOME = settingsHomeFor(false);

/** Flat href -> label lookup for breadcrumbs / titles. */
export const SETTINGS_LABELS: Record<string, string> = {
  ...Object.fromEntries(SETTINGS_NAV.flatMap((g) => g.items.map((i) => [i.href, i.label]))),
  '/settings/indexers/new': 'New indexer',
  '/settings/users/new': 'Add user',
  '/settings/suwayomi': 'Suwayomi',
  '/settings/matcher/replays': 'Replays',
};

/** Resolve the active nav href for a pathname (longest matching prefix). */
export function activeSettingsHref(pathname: string): string | null {
  let best: { href: string; len: number } | null = null;
  for (const group of SETTINGS_NAV) {
    for (const item of group.items) {
      for (const prefix of [item.href, ...(item.alsoMatches ?? [])]) {
        if (pathname === prefix || pathname.startsWith(prefix + '/')) {
          if (!best || prefix.length > best.len) best = { href: item.href, len: prefix.length };
        }
      }
    }
  }
  return best?.href ?? null;
}

/** Group label of the item active for a pathname. */
export function settingsGroupFor(pathname: string): string | null {
  const href = activeSettingsHref(pathname);
  return SETTINGS_NAV.find((g) => g.items.some((i) => i.href === href))?.label ?? null;
}

/** Nav groups whose items match a filter query (label + keywords), empty groups dropped. */
export function filterSettingsNav(groups: SettingsNavGroup[], query: string): SettingsNavGroup[] {
  const q = query.trim().toLowerCase();
  if (!q) return groups;
  return groups
    .map((g) => ({
      ...g,
      items: g.items.filter((i) => `${g.label} ${i.label} ${i.keywords}`.toLowerCase().includes(q)),
    }))
    .filter((g) => g.items.length > 0);
}
