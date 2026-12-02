'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Calendar,
  Check,
  Compass,
  FolderSearch,
  Home,
  Minus,
  Search,
  User,
} from 'lucide-react';
import { ContentTypePill } from '@bookkeeprr/ui';
import type { ContentType } from '@bookkeeprr/types';
import { Button } from '@/components/ui/button';
import { useBreadcrumbLabel } from '@/components/shell/BreadcrumbLabels';

type RouteContext = {
  eyebrow: string;
  titleLead: string;
  titleAccent: string;
  body: string;
  primaryLabel: string;
  primaryHref: string;
  primaryIcon: typeof BookOpen;
  diagnosticHint: string;
};

const ALL_CONTENT_TYPES: readonly ContentType[] = [
  'manga',
  'comic',
  'light_novel',
  'ebook',
  'audiobook',
];

const QUICK_DESTINATIONS = [
  {
    href: '/discover',
    label: 'Discover new titles',
    meta: 'Search metadata providers and Suwayomi',
    icon: Compass,
  },
  {
    href: '/library/import',
    label: 'Scan existing folders',
    meta: 'Match untracked files on disk',
    icon: FolderSearch,
  },
  {
    href: '/activity',
    label: 'Check Activity queue',
    meta: 'Downloads, imports and blocked grabs',
    icon: Activity,
  },
] as const;

function resolveContext(path: string | null): RouteContext {
  if (path?.startsWith('/library')) {
    return {
      eyebrow: 'Missing from library',
      titleLead: 'This title is not',
      titleAccent: 'on your shelf.',
      body: 'It may have been deleted, merged into a collection, or linked from an old bookmark. Search your library to find where it lives now, or add it from Discover.',
      primaryLabel: 'Open Library',
      primaryHref: '/library',
      primaryIcon: BookOpen,
      diagnosticHint: 'Search with Cmd/Ctrl+K or browse Discover',
    };
  }
  if (path?.startsWith('/read')) {
    return {
      eyebrow: 'File not on disk',
      titleLead: 'That volume could not',
      titleAccent: 'be opened.',
      body: 'The underlying file or volume record is no longer at this ID. If you recently moved or renamed folders on disk, run a library scan to reconcile them.',
      primaryLabel: 'Scan library folders',
      primaryHref: '/library/import',
      primaryIcon: FolderSearch,
      diagnosticHint: 'Run a read-only folder scan',
    };
  }
  if (path?.startsWith('/calendar')) {
    return {
      eyebrow: 'Invalid calendar date',
      titleLead: 'That calendar day',
      titleAccent: 'was not found.',
      body: 'The requested date could not be parsed. Open the release calendar to view upcoming volumes, chapters, comic issues and books.',
      primaryLabel: 'Open Calendar',
      primaryHref: '/calendar',
      primaryIcon: Calendar,
      diagnosticHint: 'View upcoming releases in Calendar',
    };
  }
  if (path?.startsWith('/profile')) {
    return {
      eyebrow: 'Profile not found',
      titleLead: 'That reader profile',
      titleAccent: 'does not exist.',
      body: 'The user account may have been removed or the profile link is invalid.',
      primaryLabel: 'Your profile',
      primaryHref: '/profile',
      primaryIcon: User,
      diagnosticHint: 'Open your reading profile',
    };
  }
  return {
    eyebrow: 'Route not found',
    titleLead: 'Nothing shelved',
    titleAccent: 'at this address.',
    body: 'That page does not exist in bookkeeprr. Jump back to your dashboard, search your collection with Cmd/Ctrl+K, or check active downloads in Activity.',
    primaryLabel: 'Go to Dashboard',
    primaryHref: '/dashboard',
    primaryIcon: Home,
    diagnosticHint: 'Jump to Dashboard or Library',
  };
}

