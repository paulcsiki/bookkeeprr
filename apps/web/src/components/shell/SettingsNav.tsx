'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { apiFetch } from '@/lib/api-fetch';
import { SUWAYOMI_KEYS, fetchPendingLinkCount } from '@/components/suwayomi/api';
import {
  activeSettingsHref,
  filterSettingsNav,
  type SettingsNavBadge,
  visibleSettingsNav,
} from './settings-nav';

type Badge = { tone: 'warn' | 'err' | 'primary'; label: string };

const DOT: Record<Badge['tone'], string> = {
  warn: 'bg-warn',
  err: 'bg-err',
  primary: 'bg-primary',
};

/** Live attention markers: Suwayomi links to review, an update that is out. */
function useNavBadges(
  isAdmin: boolean,
  suwayomiConfigured: boolean,
): Partial<Record<SettingsNavBadge, Badge>> {
  const links = useQuery({
    queryKey: SUWAYOMI_KEYS.pendingCount,
    queryFn: fetchPendingLinkCount,
    enabled: isAdmin && suwayomiConfigured,
  });
  const updates = useQuery({
    queryKey: ['settings-nav', 'updates'],
    queryFn: async (): Promise<boolean> => {
      const r = await apiFetch('/api/updates');
      if (!r.ok) return false;
      return ((await r.json()) as { updateAvailable?: boolean }).updateAvailable === true;
    },
    enabled: isAdmin,
    staleTime: 60_000,
  });
  const out: Partial<Record<SettingsNavBadge, Badge>> = {};
  if (links.data && links.data > 0) {
    out['suwayomi-links'] = { tone: 'warn', label: `${links.data} to review` };
  }
  if (updates.data) out.updates = { tone: 'primary', label: 'Update available' };
  return out;
}

/**
 * Settings left rail (lg and up): "Find a setting" filter over labels and
 * keywords, grouped pages with icons, and attention dots.
 */
export function SettingsNav({
  isAdmin,
  suwayomiConfigured,
}: {
  isAdmin: boolean;
  suwayomiConfigured: boolean;
}): React.JSX.Element {
  const pathname = usePathname() ?? '';
  const active = activeSettingsHref(pathname);
  const [q, setQ] = useState('');
  const groups = useMemo(() => visibleSettingsNav(isAdmin), [isAdmin]);
  const filtered = useMemo(() => filterSettingsNav(groups, q), [groups, q]);
  const badges = useNavBadges(isAdmin, suwayomiConfigured);

  return (
    <nav
      aria-label="Settings"
      className="sticky top-0 hidden h-[calc(100dvh-128px)] w-[264px] shrink-0 flex-col lg:flex"
    >
      <label className="mb-4 flex h-10 items-center gap-2 rounded-xl border border-border bg-elevated px-3 focus-within:border-primary">
        <Search className="size-4 text-muted-foreground" aria-hidden />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Find a setting"
          aria-label="Find a setting"
          className="w-full bg-transparent text-[14px] outline-none placeholder:text-muted-foreground/70"
        />
        {q && (
          <button
            type="button"
            onClick={() => setQ('')}
            aria-label="Clear"
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        )}
      </label>
      <div className="min-h-0 flex-1 overflow-y-auto pr-1">
        {filtered.length === 0 && (
          <p className="px-3 text-[13px] text-muted-foreground">
            Nothing matches &ldquo;{q}&rdquo;.
          </p>
        )}
        {filtered.map((g) => (
          <div key={g.label} className="mb-5">
            <div className="mb-1.5 px-3 font-mono text-[10.5px] uppercase tracking-[0.14em] text-muted-foreground">
              {g.label}
            </div>
            {g.items.map((item) => {
              const on = active === item.href;
              const badge = item.badge ? badges[item.badge] : undefined;
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={on ? 'page' : undefined}
                  className={cn(
                    'flex h-10 w-full items-center gap-3 rounded-xl px-3 text-left text-[14.5px] transition-colors',
                    on
                      ? 'bg-primary font-semibold text-primary-foreground'
                      : 'font-medium text-muted-foreground hover:bg-hover hover:text-foreground',
                  )}
                >
                  <Icon className="size-[17px] shrink-0" aria-hidden />
                  <span className="flex-1 truncate">{item.label}</span>
                  {badge && (
                    <span
                      title={badge.label}
                      aria-label={badge.label}
                      role="img"
                      className={cn(
                        'size-2 shrink-0 rounded-full',
                        DOT[badge.tone],
                        on && 'ring-2 ring-primary-foreground',
                      )}
                    />
                  )}
                </Link>
              );
            })}
          </div>
        ))}
      </div>
    </nav>
  );
}

/** Phone/tablet page picker (below lg): a grouped select that navigates. */
export function SettingsPagePicker({ isAdmin }: { isAdmin: boolean }): React.JSX.Element {
  const pathname = usePathname() ?? '';
  const router = useRouter();
  const active = activeSettingsHref(pathname) ?? '';
  const groups = useMemo(() => visibleSettingsNav(isAdmin), [isAdmin]);
  return (
    <div className="relative mb-5 lg:hidden">
      <select
        value={active}
        onChange={(e) => router.push(e.target.value)}
        aria-label="Settings page"
        className="h-11 w-full appearance-none rounded-xl border border-border bg-elevated px-3 pr-9 text-[15px] font-medium"
      >
        {!active && <option value="">Settings</option>}
        {groups.map((g) => (
          <optgroup key={g.label} label={g.label}>
            {g.items.map((i) => (
              <option key={i.href} value={i.href}>
                {i.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      <ChevronDown
        className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden
      />
    </div>
  );
}
