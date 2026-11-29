'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useMutation } from '@tanstack/react-query';
import { ChevronDown, ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api-fetch';
import { CONTENT_TYPES, type ContentType } from '@/server/content-type';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { useLibraryGroups } from '@/components/library/groups/useLibraryGroups';
import { displayPath } from '@/components/library/groups/lib';

// ── Domain types (mirror the Zod schemas in library-import; kept inline so
// this client component does not pull in the server-only schema module) ──────
type Candidate = {
  sourceId: string;
  title: string;
  author: string | null;
  year: number | null;
  isbn: string | null;
  coverUrl: string | null;
  source: 'openlibrary' | 'googlebooks' | 'itunes' | 'anilist' | 'comicvine';
  status?: 'releasing' | 'finished' | 'hiatus' | 'cancelled' | null;
};

type ScanItem = {
  path: string;
  detectedTitle: string;
  contentType: ContentType;
  files: string[];
  sizeBytes: number;
};

type ExistingSeriesMatch = {
  seriesId: number;
  title: string;
  contentType: ContentType;
  volume: number;
};

type MatchedItem = ScanItem & {
  best: Candidate | null;
  alternatives: Candidate[];
  /** Set when the file belongs to a series already in the library. */
  existingSeries: ExistingSeriesMatch | null;
};

type QualityProfile = {
  id: number;
  name: string;
};

// ── Per-row state ─────────────────────────────────────────────────────────────
type RowState = {
  monitor: boolean;
  contentType: ContentType;
  qualityProfileId: number | null;
  chosenMatch: Candidate | null;
};

// ── Matched Book cell (own hook scope for per-row search) ─────────────────────
type MatchedBookCellProps = {
  item: MatchedItem;
  /** The row's CURRENT content type (user-editable) — drives the live search. */
  contentType: ContentType;
  value: Candidate | null;
  onChange: (c: Candidate | null) => void;
};

/** Discover sources that map onto the import API's Candidate schema. */
const IMPORT_MATCH_SOURCES = new Set([
  'openlibrary',
  'googlebooks',
  'itunes',
  'anilist',
  'comicvine',
]);

/** Short source badge shown next to a match without a year. */
const SOURCE_SHORT: Record<Candidate['source'], string> = {
  openlibrary: 'OL',
  googlebooks: 'GB',
  itunes: 'iT',
  anilist: 'AL',
  comicvine: 'CV',
};

/** Fixed-position placement for the dropdown so it can escape the table's
 *  overflow-auto scroll container and never render off-screen. */
type ListPlacement = {
  left: number;
  width: number;
  maxHeight: number;
  top?: number;
  bottom?: number;
};

function MatchedBookCell({
  item,
  contentType,
  value,
  onChange,
}: MatchedBookCellProps): React.JSX.Element {
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [placement, setPlacement] = useState<ListPlacement | null>(null);

  // Debounce the search query
  useEffect(() => {
    const id = setTimeout(() => setDebouncedQ(q.trim()), 300);
    return () => clearTimeout(id);
  }, [q]);

  // Anchor the (portaled, position:fixed) dropdown to the trigger. Flips above
  // the trigger when the space below the viewport edge is too small, and caps
  // maxHeight to the available space so the list always fits the viewport.
  useLayoutEffect(() => {
    if (!open) {
      setPlacement(null);
      return;
    }
    function update(): void {
      const r = containerRef.current?.getBoundingClientRect();
      if (!r) return;
      const margin = 8;
      const spaceBelow = window.innerHeight - r.bottom - margin;
      const spaceAbove = r.top - margin;
      const openUp = spaceBelow < 200 && spaceAbove > spaceBelow;
      const maxHeight = Math.min(288, Math.max(openUp ? spaceAbove : spaceBelow, 96));
      setPlacement({
        left: r.left,
        width: Math.max(r.width, 240),
        maxHeight,
        ...(openUp ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }),
      });
    }
    update();
    window.addEventListener('resize', update);
    // Capture-phase: the table's overflow-auto container scrolls, not window.
    document.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      document.removeEventListener('scroll', update, true);
    };
  }, [open]);

  // Close on outside click — capture phase so sibling menus that stopPropagation
  // still dismiss this dropdown (same pattern as NewGroupPopover). The list is
  // portaled to <body>, so check it separately from the trigger container.
  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent): void {
      const t = e.target as Node;
      if (!containerRef.current?.contains(t) && !listRef.current?.contains(t)) {
        setOpen(false);
        setQ('');
        setDebouncedQ('');
      }
    }
    document.addEventListener('click', onDocClick, true);
    return () => document.removeEventListener('click', onDocClick, true);
  }, [open]);

  type DiscoverResult = {
    sourceId: string;
    title: string;
    author?: string | null;
    year?: number | null;
    isbn?: string | null;
    coverUrl?: string | null;
    source: string;
  };

  const searchQ = useQuery<DiscoverResult[]>({
    queryKey: ['import-book-search', debouncedQ, contentType],
    enabled: debouncedQ.length >= 3,
    queryFn: async () => {
      // Scope the search to the row's content type — the all-provider fan-out
      // buries (and truncates away) audiobook hits behind manga/novel/ebook
      // results, and an audiobook query needs iTunes, not the book databases.
      const r = await apiFetch(
        `/api/discover/search?q=${encodeURIComponent(debouncedQ)}&contentType=${contentType}`,
      );
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data = (await r.json()) as { results?: DiscoverResult[] };
      // Keep only the sources the import API's Candidate schema accepts
      // (audnex/mangadex/… results have no Candidate mapping).
      return (data.results ?? []).filter((r) => IMPORT_MATCH_SOURCES.has(r.source));
    },
    staleTime: 30_000,
  });

  // All known candidates for this row — best + alternatives + any previously
  // searched-and-merged results so a picked search result persists in the list.
  const allCandidates = useMemo((): Candidate[] => {
    const seen = new Set<string>();
    const result: Candidate[] = [];
    const add = (c: Candidate) => {
      if (!seen.has(c.sourceId)) {
        seen.add(c.sourceId);
        result.push(c);
      }
    };
    if (item.best) add(item.best);
    item.alternatives.forEach(add);
    (searchQ.data ?? []).forEach((r) => {
      add({
        sourceId: r.sourceId,
        title: r.title,
        author: r.author ?? null,
        year: r.year ?? null,
        isbn: r.isbn ?? null,
        coverUrl: r.coverUrl ?? null,
        source: r.source as Candidate['source'],
      });
    });
    return result;
  }, [item.best, item.alternatives, searchQ.data]);

  const selectCandidate = (c: Candidate) => {
    onChange(c);
    setQ('');
    setDebouncedQ('');
    setOpen(false);
  };

  // Build the external URL for a candidate's source
  function candidateUrl(c: Candidate): string {
    if (c.source === 'openlibrary') {
      return `https://openlibrary.org/works/${c.sourceId}`;
    }
    if (c.source === 'itunes') {
      // itunes: strip the 'itunes:' prefix the adapter prepends
      const id = c.sourceId.startsWith('itunes:') ? c.sourceId.slice(7) : c.sourceId;
      return `https://books.apple.com/audiobook/id${id}`;
    }
    if (c.source === 'anilist') return `https://anilist.co/manga/${c.sourceId}`;
    if (c.source === 'comicvine')
      return `https://comicvine.gamespot.com/volume/4050-${c.sourceId}/`;
    // googlebooks: strip the 'gb:' prefix the adapter prepends
    const id = c.sourceId.startsWith('gb:') ? c.sourceId.slice(3) : c.sourceId;
    return `https://books.google.com/books?id=${id}`;
  }

  const sourceLabel: Record<Candidate['source'], string> = {
    openlibrary: 'Open Library',
    googlebooks: 'Google Books',
    itunes: 'Apple Books',
    anilist: 'AniList',
    comicvine: 'ComicVine',
  };

  // When the user has typed ≥ 3 chars switch to live search results;
  // otherwise show the pre-populated allCandidates list.
  const showSearch = debouncedQ.length >= 3;
  const dropdownItems: Candidate[] = showSearch
    ? (searchQ.data ?? []).map((r) => ({
        sourceId: r.sourceId,
        title: r.title,
        author: r.author ?? null,
        year: r.year ?? null,
        isbn: r.isbn ?? null,
        coverUrl: r.coverUrl ?? null,
        source: r.source as Candidate['source'],
      }))
    : allCandidates;

  return (
    <div ref={containerRef} className="relative min-w-0">
      {/* ── Combobox trigger ─────────────────────────────────────────────── */}
      <div
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        className="flex h-8 w-full cursor-text items-center gap-1.5 rounded-md border border-input bg-background px-2.5 text-xs"
        onClick={() => setOpen(true)}
      >
        {open ? (
          /* Type-to-search input — IS the combobox trigger when open */
          <input
            autoFocus
            className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
            placeholder={value ? value.title : 'Search for a match…'}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setOpen(false);
                setQ('');
                setDebouncedQ('');
              }
            }}
          />
        ) : value ? (
          /* Closed + matched — title in its own span; sibling year/source
             badge makes the trigger div's textContent differ from the title
             alone so getByText(title) finds exactly one element in tests. */
          <>
            <span className="min-w-0 flex-1 truncate text-foreground">{value.title}</span>
            {value.year != null ? (
              <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                {value.year}
              </span>
            ) : (
              <span className="shrink-0 font-mono text-[9px] uppercase text-muted-foreground">
                {SOURCE_SHORT[value.source]}
              </span>
            )}
          </>
        ) : (
          /* Closed + no match */
          <span className="min-w-0 flex-1 truncate italic text-muted-foreground">
            No match (will skip)
          </span>
        )}
        <ChevronDown
          className="shrink-0 text-muted-foreground"
          width={12}
          height={12}
          aria-hidden
        />
      </div>

      {/* ── Dropdown — portaled + position:fixed so it escapes the table's
             overflow-auto container and always fits the viewport ──────────── */}
      {open &&
        createPortal(
          <ul
            ref={listRef}
            role="listbox"
            className="fixed z-50 overflow-y-auto rounded-md border border-border bg-card py-1 shadow-md"
            style={{
              left: placement?.left ?? 0,
              width: placement?.width ?? 240,
              maxHeight: placement?.maxHeight ?? 288,
              top: placement?.top,
              bottom: placement?.bottom,
              visibility: placement ? 'visible' : 'hidden',
            }}
          >
            {/* "No match (skip)" always at top */}
            <li>
              <button
                type="button"
                role="option"
                aria-selected={value === null}
                className="w-full px-2.5 py-1.5 text-left text-xs italic text-muted-foreground hover:bg-muted"
                onClick={() => {
                  onChange(null);
                  setOpen(false);
                  setQ('');
                  setDebouncedQ('');
                }}
              >
                No match (skip)
              </button>
            </li>

            <li role="separator">
              <div className="my-0.5 border-t border-border" />
            </li>

            {/* Loading indicator while live search is in-flight */}
            {showSearch && searchQ.isFetching && (
              <li className="px-2.5 py-1.5 text-xs text-muted-foreground">Searching…</li>
            )}

            {/* Empty state after a search that returned nothing */}
            {showSearch && searchQ.isSuccess && dropdownItems.length === 0 && (
              <li className="px-2.5 py-1.5 text-xs text-muted-foreground">No results found</li>
            )}

            {/* Candidate rows */}
            {dropdownItems.map((c) => (
              <li key={c.sourceId} className="group flex items-stretch">
                <button
                  type="button"
                  role="option"
                  aria-selected={value?.sourceId === c.sourceId}
                  className="min-w-0 flex-1 truncate px-2.5 py-1.5 text-left text-xs hover:bg-muted"
                  onClick={() => selectCandidate(c)}
                >
                  <span className="text-foreground">{c.title}</span>
                  {c.year != null && (
                    <span className="ml-1 font-mono text-[10px] text-muted-foreground">
                      ({c.year})
                    </span>
                  )}
                  {c.author != null && (
                    <span className="ml-1 text-muted-foreground">— {c.author}</span>
                  )}
                </button>
                {/* Source link — stopPropagation prevents row selection */}
                <a
                  href={candidateUrl(c)}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="flex shrink-0 items-center px-2 text-muted-foreground opacity-0 transition-opacity hover:text-foreground group-hover:opacity-100"
                  title={`View on ${sourceLabel[c.source]}`}
                  tabIndex={-1}
                >
                  <ExternalLink width={10} height={10} aria-hidden />
                </a>
              </li>
            ))}
          </ul>,
          document.body,
        )}
    </div>
  );
}

