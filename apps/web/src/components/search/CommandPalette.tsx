'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import {
  ArrowRight,
  BookOpen,
  CornerDownLeft,
  Headphones,
  History,
  Search as SearchIcon,
  X,
} from 'lucide-react';
import { ContentTypePill } from '@/components/ContentTypePill';
import { Cover } from '@/components/Cover';
import { apiFetch } from '@/lib/api-fetch';
import { cn } from '@/lib/utils';
import {
  DISCOVER_SECTION_TITLE,
  FILTERS,
  buildSections,
  cycleFilter,
  libraryHitCount,
  loadRecent,
  pushRecent,
  splitHighlight,
  type ContinueEntry,
  type Filter,
  type PaletteItem,
  type SearchResponse,
} from './palette-model';

const LISTBOX_ID = 'global-search-results';
const DEBOUNCE_MS = 150;

function browserStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function Kbd({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <kbd className="inline-grid h-5 min-w-5 place-items-center rounded border border-border bg-card px-1 font-mono text-[10.5px] text-muted-foreground">
      {children}
    </kbd>
  );
}

function Highlight({ text, query }: { text: string; query: string }): React.JSX.Element {
  const parts = splitHighlight(text, query);
  if (!parts) return <>{text}</>;
  return (
    <>
      {parts.before}
      <mark className="bg-transparent text-primary underline decoration-primary/50 underline-offset-2">
        {parts.match}
      </mark>
      {parts.after}
    </>
  );
}