export function NotFoundPage(): React.JSX.Element {
  const pathname = usePathname();
  const router = useRouter();
  const [mountedPath, setMountedPath] = useState<string | null>(null);

  useEffect(() => {
    setMountedPath(pathname);
  }, [pathname]);

  useBreadcrumbLabel(pathname ?? '', 'Not found');

  const openGlobalSearch = (): void => {
    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'k',
        metaKey: true,
        ctrlKey: true,
        bubbles: true,
      }),
    );
  };

  const ctx = resolveContext(mountedPath);
  const PrimaryIcon = ctx.primaryIcon;
  const displayPath =
    mountedPath && mountedPath !== '/' && !mountedPath.startsWith('/_not-found')
      ? mountedPath
      : '/404';

  return (
    <div
      data-testid="not-found-page"
      className="relative flex min-h-full w-full flex-col items-center justify-center py-4 sm:py-8"
    >
      <div className="not-found-glow pointer-events-none absolute inset-0" aria-hidden />

      <div className="relative w-full max-w-[960px] overflow-hidden rounded-2xl border border-border bg-card shadow-xl">
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
          {/* Left column: context-aware message & actions */}
          <div className="flex flex-col justify-between p-6 sm:p-8">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-[0.06em]"
                  style={{
                    backgroundColor: 'var(--color-warn)',
                    color: 'var(--color-warn-foreground)',
                  }}
                >
                  404
                </span>
                <span className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-muted-foreground">
                  {ctx.eyebrow}
                </span>
              </div>

              <h1 className="mt-4 font-display text-3xl font-semibold leading-[1.08] tracking-tight text-foreground sm:text-4xl">
                {ctx.titleLead} <span className="text-primary">{ctx.titleAccent}</span>
              </h1>

              <p className="mt-3.5 max-w-[460px] text-[14.5px] leading-relaxed text-muted-foreground">
                {ctx.body}
              </p>

              <div className="mt-6 flex flex-wrap items-center gap-2.5">
                <Button asChild>
                  <Link href={ctx.primaryHref}>
                    <PrimaryIcon className="mr-1.5 h-4 w-4" aria-hidden />
                    {ctx.primaryLabel}
                  </Link>
                </Button>

                <Button type="button" variant="outline" onClick={openGlobalSearch}>
                  <Search className="mr-1.5 h-4 w-4 text-primary" aria-hidden />
                  Search library
                  <kbd className="ml-1.5 rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[10.5px] text-muted-foreground">
                    ⌘K
                  </kbd>
                </Button>

                <Button type="button" variant="ghost" onClick={() => router.back()}>
                  <ArrowLeft className="mr-1 h-4 w-4" aria-hidden />
                  Go back
                </Button>
              </div>
            </div>

            {/* Quick destinations */}
            <div className="mt-8 border-t border-border pt-5">
              <div className="mb-2.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                Where to next
              </div>
              <div className="grid gap-2">
                {QUICK_DESTINATIONS.map((dest) => {
                  const Icon = dest.icon;
                  return (
                    <Link
                      key={dest.href}
                      href={dest.href}
                      className="group flex items-center gap-3 rounded-xl border border-border px-3.5 py-2.5 transition-colors hover:border-primary"
                      style={{ backgroundColor: 'var(--color-elevated)' }}
                    >
                      <span
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-primary"
                        style={{ backgroundColor: 'var(--color-elevated-2)' }}
                      >
                        <Icon className="h-4 w-4" aria-hidden />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13.5px] font-medium text-foreground">
                          {dest.label}
                        </div>
                        <div className="truncate font-mono text-[11px] text-muted-foreground">
                          {dest.meta}
                        </div>
                      </div>
                      <ArrowRight
                        className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
                        aria-hidden
                      />
                    </Link>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right column: architectural shelf slot #404 */}
          <div
            className="flex flex-col justify-between border-t border-border p-6 sm:p-7 lg:border-l lg:border-t-0"
            style={{ backgroundColor: 'var(--color-sunken)' }}
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                  Shelf index
                </span>
                <span className="inline-flex items-center gap-1.5 font-mono text-[11.5px] text-foreground tabular-nums">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: 'var(--color-warn)' }}
                  />
                  1 unmatched
                </span>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-3">
                {/* Slot #403 */}
                <div className="flex flex-col rounded-xl border border-border bg-card p-2.5">
                  <div
                    className="relative flex aspect-[2/3] flex-col justify-between rounded-lg border border-border p-2.5"
                    style={{ backgroundColor: 'var(--color-elevated-2)' }}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <ContentTypePill type="manga" variant="solid" size="xs" />
                      <span
                        className="grid h-4 w-4 shrink-0 place-items-center rounded-full"
                        style={{
                          backgroundColor: 'var(--color-ok)',
                          color: 'var(--color-status-foreground)',
                        }}
                      >
                        <Check className="h-2.5 w-2.5" strokeWidth={3} aria-hidden />
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      <div className="h-1.5 w-4/5 rounded-full bg-border" />
                      <div className="h-1.5 w-3/5 rounded-full bg-border" />
                    </div>
                    <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                      #403
                    </span>
                  </div>
                  <div className="mt-2 font-mono text-[10.5px] text-muted-foreground">Indexed</div>
                </div>

                {/* Slot #404 (Missing) */}
                <div
                  className="flex flex-col rounded-xl border border-primary p-2.5 shadow-lg"
                  style={{ backgroundColor: 'var(--color-elevated)' }}
                >
                  <div className="not-found-hatch relative flex aspect-[2/3] flex-col items-center justify-center rounded-lg px-2 pb-2 pt-4 text-center">
                    <span
                      className="absolute right-2 top-2 grid h-4 w-4 place-items-center rounded-full"
                      style={{
                        backgroundColor: 'var(--color-warn)',
                        color: 'var(--color-warn-foreground)',
                      }}
                    >
                      <Minus className="h-2.5 w-2.5" strokeWidth={3} aria-hidden />
                    </span>
                    <div className="font-display text-3xl font-semibold leading-none tracking-tight text-primary tabular-nums sm:text-4xl">
                      404
                    </div>
                    <span
                      className="mt-2 rounded-full px-2 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-[0.08em]"
                      style={{
                        backgroundColor: 'var(--color-warn)',
                        color: 'var(--color-warn-foreground)',
                      }}
                    >
                      Missing
                    </span>
                  </div>
                  <div className="mt-2 font-mono text-[10.5px] font-medium text-primary">
                    Unmatched
                  </div>
                </div>

                {/* Slot #405 */}
                <div className="flex flex-col rounded-xl border border-border bg-card p-2.5">
                  <div
                    className="relative flex aspect-[2/3] flex-col justify-between rounded-lg border border-border p-2.5"
                    style={{ backgroundColor: 'var(--color-elevated-2)' }}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <ContentTypePill type="ebook" variant="solid" size="xs" />
                      <span
                        className="grid h-4 w-4 shrink-0 place-items-center rounded-full"
                        style={{
                          backgroundColor: 'var(--color-ok)',
                          color: 'var(--color-status-foreground)',
                        }}
                      >
                        <Check className="h-2.5 w-2.5" strokeWidth={3} aria-hidden />
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      <div className="h-1.5 w-3/4 rounded-full bg-border" />
                      <div className="h-1.5 w-1/2 rounded-full bg-border" />
                    </div>
                    <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                      #405
                    </span>
                  </div>
                  <div className="mt-2 font-mono text-[10.5px] text-muted-foreground">Indexed</div>
                </div>
              </div>
            </div>

            {/* Diagnostic readout */}
            <div className="mt-5 space-y-2.5">
              <div className="overflow-hidden rounded-xl border border-border bg-card">
                <div className="flex items-center justify-between gap-3 border-b border-border px-3.5 py-2 font-mono text-[11.5px]">
                  <span className="shrink-0 text-muted-foreground">Requested path</span>
                  <span
                    data-testid="not-found-path"
                    className="truncate font-medium text-foreground"
                  >
                    {displayPath}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 border-b border-border px-3.5 py-2 font-mono text-[11.5px]">
                  <span className="text-muted-foreground">HTTP status</span>
                  <span
                    className="rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
                    style={{
                      backgroundColor: 'var(--color-warn)',
                      color: 'var(--color-warn-foreground)',
                    }}
                  >
                    404 Not Found
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 px-3.5 py-2 font-mono text-[11.5px]">
                  <span className="shrink-0 text-muted-foreground">Next step</span>
                  <span className="truncate text-foreground">{ctx.diagnosticHint}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1">
                <span className="font-mono text-[10.5px] text-muted-foreground">
                  Supported shelves
                </span>
                <div className="flex flex-wrap gap-1">
                  {ALL_CONTENT_TYPES.map((t) => (
                    <ContentTypePill key={t} type={t} variant="solid" size="xs" />
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