// ── Main view ─────────────────────────────────────────────────────────────────
const MONITOR_OPTIONS = [
  { value: 'true', label: 'Yes' },
  { value: 'false', label: 'No' },
] as const;

const CONTENT_TYPE_LABELS: Record<ContentType, string> = {
  manga: 'Manga',
  comic: 'Comic',
  light_novel: 'Light Novel',
  ebook: 'eBook',
  audiobook: 'Audiobook',
};

export function ImportGridView(): React.JSX.Element {
  // ── Scan source: the library folders, or one folder the admin points at ────
  const [folderInput, setFolderInput] = useState('');
  const [scanRoot, setScanRoot] = useState<string | null>(null);
  // Library group for series this import creates (null = library root).
  const [targetGroupId, setTargetGroupId] = useState<number | null>(null);
  // Mirror folders as groups: subfolders above each series folder become
  // nested groups under the target group (off: every new series goes straight in).
  const [mirrorFolders, setMirrorFolders] = useState(false);
  const { groups } = useLibraryGroups();

  // ── Remote data ─────────────────────────────────────────────────────────────
  const scanQ = useQuery<{ items: MatchedItem[] }>({
    queryKey: ['import-scan', scanRoot],
    queryFn: async () => {
      const r = await apiFetch('/api/library/import/scan', {
        method: 'POST',
        ...(scanRoot !== null
          ? {
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ path: scanRoot }),
            }
          : {}),
      });
      if (!r.ok) {
        const b = (await r.json().catch(() => ({}))) as { error?: string };
        throw new Error(b.error ?? `Scan failed: HTTP ${r.status}`);
      }
      return r.json() as Promise<{ items: MatchedItem[] }>;
    },
    staleTime: Infinity, // Scan is a snapshot — don't refetch on window focus
    retry: 1,
  });

  const profilesQ = useQuery<QualityProfile[]>({
    queryKey: ['quality-profiles'],
    queryFn: async () => {
      const r = await apiFetch('/api/quality-profiles');
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json() as Promise<QualityProfile[]>;
    },
    staleTime: 60_000,
  });

  const items: MatchedItem[] = scanQ.data?.items ?? [];
  const profiles: QualityProfile[] = profilesQ.data ?? [];
  const defaultProfileId: number | null = profiles[0]?.id ?? null;

  // ── Per-row state (keyed by path) ────────────────────────────────────────────
  const [rowStates, setRowStates] = useState<Map<string, RowState>>(new Map());

  // Seed row states when scan data arrives (or when profiles load so we have a
  // real default qualityProfileId).
  useEffect(() => {
    if (items.length === 0 || defaultProfileId === null) return;
    setRowStates((prev) => {
      const next = new Map(prev);
      for (const item of items) {
        if (!next.has(item.path)) {
          next.set(item.path, {
            monitor: true,
            contentType: item.contentType,
            qualityProfileId: defaultProfileId,
            chosenMatch: item.best,
          });
        }
      }
      return next;
    });
  }, [items, defaultProfileId]);

  // Helper: get effective state for a row (falls back to defaults if not seeded yet)
  const getRowState = useCallback(
    (item: MatchedItem): RowState => {
      return (
        rowStates.get(item.path) ?? {
          monitor: true,
          contentType: item.contentType,
          qualityProfileId: defaultProfileId,
          chosenMatch: item.best,
        }
      );
    },
    [rowStates, defaultProfileId],
  );

  // Fix: default-construct the row on the fly if the seed effect hasn't fired
  // yet (e.g. user interacts with a Select before profilesQ resolves).
  const updateRow = useCallback(
    (path: string, update: Partial<RowState>) => {
      setRowStates((prev) => {
        const existing = prev.get(path);
        if (!existing) {
          const item = items.find((i) => i.path === path);
          if (!item) return prev;
          const defaultState: RowState = {
            monitor: true,
            contentType: item.contentType,
            qualityProfileId: defaultProfileId,
            chosenMatch: item.best,
          };
          return new Map(prev).set(path, { ...defaultState, ...update });
        }
        return new Map(prev).set(path, { ...existing, ...update });
      });
    },
    [items, defaultProfileId],
  );

  // ── Checked-path state (all paths checked by default when items load) ────────
  const [checkedPaths, setCheckedPaths] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (items.length === 0) return;
    setCheckedPaths((prev) => {
      const next = new Set(prev);
      for (const item of items) {
        if (!next.has(item.path)) next.add(item.path);
      }
      return next;
    });
  }, [items]);

  const allChecked = items.length > 0 && items.every((i) => checkedPaths.has(i.path));
  const someChecked = items.some((i) => checkedPaths.has(i.path));

  const toggleAll = useCallback(
    (checked: boolean | 'indeterminate') => {
      if (checked) {
        setCheckedPaths(new Set(items.map((i) => i.path)));
      } else {
        setCheckedPaths(new Set());
      }
    },
    [items],
  );

  const toggleRow = useCallback((path: string, checked: boolean | 'indeterminate') => {
    setCheckedPaths((prev) => {
      const next = new Set(prev);
      if (checked) {
        next.add(path);
      } else {
        next.delete(path);
      }
      return next;
    });
  }, []);

  // ── Bulk state ────────────────────────────────────────────────────────────────
  const [bulkMonitor, setBulkMonitor] = useState<string>('');
  const [bulkContentType, setBulkContentType] = useState<string>('');
  const [bulkQualityId, setBulkQualityId] = useState<string>('');

  const applyBulkMonitor = useCallback(
    (v: string) => {
      setBulkMonitor(v);
      const monitor = v === 'true';
      const checkedItems = items.filter((i) => checkedPaths.has(i.path));
      setRowStates((prev) => {
        const next = new Map(prev);
        for (const item of checkedItems) {
          const existing = next.get(item.path) ?? getRowState(item);
          next.set(item.path, { ...existing, monitor });
        }
        return next;
      });
    },
    [items, getRowState, checkedPaths],
  );

  const applyBulkContentType = useCallback(
    (v: string) => {
      setBulkContentType(v);
      const contentType = v as ContentType;
      const checkedItems = items.filter((i) => checkedPaths.has(i.path));
      setRowStates((prev) => {
        const next = new Map(prev);
        for (const item of checkedItems) {
          const existing = next.get(item.path) ?? getRowState(item);
          next.set(item.path, { ...existing, contentType });
        }
        return next;
      });
    },
    [items, getRowState, checkedPaths],
  );

  const applyBulkQuality = useCallback(
    (v: string) => {
      setBulkQualityId(v);
      const qualityProfileId = Number(v);
      const checkedItems = items.filter((i) => checkedPaths.has(i.path));
      setRowStates((prev) => {
        const next = new Map(prev);
        for (const item of checkedItems) {
          const existing = next.get(item.path) ?? getRowState(item);
          next.set(item.path, { ...existing, qualityProfileId });
        }
        return next;
      });
    },
    [items, getRowState, checkedPaths],
  );

  // ── Rows eligible for import (checked AND have a chosen match) ─────────────
  const importableRows = useMemo(
    () =>
      items.filter((item) => {
        if (!checkedPaths.has(item.path)) return false;
        // A file matched to a series already in the library is importable even
        // though it has no metadata Candidate — it adopts into that series.
        if (item.existingSeries) return true;
        const s = getRowState(item);
        return s.chosenMatch !== null;
      }),
    [items, getRowState, checkedPaths],
  );

  // ── Import mutation ───────────────────────────────────────────────────────────
  const importMutation = useMutation({
    mutationFn: async () => {
      const rows = importableRows.map((item) => {
        const s = getRowState(item);
        return {
          item: {
            path: item.path,
            detectedTitle: item.detectedTitle,
            contentType: s.contentType,
            files: item.files,
            sizeBytes: item.sizeBytes,
          },
          // Existing-series rows adopt into the matched series at the parsed
          // volume; all others carry the chosen metadata candidate.
          match: item.existingSeries ? null : s.chosenMatch,
          existingSeries: item.existingSeries,
          monitor: s.monitor,
          qualityProfileId: s.qualityProfileId ?? defaultProfileId ?? 1,
          groupId: targetGroupId,
          structure: mirrorFolders ? 'mirror' : 'flat',
          // Mirroring starts from the scanned folder (the library folder by default).
          ...(scanRoot !== null ? { scanRoot } : {}),
        };
      });
      const r = await apiFetch('/api/library/import', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ rows }),
      });
      if (!r.ok) {
        const err = (await r.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error ?? `HTTP ${r.status}`);
      }
      return r.json() as Promise<{
        imported: number;
        seriesIds: number[];
        skipped: { path: string; reason: string }[];
      }>;
    },
    onSuccess: (data) => {
      const skipped = data.skipped ?? [];
      const msg = `Imported ${data.imported} file${data.imported === 1 ? '' : 's'} across ${data.seriesIds.length} series`;
      toast.success(msg);
      if (skipped.length > 0) {
        // Say why each row was skipped, not just how many.
        toast.warning(`${skipped.length} item${skipped.length === 1 ? '' : 's'} skipped`, {
          description: skipped
            .slice(0, 5)
            .map((sk) => `${sk.path.split('/').pop()}: ${sk.reason}`)
            .join('\n'),
          duration: 15_000,
        });
      }
      // Reload scan to reflect the newly tracked files
      void scanQ.refetch();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  // ── Render ────────────────────────────────────────────────────────────────────
  const sourceBar = (
    <form
      className="flex shrink-0 flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const v = folderInput.trim();
        setScanRoot(v.length > 0 ? v : null);
      }}
    >
      <Input
        aria-label="Folder to scan"
        className="h-8 w-80 font-mono text-xs"
        placeholder="/path/to/folder (empty: library folders)"
        value={folderInput}
        onChange={(e) => setFolderInput(e.target.value)}
      />
      <Button type="submit" size="sm" variant="outline">
        Scan
      </Button>
      <span className="text-xs text-muted-foreground">
        Scanning <span className="font-mono">{scanRoot ?? 'the library folders'}</span>
      </span>
      <div className="ml-auto flex items-center gap-2">
        <span className="text-xs text-muted-foreground">New series go to</span>
        <Select
          value={targetGroupId === null ? 'root' : String(targetGroupId)}
          onValueChange={(v) => setTargetGroupId(v === 'root' ? null : Number(v))}
        >
          <SelectTrigger
            aria-label="Library group for new series"
            data-testid="scan-group-picker"
            className="h-8 w-48 text-xs"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="root">Library root</SelectItem>
            {groups.map((g) => (
              <SelectItem key={g.id} value={String(g.id)}>
                {displayPath(groups, g.id)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <Switch
            aria-label="Mirror folders as groups"
            checked={mirrorFolders}
            onCheckedChange={setMirrorFolders}
          />
          Mirror folders as groups
        </label>
      </div>
    </form>
  );

  if (scanQ.isLoading) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        {sourceBar}
        <div className="flex items-center justify-center py-16 text-muted-foreground text-sm">
          {scanRoot === null ? 'Scanning library folders…' : 'Scanning folder…'}
        </div>
      </div>
    );
  }

  if (scanQ.isError) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        {sourceBar}
        <div className="flex flex-col items-center gap-2 py-16 text-destructive text-sm">
          <p>Scan failed: {(scanQ.error as Error).message}</p>
          <Button variant="outline" size="sm" onClick={() => void scanQ.refetch()}>
            Retry
          </Button>
        </div>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        {sourceBar}
        <div className="flex items-center justify-center py-16 text-muted-foreground text-sm">
          {scanRoot === null
            ? 'No untracked files found - your library is fully up to date.'
            : 'No untracked media files found in this folder.'}
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      {sourceBar}
      <div className="min-h-0 flex-1 overflow-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-8">
                <Checkbox
                  aria-label="Select all"
                  checked={allChecked ? true : someChecked ? 'indeterminate' : false}
                  onCheckedChange={toggleAll}
                />
              </TableHead>
              <TableHead>Folder</TableHead>
              <TableHead className="w-28">Monitor</TableHead>
              <TableHead className="w-36">Content type</TableHead>
              <TableHead className="w-40">Quality profile</TableHead>
              <TableHead>Match</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((item) => {
              const s = getRowState(item);
              const isChecked = checkedPaths.has(item.path);
              return (
                <TableRow key={item.path}>
                  {/* Checkbox */}
                  <TableCell>
                    <Checkbox
                      aria-label={`Select ${item.detectedTitle}`}
                      checked={isChecked}
                      onCheckedChange={(checked) => toggleRow(item.path, checked)}
                    />
                  </TableCell>

                  {/* Folder */}
                  <TableCell>
                    <div className="flex flex-col gap-0.5">
                      <span className="font-medium text-sm">{item.detectedTitle}</span>
                      <span
                        className="font-mono text-xs text-muted-foreground truncate max-w-xs"
                        title={item.path}
                      >
                        {item.path}
                      </span>
                    </div>
                  </TableCell>

                  {/* Monitor */}
                  <TableCell>
                    <Select
                      value={s.monitor ? 'true' : 'false'}
                      onValueChange={(v) => updateRow(item.path, { monitor: v === 'true' })}
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {MONITOR_OPTIONS.map((o) => (
                          <SelectItem key={o.value} value={o.value}>
                            {o.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </TableCell>

                  {/* Content type */}
                  <TableCell>
                    <Select
                      value={s.contentType}
                      onValueChange={(v) => updateRow(item.path, { contentType: v as ContentType })}
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {CONTENT_TYPES.map((t) => (
                          <SelectItem key={t} value={t}>
                            {CONTENT_TYPE_LABELS[t]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </TableCell>

                  {/* Quality profile */}
                  <TableCell>
                    <Select
                      value={s.qualityProfileId != null ? String(s.qualityProfileId) : ''}
                      onValueChange={(v) => updateRow(item.path, { qualityProfileId: Number(v) })}
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="Select…" />
                      </SelectTrigger>
                      <SelectContent>
                        {profiles.map((p) => (
                          <SelectItem key={p.id} value={String(p.id)}>
                            {p.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </TableCell>

                  {/* Matched book */}
                  <TableCell>
                    {item.existingSeries ? (
                      // Already in the library: adopt into the existing series at
                      // the parsed volume — no metadata search offered.
                      <div className="flex min-w-0 items-center gap-1.5 text-xs">
                        <span className="min-w-0 flex-1 truncate text-foreground">
                          Add to {item.existingSeries.title}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                          Vol {item.existingSeries.volume}
                        </span>
                      </div>
                    ) : (
                      <MatchedBookCell
                        item={item}
                        contentType={s.contentType}
                        value={s.chosenMatch}
                        onChange={(c) => updateRow(item.path, { chosenMatch: c })}
                      />
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {/* Bulk footer — pinned to the bottom of the viewport; the list above scrolls. */}
      <div className="flex shrink-0 flex-wrap items-center gap-3 rounded-lg border border-border bg-muted/30 px-4 py-3">
        <span className="text-sm font-medium text-muted-foreground mr-1">Apply to checked:</span>

        {/* Bulk monitor */}
        <Select value={bulkMonitor} onValueChange={applyBulkMonitor}>
          <SelectTrigger className="h-8 w-28 text-xs">
            <SelectValue placeholder="Monitor…" />
          </SelectTrigger>
          <SelectContent>
            {MONITOR_OPTIONS.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Bulk content type */}
        <Select value={bulkContentType} onValueChange={applyBulkContentType}>
          <SelectTrigger className="h-8 w-36 text-xs">
            <SelectValue placeholder="Content type…" />
          </SelectTrigger>
          <SelectContent>
            {CONTENT_TYPES.map((t) => (
              <SelectItem key={t} value={t}>
                {CONTENT_TYPE_LABELS[t]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Bulk quality profile */}
        <div data-testid="bulk-quality-select-wrapper">
          <Select value={bulkQualityId} onValueChange={applyBulkQuality}>
            <SelectTrigger className="h-8 w-40 text-xs">
              <SelectValue placeholder="Quality profile…" />
            </SelectTrigger>
            <SelectContent>
              {profiles.map((p) => (
                <SelectItem key={p.id} value={String(p.id)}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="ml-auto">
          <Button
            size="sm"
            disabled={importableRows.length === 0 || importMutation.isPending}
            onClick={() => importMutation.mutate()}
          >
            {importMutation.isPending
              ? 'Importing…'
              : `Import ${importableRows.length} item${importableRows.length === 1 ? '' : 's'}`}
          </Button>
        </div>
      </div>
    </div>
  );
}