function optionId(item: PaletteItem): string {
  return `global-search-opt-${item.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
}

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/**
 * Global search palette (Cmd/Ctrl+K). Searches what the user already has
 * (GET /api/library/search) plus a static list of pages and actions, and
 * always offers a hand-off to Discover for things not in the library.
 */
export function CommandPalette({ open, onOpenChange }: Props): React.JSX.Element {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [active, setActive] = useState(0);
  const [recent, setRecent] = useState<string[]>([]);
  const listRef = useRef<HTMLDivElement>(null);

  const query = q.trim();

  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(query), DEBOUNCE_MS);
    return () => window.clearTimeout(id);
  }, [query]);

  // Fresh state on each open.
  useEffect(() => {
    if (open) {
      setRecent(loadRecent(browserStorage()));
    } else {
      setQ('');
      setDebounced('');
      setFilter('all');
    }
  }, [open]);

  const search = useQuery<SearchResponse>({
    queryKey: ['library-search', debounced],
    enabled: open && debounced.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 15_000,
    queryFn: async () => {
      const r = await apiFetch(`/api/library/search?q=${encodeURIComponent(debounced)}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return (await r.json()) as SearchResponse;
    },
  });

  // Same key and shape as useContinueReading, fetched only while open.
  const cont = useQuery<ContinueEntry[]>({
    queryKey: ['reader-continue'],
    enabled: open,
    queryFn: async () => {
      const r = await apiFetch('/api/reader/progress');
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return ((await r.json()) as { items: ContinueEntry[] }).items;
    },
  });

  // Admin-only settings pages are listed for admins only (hidden until known).
  const me = useQuery<{ role: 'admin' | 'user' } | null>({
    queryKey: ['auth-me-role'],
    enabled: open,
    staleTime: 60_000,
    queryFn: async () => {
      const r = await apiFetch('/api/auth/me');
      if (!r.ok) return null;
      return ((await r.json()) as { user: { role: 'admin' | 'user' } | null }).user;
    },
  });
  const isAdmin = me.data?.role === 'admin';

  // Only show results that belong to the current query (no stale flash).
  const data = search.data && search.data.query === query ? search.data : undefined;
  const loading = query.length > 0 && !data && !search.isError;

  const sections = useMemo(
    () => buildSections({ query, filter, data, continueEntries: cont.data ?? [], isAdmin }),
    [query, filter, data, cont.data, isAdmin],
  );
  const flat = useMemo(() => sections.flatMap((s) => s.items), [sections]);
  const hits = libraryHitCount(sections);

  useEffect(() => setActive(0), [query, filter]);
  useEffect(() => {
    if (active >= flat.length && flat.length > 0) setActive(flat.length - 1);
  }, [active, flat.length]);
  useEffect(() => {
    const el = listRef.current?.querySelector('[data-active="true"]');
    if (el && 'scrollIntoView' in el) el.scrollIntoView({ block: 'nearest' });
  }, [active]);

  function choose(item: PaletteItem): void {
    if (query) setRecent(pushRecent(browserStorage(), query));
    onOpenChange(false);
    router.push(item.href);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>): void {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(flat.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const it = flat[active];
      if (it) choose(it);
    } else if (e.key === 'Tab') {
      // Tab cycles the filters while a query is typed; focus stays in the input.
      // Stop it reaching the dialog's focus trap too, which otherwise moves
      // focus to the last control on Shift+Tab (the input is its first stop).
      e.preventDefault();
      e.stopPropagation();
      if (query) setFilter((f) => cycleFilter(f, e.shiftKey));
    }
  }

  const activeItem = flat[active];
  let idx = -1;

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          aria-label="Search"
          data-testid="global-search"
          onEscapeKeyDown={(e) => {
            // Esc clears the query first, then closes.
            if (q) {
              e.preventDefault();
              setQ('');
            }
          }}
          className="fixed left-1/2 top-[10vh] z-50 flex max-h-[76vh] w-[min(760px,calc(100vw-24px))] -translate-x-1/2 flex-col overflow-hidden rounded-2xl border border-border bg-popover shadow-2xl data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
        >
          <DialogPrimitive.Title className="sr-only">Search your library</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">
            Search titles, alternate titles and authors in your library, plus pages and actions.
          </DialogPrimitive.Description>

          <div className="flex items-center gap-3 border-b border-border px-4">
            <SearchIcon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={onKeyDown}
              role="combobox"
              aria-label="Search your library"
              aria-expanded="true"
              aria-controls={LISTBOX_ID}
              aria-autocomplete="list"
              aria-activedescendant={activeItem ? optionId(activeItem) : undefined}
              placeholder="Search your library, collections, settings and actions"
              className="h-[60px] min-w-0 flex-1 bg-transparent text-[17px] text-foreground outline-none placeholder:text-muted-foreground/70"
            />
            {q && (
              <button
                type="button"
                onClick={() => setQ('')}
                aria-label="Clear search"
                className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-hover"
              >
                <X className="size-4" aria-hidden />
              </button>
            )}
            <Kbd>Esc</Kbd>
          </div>

          {query && (
            <div className="flex items-center gap-1 overflow-x-auto border-b border-border px-3 py-2">
              {FILTERS.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  tabIndex={-1}
                  onClick={() => setFilter(f.key)}
                  aria-pressed={filter === f.key}
                  className={cn(
                    'h-7 shrink-0 rounded-lg px-2.5 text-[12.5px] font-medium',
                    filter === f.key
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:bg-hover hover:text-foreground',
                  )}
                >
                  {f.label}
                </button>
              ))}
              <span
                className="ml-auto shrink-0 pl-2 font-mono text-[11.5px] text-muted-foreground"
                aria-live="polite"
              >
                {loading ? 'searching...' : `${hits} in your library`}
              </span>
            </div>
          )}

          <div
            ref={listRef}
            id={LISTBOX_ID}
            role="listbox"
            aria-label="Search results"
            className="min-h-0 flex-1 overflow-y-auto p-2"
          >
            {!query && recent.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 px-2 pb-2 pt-1" role="presentation">
                <History className="size-3.5 text-muted-foreground" aria-label="Recent searches" />
                {recent.map((r) => (
                  <button
                    key={r}
                    type="button"
                    tabIndex={-1}
                    onClick={() => setQ(r)}
                    className="h-7 rounded-lg border border-border bg-elevated px-2.5 text-[12.5px] text-foreground hover:border-input"
                  >
                    {r}
                  </button>
                ))}
              </div>
            )}
            {query && !loading && hits === 0 && (
              <div className="px-3 pb-2 pt-4 text-center" role="presentation">
                <div className="text-[14.5px] font-medium text-foreground">
                  Nothing in your library matches &ldquo;{query}&rdquo;
                </div>
                <div className="mt-0.5 text-[13px] text-muted-foreground">
                  Check the spelling, or look for it in Discover below.
                </div>
              </div>
            )}
            {sections.map((s) => (
              <div key={s.title} className="mb-1" role="group" aria-label={s.title}>
                <div
                  className="px-2.5 pb-1 pt-2.5 font-mono text-[10.5px] uppercase tracking-[0.14em] text-muted-foreground"
                  aria-hidden
                >
                  {s.title}
                </div>
                {s.items.map((it) => {
                  idx += 1;
                  const my = idx;
                  const on = my === active;
                  const Icon = it.icon;
                  const reading = it.hint === 'Continue' || it.hint === 'Resume';
                  return (
                    <div
                      key={it.id}
                      id={optionId(it)}
                      role="option"
                      aria-selected={on}
                      data-active={on}
                      onMouseMove={() => {
                        if (!on) setActive(my);
                      }}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => choose(it)}
                      className={cn(
                        'flex w-full cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 text-left',
                        on && 'bg-elevated-2',
                        s.title === DISCOVER_SECTION_TITLE && 'mt-0.5',
                      )}
                    >
                      {it.contentType && (it.kind === 'series' || it.kind === 'collection') ? (
                        <div className="relative w-8 shrink-0">
                          <Cover
                            src={it.coverUrl ?? null}
                            contentType={it.contentType}
                            title={it.title}
                            alt=""
                            hideType
                            className="aspect-[2/3] w-full rounded"
                          />
                          {it.pct !== undefined && (
                            <div className="absolute inset-x-0 bottom-0 h-[3px] overflow-hidden rounded-b bg-background">
                              <div className="h-full bg-primary" style={{ width: `${it.pct}%` }} />
                            </div>
                          )}
                        </div>
                      ) : (
                        <span
                          className={cn(
                            'grid size-9 shrink-0 place-items-center rounded-lg border',
                            it.kind === 'discover'
                              ? 'border-transparent bg-primary text-primary-foreground'
                              : 'border-border bg-elevated text-muted-foreground',
                          )}
                        >
                          {Icon && <Icon className="size-4" aria-hidden />}
                        </span>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="truncate text-[14.5px] font-medium text-foreground">
                            {it.kind === 'discover' ? (
                              it.title
                            ) : (
                              <Highlight text={it.title} query={query} />
                            )}
                          </span>
                          {it.contentType && (
                            <ContentTypePill
                              type={it.contentType}
                              className="h-[18px] shrink-0 px-2 text-[9.5px]"
                            />
                          )}
                        </span>
                        {it.sub && (
                          <span className="block truncate font-mono text-[12px] text-muted-foreground">
                            {it.sub}
                          </span>
                        )}
                      </span>
                      <span
                        className={cn(
                          'flex shrink-0 items-center gap-1.5 text-[12.5px] font-medium',
                          on ? 'text-foreground' : 'invisible',
                        )}
                        aria-hidden
                      >
                        {reading &&
                          (it.contentType === 'audiobook' ? (
                            <Headphones className="size-3.5" />
                          ) : (
                            <BookOpen className="size-3.5" />
                          ))}
                        {it.kind === 'discover' && <ArrowRight className="size-3.5" />}
                        {it.hint}
                        <CornerDownLeft className="size-3.5" />
                      </span>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border bg-elevated px-4 py-2.5 text-[12px] text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd> move
            </span>
            <span className="flex items-center gap-1.5">
              <Kbd>↵</Kbd> open
            </span>
            {query && (
              <span className="flex items-center gap-1.5">
                <Kbd>Tab</Kbd> filter
              </span>
            )}
            <span className="flex items-center gap-1.5">
              <Kbd>Esc</Kbd> {q ? 'clear' : 'close'}
            </span>
            <span className="ml-auto hidden sm:inline">
              Searches titles, alternate titles and authors
            </span>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
